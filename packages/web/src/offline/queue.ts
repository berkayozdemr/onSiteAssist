/**
 * The outbox: work done without a connection, kept on the phone until it can be sent.
 *
 * This file is the logic only, with the storage and the sending passed in, so it can be tested without a
 * browser. `outbox.ts` wires it to IndexedDB and the API.
 *
 * Rules:
 *   - Jobs are sent oldest first, one at a time.
 *   - No connection, or the sign-in ran out: the pass stops and everything stays queued.
 *   - The server is busy or failing (409, 429, 5xx): the rest of that visit waits, other visits go on.
 *   - The server turns a job down for good (other 4xx): the job is kept as failed with the reason, so the
 *     person can see it and discard it. It never blocks the jobs behind it.
 *   - A newer edit of the same item replaces the older one that is still waiting.
 *   - "Fill the checklist" for a visit is always sent after that visit's photos and transcript.
 */
import type { HumanEdit } from "@onsite/shared";

/** A file as it is stored. Bytes instead of a Blob, because some mobile browsers lose Blobs in IndexedDB. */
export type StoredFile = { name: string; type: string; bytes: ArrayBuffer };

export type Job =
  | { kind: "edit"; visitId: string; itemId: string; edit: HumanEdit }
  | { kind: "removeSlotPhoto"; visitId: string; itemId: string; partId: string; photoId: string }
  | { kind: "photo"; visitId: string; file: StoredFile }
  | { kind: "slotPhoto"; visitId: string; itemId: string; partId: string; file: StoredFile }
  | { kind: "voiceNote"; visitId: string; itemId?: string; file: StoredFile }
  | { kind: "transcript"; visitId: string; transcript: unknown }
  | { kind: "run"; visitId: string };

export type QueuedJob = {
  id: string;
  /** Sort key. Milliseconds, made unique so two jobs added in the same instant keep their order. */
  order: number;
  createdAt: number;
  attempts: number;
  /** Set when the server turned the job down for good. */
  error?: string;
  job: Job;
};

export type JobStore = {
  all(): Promise<QueuedJob[]>;
  put(entry: QueuedJob): Promise<void>;
  remove(id: string): Promise<void>;
};

/** How a send attempt ended. `status` is the HTTP status, 0 when the server could not be reached. */
export class SendError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export type OutboxState = {
  jobs: QueuedJob[];
  syncing: boolean;
  /** Counts up each time a job was sent, so pages know to read the visit again. */
  sent: number;
};

export type OutboxOptions = {
  store: JobStore;
  send: (job: Job) => Promise<void>;
  now?: () => number;
  newId?: () => string;
  /** Asked before a pass and after a network failure. */
  onUnreachable?: () => void;
};

const waiting = (entry: QueuedJob) => entry.error === undefined;

export function classify(error: unknown): "offline" | "sign_in" | "later" | "rejected" {
  const status = error instanceof SendError ? error.status : -1;
  if (status === 0) return "offline";
  if (status === 401) return "sign_in";
  if (status === 408 || status === 409 || status === 425 || status === 429 || status >= 500) return "later";
  // An error that is not from the server (a bug, a broken stored file) would fail the same way every time.
  return "rejected";
}

export function createOutbox({ store, send, now = Date.now, newId = () => crypto.randomUUID(), onUnreachable }: OutboxOptions) {
  let state: OutboxState = { jobs: [], syncing: false, sent: 0 };
  const listeners = new Set<() => void>();
  let loaded: Promise<void> | null = null;
  let again = false;
  let lastOrder = 0;

  const set = (patch: Partial<OutboxState>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };
  const sorted = (jobs: QueuedJob[]) => [...jobs].sort((a, b) => a.order - b.order);
  const nextOrder = () => (lastOrder = Math.max(now(), lastOrder + 1));

  const load = () =>
    (loaded ??= store
      .all()
      .then((jobs) => {
        lastOrder = jobs.reduce((max, entry) => Math.max(max, entry.order), 0);
        set({ jobs: sorted(jobs) });
      })
      .catch(() => undefined));

  const drop = async (id: string) => {
    await store.remove(id);
    set({ jobs: state.jobs.filter((entry) => entry.id !== id) });
  };
  const save = async (entry: QueuedJob) => {
    await store.put(entry);
    set({ jobs: sorted([...state.jobs.filter((other) => other.id !== entry.id), entry]) });
  };

  /** Adds a job. Resolves once it is safely stored on the phone. */
  async function add(job: Job): Promise<void> {
    await load();
    if (job.kind === "edit") {
      for (const old of state.jobs) if (waiting(old) && old.job.kind === "edit" && old.job.visitId === job.visitId && old.job.itemId === job.itemId) await drop(old.id);
    }
    if (job.kind === "run") {
      if (state.jobs.some((entry) => waiting(entry) && entry.job.kind === "run" && entry.job.visitId === job.visitId)) return;
    }
    await save({ id: newId(), order: nextOrder(), createdAt: now(), attempts: 0, job });
    // New input for a visit whose run is already queued: the run moves behind it.
    if (job.kind === "photo" || job.kind === "transcript") {
      const run = state.jobs.find((entry) => waiting(entry) && entry.job.kind === "run" && entry.job.visitId === job.visitId);
      if (run) await save({ ...run, order: nextOrder() });
    }
  }

  /** Sends what is waiting. Safe to call at any time; a call during a pass asks for one more pass after it. */
  async function sync(): Promise<void> {
    await load();
    if (state.syncing) {
      again = true;
      return;
    }
    if (!state.jobs.some(waiting)) return;
    set({ syncing: true });
    try {
      do {
        again = false;
        const held = new Set<string>();
        for (const entry of state.jobs.filter(waiting)) {
          // A discard during the pass.
          if (!state.jobs.some((other) => other.id === entry.id)) continue;
          if (held.has(entry.job.visitId)) continue;
          try {
            await send(entry.job);
            await drop(entry.id);
            set({ sent: state.sent + 1 });
          } catch (error) {
            const outcome = classify(error);
            if (outcome === "offline") onUnreachable?.();
            if (outcome === "offline" || outcome === "sign_in") return;
            if (outcome === "later") {
              held.add(entry.job.visitId);
              await save({ ...entry, attempts: entry.attempts + 1 });
            } else {
              await save({ ...entry, attempts: entry.attempts + 1, error: error instanceof Error && error.message ? error.message : "The server did not accept this." });
            }
          }
        }
      } while (again);
    } finally {
      set({ syncing: false });
    }
  }

  return {
    add,
    sync,
    load,
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Throws a job away, for example a photo the server turned down. */
    discard: async (id: string) => {
      await load();
      await drop(id);
    },
    /** Puts a failed job back in line. */
    retry: async (id: string) => {
      await load();
      const entry = state.jobs.find((other) => other.id === id);
      if (entry) await save({ ...entry, error: undefined });
    },
  };
}

export type Outbox = ReturnType<typeof createOutbox>;

const NOUN: Record<Job["kind"], [string, string]> = {
  edit: ["answer", "answers"],
  removeSlotPhoto: ["change", "changes"],
  photo: ["photo", "photos"],
  slotPhoto: ["photo", "photos"],
  voiceNote: ["voice note", "voice notes"],
  transcript: ["transcript", "transcripts"],
  run: ["", ""],
};

/** "3 photos, 2 answers and 1 voice note". The queued run is not counted: it is not something the person made. */
export function describeJobs(jobs: QueuedJob[]): string {
  const counts = new Map<string, { count: number; plural: string }>();
  for (const { job } of jobs) {
    const [one, many] = NOUN[job.kind];
    if (!one) continue;
    const entry = counts.get(one) ?? { count: 0, plural: many };
    entry.count += 1;
    counts.set(one, entry);
  }
  const parts = [...counts].map(([one, { count, plural }]) => `${count} ${count === 1 ? one : plural}`);
  if (parts.length === 0) return jobs.length ? "the checklist run" : "";
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}
