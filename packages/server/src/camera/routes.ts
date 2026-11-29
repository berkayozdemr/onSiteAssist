/**
 * The two routes of the guided camera.
 *   POST /api/camera/hint                                      one small frame in, a CameraHint out
 *   POST /api/visits/:id/items/:itemId/parts/:partId/photos    one full photo for a slot, then a partial re-run
 * Both take multipart form data, so the phone can send the JPEG bytes without base64.
 */
import { createHash } from "node:crypto";
import { CameraHintCodeSchema, newId, type PhotoRecord, type SlotPhotoUploadResult } from "@onsite/shared";
import type { Context, Handler } from "hono";
import type { Config } from "../config";
import { findItem } from "../outreach/checklistLookup";
import { acceptsPhotos } from "../pipeline/slotTypes";
import { NotImplementedError } from "../errors";
import type { Partners } from "../partners";
import { startRun } from "../pipeline/run";
import { cameraHint } from "./hint";

/** A hint frame is a downscaled JPEG of about 50 kB. Anything much larger is a client bug. */
const MAX_FRAME_BYTES = 400_000;
const MAX_PHOTO_BYTES = 20_000_000;
/** A ceiling on what one visit can store. A thorough visit has a few dozen photos. */
export const MAX_PHOTOS_PER_VISIT = 400;

const badRequest = (c: Context, message: string) => c.json({ error: "bad_request", message }, 400);

function text(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().slice(0, maxLength);
  return trimmed === "" ? undefined : trimmed;
}

async function imageFile(value: unknown, maxBytes: number): Promise<{ mimeType: string; data: Uint8Array; name: string } | string> {
  if (!(value instanceof File)) return "is missing";
  if (!value.type.startsWith("image/")) return "must be an image";
  if (value.size === 0) return "is empty";
  if (value.size > maxBytes) return `is larger than ${Math.round(maxBytes / 1000)} kB`;
  return { mimeType: value.type, data: new Uint8Array(await value.arrayBuffer()), name: value.name };
}

/**
 * Form fields: frame (image file), title, and optionally itemId, partId, visitId, description, previousProblem,
 * lastHint (a hint code) and speak ("true").
 */
export function cameraHintRoute(deps: { partners: Pick<Partners, "gemini" | "gradium"> }): Handler {
  return async (c) => {
    const form = await c.req.parseBody().catch(() => null);
    if (!form) return badRequest(c, "Send multipart form data.");
    const frame = await imageFile(form.frame, MAX_FRAME_BYTES);
    if (typeof frame === "string") return badRequest(c, `The frame ${frame}.`);
    const title = text(form.title, 200);
    if (!title) return badRequest(c, "The title of the target is missing.");
    const lastHint = CameraHintCodeSchema.safeParse(form.lastHint);

    const hint = await cameraHint(deps.partners, {
      frame: { mimeType: frame.mimeType, data: frame.data },
      slot: { itemId: text(form.itemId, 100) ?? "", partId: text(form.partId, 100) ?? "", title, description: text(form.description, 400) ?? "" },
      visitId: text(form.visitId, 100),
      previousProblem: text(form.previousProblem, 300),
      lastHint: lastHint.success ? lastHint.data : undefined,
      speak: form.speak === "true",
    });
    return c.json(hint);
  };
}

/** Form field: photo (image file). Stores the photo, then starts the partial run for its slot. */
export function slotPhotoRoute(deps: { config: Config; partners: Partners }): Handler {
  return async (c) => {
    const visitId = c.req.param("id");
    const itemId = c.req.param("itemId");
    const partId = c.req.param("partId");
    if (!visitId || !itemId || !partId) return badRequest(c, "The visit, item or part is missing.");
    // Everything that can be checked is checked before the body is read, so a request that will be turned down
    // costs no memory and stores nothing: the visit exists, the slot is a photo slot of its checklist, the upload
    // is not larger than a photo can be, and the visit has room for one more photo.
    const visit = await deps.partners.store.getVisit(visitId);
    if (!visit) return c.json({ error: "not_found", message: "Visit not found." }, 404);
    const slot = findItem(visit.checklistJson, itemId, partId)?.slot;
    if (!slot) return c.json({ error: "not_found", message: "Photo slot not found in this visit's checklist." }, 404);
    // The checklist decides what a slot may hold. One for PDFs or videos only takes no photo, also not from the camera.
    if (!acceptsPhotos(slot)) return c.json({ error: "wrong_type", message: "This slot of the checklist does not take photos." }, 422);
    const declared = Number(c.req.header("content-length"));
    if (Number.isFinite(declared) && declared > MAX_PHOTO_BYTES + 64 * 1024) return c.json({ error: "too_large", message: `The photo is larger than ${Math.round(MAX_PHOTO_BYTES / 1_000_000)} MB.` }, 413);
    if ((await deps.partners.store.listPhotos(visitId)).length >= MAX_PHOTOS_PER_VISIT) {
      return c.json({ error: "too_many", message: `This visit already has ${MAX_PHOTOS_PER_VISIT} photos, which is the limit.` }, 429);
    }
    const form = await c.req.parseBody().catch(() => null);
    if (!form) return badRequest(c, "Send multipart form data.");
    const file = await imageFile(form.photo, MAX_PHOTO_BYTES);
    if (typeof file === "string") return badRequest(c, `The photo ${file}.`);
    const origin = form.origin === "homeowner" ? "homeowner" : "guided_camera";

    const photoId = newId("p");
    const filePath = await deps.partners.storage.put({ visitId, photoId, mimeType: file.mimeType, data: file.data });
    const photo: PhotoRecord = {
      photoId,
      visitId,
      filePath,
      fileHash: createHash("sha256").update(file.data).digest("hex"),
      mimeType: file.mimeType,
      origin,
      uploadedAt: new Date().toISOString(),
      fileName: file.name || undefined,
      category: null,
      caption: null,
      quality: null,
      readableText: [],
      duplicateOfPhotoId: null,
      model: null,
      analyzedAt: null,
    };
    await deps.partners.store.insert("photos", [photo]);

    // The photo is safe at this point. If the run cannot start (another run is going, or the pipeline is not
    // built yet), say so instead of failing the upload, so the consultant does not have to shoot again.
    let runId: string | null = null;
    try {
      runId = startRun(deps, { scope: "partial", visitId, trigger: { type: "new_photo", photoId, itemId, partId } }).runId;
    } catch (error) {
      if (!(error instanceof NotImplementedError)) console.error("Could not start the partial run after a slot photo:", error);
    }
    const result: SlotPhotoUploadResult = { photo, runId };
    return c.json(result, runId ? 202 : 201);
  };
}
