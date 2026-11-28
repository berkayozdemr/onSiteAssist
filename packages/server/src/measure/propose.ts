/**
 * Asks Gemini where the reference object and the distance are in a photo. The result is only a starting
 * point for the consultant, so every failure (no key, model down, odd reply) ends in an empty proposal and
 * never in an error: the tool then opens with default lines to drag.
 */
import { REFERENCE_OBJECTS, isMeasureKey, type MeasureKey, type MeasureProposal, type PhotoLine, type PhotoRecord, type ReferenceKind } from "@onsite/shared";
import sharp from "sharp";
import { log } from "../log";
import type { Partners } from "../partners";
import { MeasureReplySchema, measurePrompt, measureSystem } from "../prompts/measure";

/** Long side of the copy sent to the model. Larger than step 2 uses, because the ends of a rule are small. */
const MODEL_IMAGE_PX = 1536;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Two [y, x] points on the 0 to 1000 grid as a line on the 0 to 1 photo. Null when a point is missing or both are the same. */
export function toLine(start: number[] | null, end: number[] | null): PhotoLine | null {
  if (!start || !end || start.length !== 2 || end.length !== 2 || [...start, ...end].some((value) => !Number.isFinite(value))) return null;
  const line = { a: { x: clamp01(start[1]! / 1000), y: clamp01(start[0]! / 1000) }, b: { x: clamp01(end[1]! / 1000), y: clamp01(end[0]! / 1000) } };
  return Math.hypot(line.a.x - line.b.x, line.a.y - line.b.y) < 0.01 ? null : line;
}

export async function proposeMeasurement(partners: Pick<Partners, "gemini" | "storage">, photo: PhotoRecord, key: MeasureKey | undefined): Promise<MeasureProposal> {
  const file = await partners.storage.get(photo.filePath);
  // rotate() applies the camera's orientation tag, so the points refer to the photo as people see it.
  const upright = sharp(file.data, { failOn: "none" }).rotate();
  const { data, info } = await upright.resize({ width: MODEL_IMAGE_PX, height: MODEL_IMAGE_PX, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer({ resolveWithObject: true });
  const empty: MeasureProposal = { aspect: info.width / info.height, reference: null, line: null, key: key ?? null, note: "", fromModel: false };

  try {
    const { data: reply } = await partners.gemini.generateJson({
      tier: "strong",
      system: measureSystem,
      prompt: measurePrompt(key),
      images: [{ mimeType: "image/jpeg", data: new Uint8Array(data) }],
      schema: MeasureReplySchema,
      visitId: photo.visitId,
      step: "measure",
      thinkingLevel: "low",
    });
    const kind = reply.referenceKind in REFERENCE_OBJECTS && reply.referenceKind !== "custom" ? (reply.referenceKind as ReferenceKind) : null;
    const referenceLine = kind ? toLine(reply.referenceStart, reply.referenceEnd) : null;
    const lengthCm = kind ? REFERENCE_OBJECTS[kind].lengthCm : null;
    return {
      ...empty,
      reference: kind && referenceLine && lengthCm ? { kind, lengthCm, line: referenceLine } : null,
      line: toLine(reply.targetStart, reply.targetEnd),
      key: key ?? (isMeasureKey(reply.target) ? reply.target : null),
      note: reply.note.trim(),
      fromModel: true,
    };
  } catch (error) {
    log.warn("No measurement proposal", { event: "measure_proposal_failed", error });
    return empty;
  }
}

/** Width divided by height of the upright photo. */
export async function photoAspect(partners: Pick<Partners, "storage">, photo: PhotoRecord): Promise<number> {
  const file = await partners.storage.get(photo.filePath);
  const meta = await sharp(file.data, { failOn: "none" }).metadata();
  const turned = (meta.orientation ?? 1) >= 5;
  const width = (turned ? meta.height : meta.width) ?? 4;
  const height = (turned ? meta.width : meta.height) ?? 3;
  return width / height;
}
