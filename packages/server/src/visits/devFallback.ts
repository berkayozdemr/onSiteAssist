/**
 * Development fallbacks, so the app runs before the partner clients are configured:
 *   - no CLICKHOUSE_URL: rows are kept in memory (memoryStore.ts)
 *   - photo storage not built yet: files go to LOCAL_PHOTO_DIR on disk
 * Both keep the partner interfaces, so routes and pipeline steps do not know the difference.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import type { Config } from "../config";
import { NotImplementedError } from "../errors";
import type { Partners, PhotoStorage } from "../partners";
import { MemoryStore } from "./memoryStore";

const EXTENSIONS: Record<string, string> = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/heic": ".heic" };
const MIME_TYPES: Record<string, string> = Object.fromEntries(Object.entries(EXTENSIONS).map(([mime, ext]) => [ext, mime]));

function localPhotoStorage(localDir: string): PhotoStorage {
  const root = resolve(localDir);
  return {
    async put({ visitId, photoId, mimeType, data }) {
      const filePath = join(root, "visits", visitId, `${photoId}${EXTENSIONS[mimeType] ?? ".jpg"}`);
      await mkdir(dirname(filePath), { recursive: true });
      await writeFile(filePath, data);
      return filePath;
    },
    async get(filePath) {
      const full = resolve(filePath);
      if (!full.startsWith(root)) throw new Error("Photo path is outside the local photo folder.");
      return { mimeType: MIME_TYPES[extname(full)] ?? "image/jpeg", data: new Uint8Array(await readFile(full)) };
    },
  };
}

/** Uses the real storage, and switches to the local folder for good once the real one says it is not built. */
function storageWithFallback(real: PhotoStorage, localDir: string): PhotoStorage {
  const local = localPhotoStorage(localDir);
  let useLocal = false;
  const call = async <T>(run: (storage: PhotoStorage) => Promise<T>): Promise<T> => {
    if (useLocal) return run(local);
    try {
      return await run(real);
    } catch (error) {
      if (!(error instanceof NotImplementedError)) throw error;
      useLocal = true;
      return run(local);
    }
  };
  return { put: (input) => call((storage) => storage.put(input)), get: (filePath) => call((storage) => storage.get(filePath)) };
}

export function withDevFallbacks(partners: Partners, config: Config): Partners {
  const store = config.clickhouse.url ? partners.store : new MemoryStore();
  if (store !== partners.store) console.log("ClickHouse is not configured: keeping rows in memory. They are lost on restart.");
  return { ...partners, store, storage: storageWithFallback(partners.storage, config.storage.localDir) };
}
