/**
 * Photo files. A Google Cloud Storage bucket when GCS_BUCKET is set, a local folder otherwise.
 * Owner: partners thread. Cloud Run copies do not share a disk, so deployed photos must go to the bucket.
 */
import type { Config } from "../config";
import { NotImplementedError } from "../errors";

export interface PhotoStorage {
  /** Stores the bytes and returns the path to keep in PhotoRecord.filePath. */
  put(input: { visitId: string; photoId: string; mimeType: string; data: Uint8Array }): Promise<string>;
  get(filePath: string): Promise<{ mimeType: string; data: Uint8Array }>;
}

export function createPhotoStorage(_config: Config["storage"]): PhotoStorage {
  return {
    put: async () => {
      throw new NotImplementedError("partners/storage.put");
    },
    get: async () => {
      throw new NotImplementedError("partners/storage.get");
    },
  };
}
