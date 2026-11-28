/**
 * Photo files. A Google Cloud Storage bucket when GCS_BUCKET is set, a local folder otherwise.
 * Owner: partners thread. Cloud Run copies do not share a disk, so deployed photos must go to the bucket.
 * On Cloud Run the bucket is reached with the service's own Google account, so there is no key to configure.
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, extname, resolve, sep } from "node:path";
import { Storage } from "@google-cloud/storage";
import type { Config } from "../config";

export interface PhotoStorage {
  /** Stores the bytes and returns the path to keep in PhotoRecord.filePath. */
  put(input: { visitId: string; photoId: string; mimeType: string; data: Uint8Array }): Promise<string>;
  get(filePath: string): Promise<{ mimeType: string; data: Uint8Array }>;
  /** Deletes every file of a visit, for erasure and retention. Safe to repeat: a visit without files is fine. */
  removeVisit(visitId: string): Promise<void>;
}

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/heic": ".heic",
  "image/heif": ".heif",
  "image/gif": ".gif",
  "application/pdf": ".pdf",
};
const MIME_TYPES: Record<string, string> = Object.fromEntries(Object.entries(EXTENSIONS).map(([mime, ext]) => [ext, mime]));
MIME_TYPES[".jpeg"] = "image/jpeg";

/** Ids are ours, but they end up in a path, so anything outside letters, digits, "_" and "-" is replaced. */
const safe = (id: string) => id.replace(/[^A-Za-z0-9_-]/g, "_");
const visitFolder = (visitId: string) => `visits/${safe(visitId)}/`;
const objectName = (input: { visitId: string; photoId: string; mimeType: string }) =>
  `${visitFolder(input.visitId)}${safe(input.photoId)}${EXTENSIONS[input.mimeType.toLowerCase()] ?? ".bin"}`;
const mimeOf = (path: string) => MIME_TYPES[extname(path).toLowerCase()] ?? "application/octet-stream";

export function createPhotoStorage(config: Config["storage"]): PhotoStorage {
  return config.bucket ? createBucketStorage(config.bucket, config.projectId) : createLocalStorage(config.localDir);
}

export function createLocalStorage(localDir: string): PhotoStorage {
  const root = resolve(localDir);
  return {
    put: async (input) => {
      const path = resolve(root, objectName(input));
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, input.data);
      return path;
    },
    get: async (filePath) => {
      const path = resolve(filePath);
      if (!path.startsWith(root + sep)) throw new Error("Photo path is outside the photo folder.");
      return { mimeType: mimeOf(path), data: new Uint8Array(await readFile(path)) };
    },
    removeVisit: async (visitId) => {
      await rm(resolve(root, visitFolder(visitId)), { recursive: true, force: true });
    },
  };
}

function createBucketStorage(bucketName: string, projectId: string | undefined): PhotoStorage {
  const bucket = new Storage(projectId ? { projectId } : {}).bucket(bucketName);
  const prefix = `gs://${bucketName}/`;
  return {
    put: async (input) => {
      const name = objectName(input);
      await bucket.file(name).save(Buffer.from(input.data), { contentType: input.mimeType, resumable: false });
      return prefix + name;
    },
    get: async (filePath) => {
      if (!filePath.startsWith(prefix)) throw new Error("Photo path is not in the configured bucket.");
      const [data] = await bucket.file(filePath.slice(prefix.length)).download();
      return { mimeType: mimeOf(filePath), data: new Uint8Array(data) };
    },
    removeVisit: async (visitId) => {
      await bucket.deleteFiles({ prefix: visitFolder(visitId) });
    },
  };
}
