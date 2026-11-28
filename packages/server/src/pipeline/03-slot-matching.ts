/**
 * Step 3: match photos to slots. One Gemini text call plus code rules.
 * Gemini sees the slot titles and descriptions plus each photo's category and caption, and proposes
 * assignments with a reason. Code then enforces maxAttachments, ranks by quality, lets one photo sit in
 * several slots (meter 1.8.0 appears in two blocks) and lists the leftovers as unsorted.
 * The model never sees the images again here.
 *
 * A poor photo is still put into the slot of its subject. It ranks behind every usable photo and is listed
 * in `reshootPhotoIds`. A slot whose photos are all poor gets `needsReshoot` and a note for the consultant.
 *
 * If the Gemini call fails, plain category rules sort the photos instead, so a visit never ends up with
 * no photos in any slot.
 */
import type { PhotoCategory, PhotoRecord, PhotoSlot } from "@onsite/shared";
import { SlotMatchingReplySchema, slotMatchingPrompt, slotMatchingSystem, type SlotMatchingReply } from "../prompts/03-slot-matching";
import type { RunContext, SlotAssignment, SlotMatching } from "./types";

/** Thinking tokens for the one matching call. Enough to weigh 50 photos against 20 slots, small enough to answer in seconds. */
const MATCHING_THINKING_BUDGET = 2048;

type Proposal = { photoId: string; slotIds: string[]; reason: string | null };

// ---------------------------------------------------------------------------------------------------------
// Code rules
// ---------------------------------------------------------------------------------------------------------

/** Slots that can hold a photo at all. A slot for PDFs or videos only never gets one. */
function acceptsPhotos(slot: PhotoSlot): boolean {
  return slot.allowedAttachmentType === "Image" || slot.allowedAttachmentType === "Both" || slot.allowedAttachmentType === "All";
}

function slotText(slot: PhotoSlot): string {
  return `${slot.itemTitle} ${slot.title} ${slot.description}`.toLowerCase();
}

function normalise(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Slots with the same item title and slot title are the same request asked twice, for example meter 1.8.0 in two blocks. */
function twinKey(slot: PhotoSlot): string {
  return `${normalise(slot.itemTitle)}|${normalise(slot.title)}`;
}

/**
 * The fallback when the model is not available or skipped a photo: which slots a category belongs to, found by
 * words in the slot's texts. Deliberately cautious. A category that is not listed stays unsorted.
 */
const CATEGORY_RULES: Partial<Record<PhotoCategory, (text: string, photo: PhotoRecord) => boolean>> = {
  meter_cabinet: (text) => /meter cabinet/.test(text),
  meter: (text, photo) => {
    const feedIn = /2\.8\.0/.test(`${photo.caption ?? ""} ${photo.readableText.map((entry) => entry.text).join(" ")}`);
    return feedIn ? /2\.8\.0/.test(text) : /1\.8\.0/.test(text);
  },
  service_connection_box: (text) => /service connection/.test(text),
  roof_surface: (text) => /roof surface/.test(text) && !/not to cover/.test(text),
  existing_pv: (text) => /roof surface/.test(text) && !/not to cover/.test(text),
  roof_tile: (text) => /roof tile/.test(text),
  house_exterior: (text) => /scaffolding/.test(text),
  scaffolding_area: (text) => /scaffolding/.test(text),
  heating_system: (text) => /heating system/.test(text) && !/nameplate/.test(text) && !/solar/.test(text),
  heating_nameplate: (text) => /nameplate/.test(text),
  solar_thermal: (text) => /solar thermal/.test(text),
  hp_indoor_location: (text) => /indoor unit/.test(text),
  hp_outdoor_location: (text) => /outdoor/.test(text) && /heat pump|outdoor unit/.test(text) && !/penetration/.test(text),
  wall_penetration_inside: (text) => /penetration/.test(text) && /inside/.test(text),
  wall_penetration_outside: (text) => /penetration/.test(text) && /outside/.test(text),
  document: (text) => /power of attorney/.test(text),
};

/** Exported for tests. */
export function slotsByCategoryRule(photo: PhotoRecord, slots: PhotoSlot[]): string[] {
  const rule = photo.category ? CATEGORY_RULES[photo.category] : undefined;
  if (!rule) return [];
  return slots.filter((slot) => rule(slotText(slot), photo)).map((slot) => slot.slotId);
}

/** Best first: usable before poor, originals before near-duplicates, then by quality score. */
function compareQuality(a: PhotoRecord, b: PhotoRecord): number {
  const usable = Number(b.quality?.usable ?? false) - Number(a.quality?.usable ?? false);
  if (usable !== 0) return usable;
  const original = Number(a.duplicateOfPhotoId !== null) - Number(b.duplicateOfPhotoId !== null);
  if (original !== 0) return original;
  return (b.quality?.score ?? 0) - (a.quality?.score ?? 0);
}

function reshootNote(photo: PhotoRecord): string {
  const detail = photo.quality?.note?.trim();
  return detail ? `Retake this photo: ${detail}` : "Retake this photo: the only photo for this slot is not clear enough.";
}

/**
 * Turns proposals into the final matching. All the rules that must hold whatever the model says live here:
 * unknown ids are dropped, twin slots get the same photos, photos are ranked by quality, maxAttachments is
 * enforced, poor photos are marked for a retake. Exported for tests.
 */
export function applySlotRules(input: { slots: PhotoSlot[]; photos: PhotoRecord[] }, proposals: Proposal[]): SlotMatching {
  const slots = input.slots.filter(acceptsPhotos);
  const slotById = new Map(slots.map((slot) => [slot.slotId, slot]));
  const photoById = new Map(input.photos.map((photo) => [photo.photoId, photo]));

  const twins = new Map<string, string[]>();
  for (const slot of slots) twins.set(twinKey(slot), [...(twins.get(twinKey(slot)) ?? []), slot.slotId]);

  const photosBySlot = new Map<string, Set<string>>();
  const reasonBySlotPhoto = new Map<string, string>();
  for (const proposal of proposals) {
    if (!photoById.has(proposal.photoId)) continue;
    for (const proposed of proposal.slotIds) {
      const slot = slotById.get(proposed);
      if (!slot) continue;
      for (const slotId of twins.get(twinKey(slot)) ?? [slot.slotId]) {
        if (!photosBySlot.has(slotId)) photosBySlot.set(slotId, new Set());
        photosBySlot.get(slotId)?.add(proposal.photoId);
        if (proposal.reason) reasonBySlotPhoto.set(`${slotId}|${proposal.photoId}`, proposal.reason);
      }
    }
  }

  const assignments: SlotAssignment[] = [];
  const emptySlotIds: string[] = [];
  const placed = new Set<string>();
  // Every slot is reported, including those that cannot hold a photo: they are simply empty.
  for (const slot of input.slots) {
    const ranked = [...(photosBySlot.get(slot.slotId) ?? [])]
      .map((photoId) => photoById.get(photoId))
      .filter((photo): photo is PhotoRecord => photo !== undefined)
      .sort(compareQuality)
      .slice(0, Math.max(0, slot.maxAttachments));
    const best = ranked[0];
    if (!best) {
      emptySlotIds.push(slot.slotId);
      continue;
    }
    for (const photo of ranked) placed.add(photo.photoId);
    const reshootPhotoIds = ranked.filter((photo) => !(photo.quality?.usable ?? false)).map((photo) => photo.photoId);
    const needsReshoot = reshootPhotoIds.length === ranked.length;
    assignments.push({
      slotId: slot.slotId,
      itemId: slot.itemId,
      partId: slot.partId,
      photoIds: ranked.map((photo) => photo.photoId),
      reason: reasonBySlotPhoto.get(`${slot.slotId}|${best.photoId}`) ?? null,
      reshootPhotoIds,
      needsReshoot,
      note: needsReshoot ? reshootNote(best) : null,
    });
  }

  return { assignments, emptySlotIds, unsortedPhotoIds: input.photos.filter((photo) => !placed.has(photo.photoId)).map((photo) => photo.photoId) };
}

// ---------------------------------------------------------------------------------------------------------
// The model call
// ---------------------------------------------------------------------------------------------------------

/** Maps the model's short ids back to real ids. Entries with an unknown photo are dropped. Exported for tests. */
export function proposalsFromReply(reply: SlotMatchingReply, photoIdByShort: Map<string, string>, slotIdByShort: Map<string, string>): Proposal[] {
  const proposals: Proposal[] = [];
  const seen = new Set<string>();
  for (const entry of reply.assignments) {
    const photoId = photoIdByShort.get(entry.photo.trim().toUpperCase());
    if (!photoId || seen.has(photoId)) continue;
    seen.add(photoId);
    const slotIds = entry.slots.map((short) => slotIdByShort.get(short.trim().toUpperCase())).filter((slotId): slotId is string => slotId !== undefined);
    proposals.push({ photoId, slotIds, reason: entry.reason.trim() || null });
  }
  return proposals;
}

export async function matchPhotosToSlots(ctx: RunContext, input: { slots: PhotoSlot[]; photos: PhotoRecord[] }): Promise<SlotMatching> {
  const slots = input.slots.filter(acceptsPhotos);
  // A photo step 2 could not analyse has nothing to match on. It stays unsorted.
  const photos = input.photos.filter((photo) => photo.category !== null);
  if (slots.length === 0 || photos.length === 0) return applySlotRules(input, []);

  const shortSlots = slots.map((slot, index) => ({ shortId: `S${index + 1}`, slot }));
  const shortPhotos = photos.map((photo, index) => ({ shortId: `P${index + 1}`, photo }));
  const slotIdByShort = new Map(shortSlots.map(({ shortId, slot }) => [shortId, slot.slotId]));
  const photoIdByShort = new Map(shortPhotos.map(({ shortId, photo }) => [shortId, photo.photoId]));

  let proposals: Proposal[] = [];
  try {
    const { data } = await ctx.partners.gemini.generateJson({
      tier: ctx.config.gemini.photoTier,
      system: slotMatchingSystem,
      prompt: slotMatchingPrompt({ slots: shortSlots, photos: shortPhotos }),
      schema: SlotMatchingReplySchema,
      visitId: ctx.visitId,
      step: "slot_matching",
      ...(ctx.config.gemini.photoTier === "fast" ? { thinkingBudget: MATCHING_THINKING_BUDGET } : { thinkingLevel: "low" as const }),
    });
    proposals = proposalsFromReply(data, photoIdByShort, slotIdByShort);
  } catch (error) {
    console.warn(`[slot_matching] Gemini call failed, sorting by category rules instead: ${error instanceof Error ? error.message : String(error)}`);
  }

  // Photos the model did not mention at all are sorted by the category rules. A photo the model looked at
  // and left without a slot stays that way: "fits nowhere" is a valid answer.
  const mentioned = new Set(proposals.map((proposal) => proposal.photoId));
  for (const photo of photos) {
    if (mentioned.has(photo.photoId)) continue;
    proposals.push({ photoId: photo.photoId, slotIds: slotsByCategoryRule(photo, slots), reason: "Sorted by photo category." });
  }

  return applySlotRules(input, proposals);
}
