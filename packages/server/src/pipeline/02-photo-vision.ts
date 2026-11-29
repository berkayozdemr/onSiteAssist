/**
 * Step 2: look at each photo. One Gemini vision call per photo, in parallel. The model is set by
 * GEMINI_PHOTO_TIER: the strong model by default, the fast one for a fraction of the cost.
 * The reply has a fixed JSON schema: category, caption, quality, facts from the fixed vocabulary and any
 * readable text. A cheap local check scores sharpness and finds near-duplicates. Results are cached by file
 * hash, so the same photo is never analysed twice. Photos are shrunk to about 1024 px before sending.
 *
 * This step only returns its results. Storing the photo rows and facts is the job of run.ts.
 */
import { PHOTO_STRICTNESS, isValidFactValue, newId, type Fact, type PhotoIssue, type PhotoQuality, type PhotoRecord } from "@onsite/shared";
import { NEAR_DUPLICATE_MAX_DISTANCE, fingerprintDistance, prepareImage, type PreparedImage } from "./photo/local-checks";
import { PhotoVisionReplySchema, photoVisionPrompt, photoVisionSystem, type PhotoVisionReply } from "../prompts/02-photo-vision";
import type { PhotoAnalysis, RunContext } from "./types";

/** Below this category confidence the photo is looked at once more by the strong model. */
const ESCALATE_BELOW_CONFIDENCE = 0.5;
/** Sharpness (variance of the Laplacian at 256 px) below which a photo is blurred whatever the model says. */
const LOCAL_BLUR_BELOW = 250;
/** Mean brightness (0 to 255) below which a photo is dark whatever the model says. */
const LOCAL_DARK_BELOW = 40;
/** A photo that is not usable never scores above this, so it always ranks below a usable one. */
const UNUSABLE_MAX_SCORE = 0.4;
/** Photos prepared (decoded and shrunk) at the same time. Keeps memory flat on a small Cloud Run instance. */
const PREPARE_CONCURRENCY = 4;

// ---------------------------------------------------------------------------------------------------------
// Cache by file hash
// ---------------------------------------------------------------------------------------------------------

type CachedAnalysis = Pick<PhotoRecord, "category" | "caption" | "quality" | "readableText" | "model"> & {
  facts: Pick<Fact, "key" | "value" | "confidence">[];
};

/** In-memory cache for this server copy. The store lookup below covers other copies and restarts. */
const memoryCache = new Map<string, CachedAnalysis>();
const MEMORY_CACHE_MAX = 2000;

function remember(fileHash: string, analysis: CachedAnalysis): void {
  if (memoryCache.size >= MEMORY_CACHE_MAX) {
    const oldest = memoryCache.keys().next().value;
    if (oldest !== undefined) memoryCache.delete(oldest);
  }
  memoryCache.set(fileHash, analysis);
}

/** For tests. */
export function clearPhotoAnalysisCache(): void {
  memoryCache.clear();
}

async function findCached(ctx: RunContext, fileHash: string): Promise<CachedAnalysis | null> {
  const inMemory = memoryCache.get(fileHash);
  if (inMemory) return inMemory;
  try {
    const stored = await ctx.partners.store.findPhotoByHash(fileHash);
    if (!stored || !stored.analyzedAt || !stored.category || !stored.quality) return null;
    const facts = (await ctx.partners.store.listFacts(stored.visitId))
      .filter((fact) => fact.source.type === "photo" && fact.source.photoId === stored.photoId)
      .map((fact) => ({ key: fact.key, value: fact.value, confidence: fact.confidence }));
    const cached: CachedAnalysis = { category: stored.category, caption: stored.caption, quality: stored.quality, readableText: stored.readableText, model: stored.model, facts };
    remember(fileHash, cached);
    return cached;
  } catch {
    // The cache is a saving, not a requirement. A store that is down or not built yet means "analyse it".
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------------
// From model reply to PhotoRecord and facts
// ---------------------------------------------------------------------------------------------------------

/** Merges the model's verdict with the local sharpness and brightness check. Exported for tests. */
export function buildQuality(reply: PhotoVisionReply["quality"], local: Pick<PreparedImage, "sharpness" | "brightness"> | null, strictness = 1): PhotoQuality {
  const blur = reply.blur || (local !== null && local.sharpness < LOCAL_BLUR_BELOW * strictness);
  const dark = reply.dark || (local !== null && local.brightness < LOCAL_DARK_BELOW * strictness);
  const obstruction = reply.finger || reply.partlyHidden;

  // Most serious first: what hides the subject, then what makes it hard to read.
  const issues: PhotoIssue[] = [];
  if (reply.finger) issues.push("finger");
  if (reply.partlyHidden) issues.push("partly_hidden");
  if (reply.glare) issues.push("glare");
  if (dark) issues.push("dark");
  if (blur) issues.push("blur");

  const usable = reply.usable;
  let score = reply.score;
  if (!usable) score = Math.min(score, UNUSABLE_MAX_SCORE);
  // A flaw the model missed but the local check found costs a little, so the cleaner photo ranks first.
  if ((blur && !reply.blur) || (dark && !reply.dark)) score = Math.min(score, 0.6);

  let note = reply.note.trim();
  if (!note && issues.length > 0) note = defaultNote(issues);

  return { blur, glare: reply.glare, dark, obstruction, usable, score, ...(issues.length > 0 ? { issues } : {}), ...(note ? { note } : {}) };
}

const ISSUE_TEXT: Record<PhotoIssue, string> = {
  finger: "a finger covers part of the picture",
  partly_hidden: "part of the subject is hidden or cut off",
  glare: "glare washes out part of the subject",
  dark: "the picture is too dark",
  blur: "the picture is blurred",
};

function defaultNote(issues: PhotoIssue[]): string {
  const text = issues.map((issue) => ISSUE_TEXT[issue]).join(", ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** Keeps only facts with a known key and a well-formed value, one per key unless the key allows several. */
export function cleanFacts(raw: PhotoVisionReply["facts"]): CachedAnalysis["facts"] {
  const seen = new Set<string>();
  const facts: CachedAnalysis["facts"] = [];
  for (const fact of raw) {
    const value = fact.value.trim();
    if (!isValidFactValue(fact.key, value)) continue;
    const repeatable = fact.key === "roof_obstruction" || fact.key === "hot_water_supply" || fact.key.endsWith("_note");
    const dedupeKey = repeatable ? `${fact.key}=${value.toLowerCase()}` : fact.key;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    facts.push({ key: fact.key, value, confidence: fact.confidence });
  }
  return facts;
}

/**
 * What a photo is allowed to prove, whatever the model wrote. Exported for tests.
 * - A photo that is not usable because it is too dark or blurred shows nothing for certain, so it carries no
 *   facts. The model still tends to "see" a wooden board or a closed cover in a silhouette. (A photo spoiled
 *   only in one place, by glare or a finger, keeps the facts read from the rest.)
 * - The current printed on a meter is not the main fuse, so a meter close-up never gives a main fuse rating.
 */
export function trustedFacts(category: PhotoRecord["category"], quality: PhotoQuality, facts: CachedAnalysis["facts"]): CachedAnalysis["facts"] {
  if (!quality.usable && (quality.dark || quality.blur)) return [];
  return category === "meter" ? facts.filter((fact) => fact.key !== "main_fuse_rating_a") : facts;
}

function toAnalysis(ctx: RunContext, photo: PhotoRecord, cached: CachedAnalysis, extra: { duplicateOfPhotoId?: string } = {}): PhotoAnalysis {
  const now = new Date().toISOString();
  const record: PhotoRecord = {
    ...photo,
    category: cached.category,
    caption: cached.caption,
    quality: cached.quality,
    readableText: cached.readableText,
    duplicateOfPhotoId: extra.duplicateOfPhotoId ?? null,
    model: cached.model,
    analyzedAt: now,
  };
  // A near-duplicate adds no new evidence, so it carries no facts of its own.
  const facts: Fact[] = extra.duplicateOfPhotoId
    ? []
    : cached.facts.map((fact) => ({
        factId: newId("f"),
        visitId: ctx.visitId,
        key: fact.key,
        value: fact.value,
        confidence: fact.confidence,
        source: { type: "photo", photoId: photo.photoId },
        supersedes: null,
        createdAt: now,
      }));
  return { photo: record, facts };
}

// ---------------------------------------------------------------------------------------------------------
// One photo
// ---------------------------------------------------------------------------------------------------------

async function askGemini(ctx: RunContext, prepared: PreparedImage): Promise<CachedAnalysis> {
  const request = {
    system: photoVisionSystem,
    prompt: photoVisionPrompt({ screenPhotosAllowed: ctx.screenPhotosAllowed }),
    images: [prepared.image],
    schema: PhotoVisionReplySchema,
    visitId: ctx.visitId,
    step: "photo_vision" as const,
  };
  const tier = ctx.config.gemini.photoTier;
  let model = ctx.config.gemini.models[tier];
  // One photo is a simple question, so thinking is off on the fast model and at its lowest on the strong one.
  let { data } = await ctx.partners.gemini.generateJson({ ...request, tier, ...(tier === "fast" ? { thinkingBudget: 0 } : { thinkingLevel: "low" as const }) });

  if (tier === "fast" && data.categoryConfidence < ESCALATE_BELOW_CONFIDENCE) {
    try {
      ({ data } = await ctx.partners.gemini.generateJson({ ...request, tier: "strong" }));
      model = ctx.config.gemini.models.strong;
    } catch {
      // Keep the fast model's answer. A second opinion that fails must not lose the first one.
    }
  }

  const quality = buildQuality(data.quality, prepared, PHOTO_STRICTNESS[ctx.config.photos.strictness].factor);
  return {
    category: data.category,
    caption: data.caption.trim(),
    quality,
    readableText: data.readableText.map((entry) => ({ kind: entry.kind, text: entry.text.trim() })).filter((entry) => entry.text.length > 0),
    model,
    facts: trustedFacts(data.category, quality, cleanFacts(data.facts)),
  };
}

async function loadPrepared(ctx: RunContext, photo: PhotoRecord): Promise<PreparedImage> {
  const file = await ctx.partners.storage.get(photo.filePath);
  return prepareImage(file.data);
}

async function analyzeOne(ctx: RunContext, photo: PhotoRecord, prepared?: PreparedImage): Promise<PhotoAnalysis> {
  const cached = await findCached(ctx, photo.fileHash);
  if (cached) return toAnalysis(ctx, photo, cached);
  const analysis = await askGemini(ctx, prepared ?? (await loadPrepared(ctx, photo)));
  remember(photo.fileHash, analysis);
  return toAnalysis(ctx, photo, analysis);
}

/** Analyse one photo. `photo` is the stored record with the step 2 fields still null. */
export async function analyzePhoto(ctx: RunContext, photo: PhotoRecord): Promise<PhotoAnalysis> {
  return analyzeOne(ctx, photo);
}

// ---------------------------------------------------------------------------------------------------------
// Many photos
// ---------------------------------------------------------------------------------------------------------

async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next;
        next += 1;
        results[index] = await fn(items[index] as T);
      }
    }),
  );
  return results;
}

/**
 * Analyse many photos within the concurrency cap, emitting step_progress after each one.
 * A photo that cannot be analysed comes back with its step 2 fields still null, so the rest of the visit
 * still gets through. Only when every photo fails does the step fail.
 */
export async function analyzePhotos(ctx: RunContext, photos: PhotoRecord[]): Promise<PhotoAnalysis[]> {
  if (photos.length === 0) return [];
  const total = photos.length;
  let done = 0;
  const failures: string[] = [];
  const progress = async (message?: string) => {
    done += 1;
    await ctx.emit({ type: "step_progress", step: "photo_vision", done, total, ...(message ? { message } : {}) }).catch(() => undefined);
  };

  // Exact copies (same file hash) and photos already in the cache need no image work at all.
  const firstByHash = new Map<string, PhotoRecord>();
  const sameFileAs = new Map<string, string>();
  for (const photo of photos) {
    const first = firstByHash.get(photo.fileHash);
    if (first) sameFileAs.set(photo.photoId, first.photoId);
    else firstByHash.set(photo.fileHash, photo);
  }

  const results = new Map<string, PhotoAnalysis>();
  const fingerprints: { photoId: string; fingerprint: string; width: number; height: number }[] = [];
  const nearDuplicateOf = new Map<string, string>();

  // The Gemini client holds the real cap on model calls. This cap only limits how many images are decoded at once.
  const unique = photos.filter((photo) => !sameFileAs.has(photo.photoId));
  await mapLimited(unique, Math.max(PREPARE_CONCURRENCY, ctx.config.gemini.concurrencyPerVisit), async (photo) => {
    try {
      const cached = await findCached(ctx, photo.fileHash);
      if (cached) {
        results.set(photo.photoId, toAnalysis(ctx, photo, cached));
        await progress();
        return;
      }
      const prepared = await loadPrepared(ctx, photo);
      // Checked and registered in one go, with no await in between, so two near-identical photos cannot both pass.
      const twin = fingerprints.find(
        (other) => other.width === prepared.width && other.height === prepared.height && fingerprintDistance(other.fingerprint, prepared.fingerprint) <= NEAR_DUPLICATE_MAX_DISTANCE,
      );
      if (twin) {
        nearDuplicateOf.set(photo.photoId, twin.photoId);
        return;
      }
      fingerprints.push({ photoId: photo.photoId, fingerprint: prepared.fingerprint, width: prepared.width, height: prepared.height });
      results.set(photo.photoId, await analyzeOne(ctx, photo, prepared));
      await progress();
    } catch (error) {
      failures.push(`${photo.photoId}: ${error instanceof Error ? error.message : String(error)}`);
      results.set(photo.photoId, { photo, facts: [] });
      await progress("One photo could not be analysed.");
    }
  });

  // Copies take over the analysis of their original, without facts.
  for (const photo of photos) {
    const originalId = sameFileAs.get(photo.photoId) ?? nearDuplicateOf.get(photo.photoId);
    if (!originalId) continue;
    const original = results.get(originalId)?.photo;
    if (original?.category && original.quality) {
      const copy: CachedAnalysis = { category: original.category, caption: original.caption, quality: original.quality, readableText: original.readableText, model: original.model, facts: [] };
      results.set(photo.photoId, toAnalysis(ctx, photo, copy, { duplicateOfPhotoId: originalId }));
    } else {
      results.set(photo.photoId, { photo, facts: [] });
    }
    await progress();
  }

  if (failures.length === total) throw new Error(`Step 2 failed for every photo. First error: ${failures[0]}`);
  if (failures.length > 0) console.warn(`[photo_vision] ${failures.length} of ${total} photos could not be analysed:\n  ${failures.join("\n  ")}`);

  return photos.map((photo) => results.get(photo.photoId) ?? { photo, facts: [] });
}
