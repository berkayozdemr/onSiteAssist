/**
 * Photo upload and serve routes. Owner: photo pipeline thread.
 *   POST /api/visits/:id/photos   bulk upload, many files in one multipart request (field name "photos" or "file")
 *   GET  /api/photos/:photoId     the stored photo, or a thumbnail with ?w=<pixels>
 *
 * Upload only stores the files and their rows. Looking at them is step 2 of the pipeline run.
 */
import { createHash } from "node:crypto";
import { newId, type PhotoOrigin, type PhotoRecord } from "@onsite/shared";
import type { Handler } from "hono";
import sharp from "sharp";
import type { Partners } from "../partners";

const MAX_FILES_PER_REQUEST = 100;
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);
const MAX_THUMBNAIL_PX = 2000;

/** The parts of a web File this route uses. */
type UploadedFile = { name: string; type: string; size: number; arrayBuffer(): Promise<ArrayBuffer> };

/** Builds the stored record for one uploaded file. Exported for the guided camera and homeowner upload routes. */
export async function storeUploadedPhoto(
  partners: Pick<Partners, "storage">,
  input: { visitId: string; data: Uint8Array; mimeType: string; fileName?: string; origin: PhotoOrigin },
): Promise<PhotoRecord> {
  const photoId = newId("p");
  const filePath = await partners.storage.put({ visitId: input.visitId, photoId, mimeType: input.mimeType, data: input.data });
  return {
    photoId,
    visitId: input.visitId,
    filePath,
    fileHash: createHash("sha256").update(input.data).digest("hex"),
    mimeType: input.mimeType,
    origin: input.origin,
    uploadedAt: new Date().toISOString(),
    ...(input.fileName ? { fileName: input.fileName } : {}),
    category: null,
    caption: null,
    quality: null,
    readableText: [],
    duplicateOfPhotoId: null,
    model: null,
    analyzedAt: null,
  };
}

export function uploadPhotosRoute(partners: Pick<Partners, "storage" | "store">): Handler {
  return async (c) => {
    const visitId = c.req.param("id") ?? "";
    if (!(await partners.store.getVisit(visitId))) return c.json({ error: "not_found", message: "Unknown visit." }, 404);

    const form = await c.req.formData().catch(() => null);
    if (!form) return c.json({ error: "bad_request", message: "Send the photos as multipart form data." }, 400);
    const files = [...form.getAll("photos"), ...form.getAll("file")].filter((entry) => typeof entry !== "string") as unknown as UploadedFile[];
    if (files.length === 0) return c.json({ error: "bad_request", message: "No photos in the request. Use the form field \"photos\"." }, 400);
    if (files.length > MAX_FILES_PER_REQUEST) return c.json({ error: "bad_request", message: `At most ${MAX_FILES_PER_REQUEST} photos per request.` }, 400);

    const photos: PhotoRecord[] = [];
    const rejected: { fileName: string; reason: string }[] = [];
    for (const file of files) {
      if (!ALLOWED_TYPES.has(file.type)) rejected.push({ fileName: file.name, reason: "Not a supported image type." });
      else if (file.size > MAX_FILE_BYTES) rejected.push({ fileName: file.name, reason: "Larger than 25 MB." });
      else photos.push(await storeUploadedPhoto(partners, { visitId, data: new Uint8Array(await file.arrayBuffer()), mimeType: file.type, fileName: file.name, origin: "upload" }));
    }
    if (photos.length > 0) await partners.store.insert("photos", photos);
    return c.json({ photos, rejected }, photos.length > 0 ? 201 : 400);
  };
}

export function servePhotoRoute(partners: Pick<Partners, "storage" | "store">): Handler {
  return async (c) => {
    const rows = await partners.store.query<{ file_path: string }>("SELECT file_path FROM photos WHERE photo_id = {photoId:String} LIMIT 1", { photoId: c.req.param("photoId") ?? "" });
    const row = rows[0];
    if (!row) return c.json({ error: "not_found" }, 404);
    const file = await partners.storage.get(row.file_path);

    const width = Number(c.req.query("w"));
    if (Number.isFinite(width) && width > 0) {
      const thumbnail = await sharp(file.data, { failOn: "none" }).rotate().resize({ width: Math.min(Math.round(width), MAX_THUMBNAIL_PX), withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer();
      return c.body(new Uint8Array(thumbnail), 200, { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=31536000, immutable" });
    }
    // A stored photo never changes, so the app may keep it.
    return c.body(new Uint8Array(file.data), 200, { "Content-Type": file.mimeType, "Cache-Control": "private, max-age=31536000, immutable" });
  };
}
