/** The phone's own database (IndexedDB): the outbox jobs, and the last copy of each visit that was loaded. */
const NAME = "site-visit-offline";
const VERSION = 1;
export const JOBS = "jobs";
export const CACHE = "cache";

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(JOBS)) db.createObjectStore(JOBS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(CACHE)) db.createObjectStore(CACHE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("The phone's storage could not be opened."));
  }).catch((error: unknown) => {
    opening = null;
    throw error;
  }));
}

async function run<T>(storeName: string, mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    const request = work(transaction.objectStore(storeName));
    // A write counts only when the whole transaction is through, not when the request alone succeeded.
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error ?? request.error ?? new Error("The phone's storage failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("The phone's storage is full."));
  });
}

export const dbAll = <T>(store: string) => run<T[]>(store, "readonly", (s) => s.getAll() as IDBRequest<T[]>);
export const dbGet = <T>(store: string, key: string) => run<T | undefined>(store, "readonly", (s) => s.get(key) as IDBRequest<T | undefined>);
export const dbPut = (store: string, value: unknown, key?: string) => run(store, "readwrite", (s) => s.put(value, key)).then(() => undefined);
export const dbDelete = (store: string, key: string) => run(store, "readwrite", (s) => s.delete(key)).then(() => undefined);
export const dbClear = (store: string) => run(store, "readwrite", (s) => s.clear()).then(() => undefined);
