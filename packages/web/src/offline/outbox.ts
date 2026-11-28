/**
 * The app's one outbox: the queue from `queue.ts`, stored in IndexedDB, sent with the API.
 *
 * Usage, for any call that should survive a dead spot:
 *
 *   try {
 *     await editItem(visitId, itemId, edit);
 *   } catch (error) {
 *     if (!isOffline(error)) throw error;
 *     await outbox.add({ kind: "edit", visitId, itemId, edit });   // stored on the phone, sent later
 *   }
 *
 * It sends by itself when the connection is back, when the app comes to the front, and every few seconds
 * while something is waiting. Pages read it with `useOutbox()`.
 */
import { ApiError, editItem, removeSlotPhoto, SESSION_CHANGED_EVENT, startRun, uploadPhotos, uploadTranscript } from "../api";
import { uploadSlotPhoto } from "../camera/capture";
import { sendVoiceNote } from "../voice/recordWav";
import { dbAll, dbDelete, dbPut, JOBS } from "./db";
import { isOnline, onNetworkChange, reportNetwork } from "./network";
import { createOutbox, SendError, type Job, type QueuedJob, type StoredFile } from "./queue";

/** True when a call failed because the server could not be reached, so the work should go to the outbox. */
export const isOffline = (error: unknown) => error instanceof ApiError && error.status === 0;

export async function storeFile(blob: Blob, name: string): Promise<StoredFile> {
  return { name, type: blob.type || "application/octet-stream", bytes: await blob.arrayBuffer() };
}
const fileOf = (stored: StoredFile) => new File([stored.bytes], stored.name, { type: stored.type });

/** A queued upload may take its time: it runs in the background, and the phone may be on a weak signal. */
const UPLOAD_TIMEOUT_MS = 120_000;

async function send(job: Job): Promise<void> {
  try {
    switch (job.kind) {
      case "edit":
        await editItem(job.visitId, job.itemId, job.edit);
        return;
      case "removeSlotPhoto":
        // 404 means the photo is no longer in the slot, which is what was asked for.
        await removeSlotPhoto(job.visitId, job.itemId, job.partId, job.photoId).catch((error: unknown) => {
          if (!(error instanceof ApiError && error.status === 404)) throw error;
        });
        return;
      case "photo": {
        const result = await uploadPhotos(job.visitId, [fileOf(job.file)], UPLOAD_TIMEOUT_MS);
        if (result.rejected[0]) throw new SendError(400, result.rejected[0].reason);
        return;
      }
      // The server re-checks the item by itself after a slot photo or a voice note, but not while another
      // re-check is still going, which is the normal case when several are sent in a row. Then a run is
      // queued behind them, so nothing that was captured offline is left unprocessed.
      case "slotPhoto": {
        const result = await uploadSlotPhoto(job, fileOf(job.file), AbortSignal.timeout(UPLOAD_TIMEOUT_MS));
        if (result.runId === null) await enqueue({ kind: "run", visitId: job.visitId });
        return;
      }
      case "voiceNote": {
        const reply = await sendVoiceNote(job.visitId, fileOf(job.file), job.itemId, AbortSignal.timeout(UPLOAD_TIMEOUT_MS));
        if (!reply.runStarted && reply.facts.length > 0) await enqueue({ kind: "run", visitId: job.visitId });
        return;
      }
      case "transcript":
        await uploadTranscript(job.visitId, job.transcript);
        return;
      case "run":
        await startRun(job.visitId);
        return;
    }
  } catch (error) {
    if (error instanceof SendError) throw error;
    if (error instanceof ApiError) throw new SendError(error.status, error.message);
    throw error;
  }
}

export const outbox = createOutbox({
  store: {
    all: () => dbAll<QueuedJob>(JOBS),
    put: (entry) => dbPut(JOBS, entry),
    remove: (id) => dbDelete(JOBS, id),
  },
  send,
  onUnreachable: () => reportNetwork(false),
});

let persistAsked = false;
/** Stores a job on the phone and tries to send it. Resolves once it is stored. */
export async function enqueue(job: Job): Promise<void> {
  await outbox.add(job);
  // Ask the browser not to clear this site's storage when the phone runs low. Once is enough.
  if (!persistAsked) {
    persistAsked = true;
    void navigator.storage?.persist?.().catch(() => false);
  }
  if (isOnline()) void outbox.sync();
}

/** "Send now": tries at once, whatever the last word on the network was. */
export const enqueueSync = () => void outbox.sync();

const RETRY_MS = 15_000;

/** Called once when the app starts. */
export function startOutbox() {
  const kick = () => void outbox.sync();
  void outbox.load().then(kick);
  onNetworkChange(() => isOnline() && kick());
  document.addEventListener("visibilitychange", () => !document.hidden && kick());
  // Signed in again after the session ran out: what was held back can go now.
  window.addEventListener(SESSION_CHANGED_EVENT, (event) => (event as CustomEvent<boolean>).detail === true && kick());
  // Covers what the events miss: a server that was busy, or a signal that came back without an "online" event.
  window.setInterval(() => {
    if (!document.hidden && outbox.getState().jobs.some((entry) => entry.error === undefined)) kick();
  }, RETRY_MS);
}
