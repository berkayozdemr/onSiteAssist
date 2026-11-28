import type { VisitDetail } from "@onsite/shared";
import { useRef, useState } from "react";
import { ApiError, uploadPhotos, uploadTranscript } from "../api";
import { enqueue, isOffline, storeFile } from "../offline/outbox";
import { shrinkPhoto } from "../lib/resizeImage";
import { Icon, Spinner } from "./Icon";
import { Thumb } from "./Thumb";

const BATCH = 6;

/**
 * The inputs of a visit: bulk photo upload, the transcript file, and the run button.
 * Before the first run it is the main thing on the page. Afterwards it folds into one summary line.
 */
export function UploadPanel({
  visit,
  pendingPhotos = 0,
  runQueued = false,
  running,
  starting,
  onChanged,
  onRun,
  onOpenPhoto,
}: {
  visit: VisitDetail;
  /** Photos picked offline that wait on the phone to be uploaded. */
  pendingPhotos?: number;
  /** True when "Fill the checklist" was tapped offline and waits in the outbox. */
  runQueued?: boolean;
  running: boolean;
  starting: boolean;
  onChanged: () => void;
  onRun: () => void;
  onOpenPhoto: (photoId: string) => void;
}) {
  const hasRun = visit.output !== null;
  const [open, setOpen] = useState(!hasRun);
  const [upload, setUpload] = useState<{ done: number; total: number } | null>(null);
  const [transcriptBusy, setTranscriptBusy] = useState(false);
  const [messages, setMessages] = useState<string[]>([]);
  const photoInput = useRef<HTMLInputElement>(null);
  const transcriptInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const addPhotos = async (list: FileList | File[] | null) => {
    const files = [...(list ?? [])].filter((file) => file.type.startsWith("image/"));
    if (files.length === 0) return;
    const notes: string[] = [];
    setMessages([]);
    setUpload({ done: 0, total: files.length });
    let start = 0;
    try {
      for (; start < files.length; start += BATCH) {
        const batch = await Promise.all(files.slice(start, start + BATCH).map(shrinkPhoto));
        const result = await uploadPhotos(visit.visitId, batch);
        for (const rejected of result.rejected) notes.push(`${rejected.fileName}: ${rejected.reason}`);
        setUpload({ done: Math.min(start + BATCH, files.length), total: files.length });
        onChanged();
      }
    } catch (error) {
      if (isOffline(error)) {
        // No connection: everything from this batch on is kept on the phone and uploaded later, one by one.
        const rest = files.slice(start);
        try {
          for (const file of rest) {
            const small = await shrinkPhoto(file);
            await enqueue({ kind: "photo", visitId: visit.visitId, file: await storeFile(small, small.name) });
          }
          // Nobody should have to remember to come back and press the button: the run is queued behind the photos.
          await enqueue({ kind: "run", visitId: visit.visitId });
          notes.push(`You are offline. ${rest.length === 1 ? "1 photo is" : `${rest.length} photos are`} saved on this phone. When you are back online they upload and the checklist is filled.`);
        } catch {
          notes.push("You are offline and the phone's storage is full, so not every photo could be saved. Free some space and add them again.");
        }
      } else notes.push(error instanceof ApiError ? error.message : "The upload failed. Try again.");
    }
    setUpload(null);
    setMessages(notes);
    if (photoInput.current) photoInput.current.value = "";
  };

  const addTranscript = async (file: File | undefined) => {
    if (!file) return;
    setMessages([]);
    setTranscriptBusy(true);
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await file.text());
      } catch {
        throw new ApiError(400, "That file is not JSON. Pick the transcript file exported from Reonic.");
      }
      try {
        await uploadTranscript(visit.visitId, parsed);
        onChanged();
      } catch (error) {
        if (!isOffline(error)) throw error;
        await enqueue({ kind: "transcript", visitId: visit.visitId, transcript: parsed });
        setMessages(["You are offline. The transcript is saved on this phone and uploads when you are back online."]);
      }
    } catch (error) {
      setMessages([error instanceof ApiError ? error.message : "The transcript could not be uploaded."]);
    }
    setTranscriptBusy(false);
    if (transcriptInput.current) transcriptInput.current.value = "";
  };

  const busy = upload !== null || transcriptBusy;
  const ready = visit.photoCount > 0 || visit.segmentCount > 0 || pendingPhotos > 0;
  const inputs = (
    <>
      <input ref={photoInput} type="file" accept="image/*" multiple hidden onChange={(event) => void addPhotos(event.target.files)} />
      <input ref={transcriptInput} type="file" accept="application/json,.json" hidden onChange={(event) => void addTranscript(event.target.files?.[0])} />
    </>
  );

  if (!open) {
    return (
      <section className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white px-3.5 py-2.5 shadow-sm">
        {inputs}
        <button type="button" onClick={() => setOpen(true)} className="flex min-w-0 flex-1 items-center gap-3 text-left text-sm text-zinc-600">
          <span className="inline-flex items-center gap-1.5">
            <Icon name="image" className="text-zinc-400" /> {visit.photoCount} {visit.photoCount === 1 ? "photo" : "photos"}
          </span>
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Icon name="quote" className="text-zinc-400" /> <span className="truncate">{visit.segmentCount ? `Transcript, ${visit.segmentCount} lines` : "No transcript"}</span>
          </span>
          <Icon name="chevronDown" className="ml-auto text-zinc-400" />
        </button>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
      {inputs}
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-ink">{hasRun ? "Photos and transcript" : "Add the visit's photos and transcript"}</h2>
        {hasRun && (
          <button type="button" onClick={() => setOpen(false)} className="-mr-1 rounded-full p-1.5 text-zinc-500 hover:bg-zinc-100" aria-label="Collapse">
            <Icon name="x" />
          </button>
        )}
      </div>
      {!hasRun && <p className="mt-1 text-sm text-zinc-500">Upload everything at once, unsorted. The photos are matched to the checklist for you.</p>}

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => photoInput.current?.click()}
          onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => { event.preventDefault(); setDragging(false); void addPhotos(event.dataTransfer.files); }}
          className={`flex min-h-28 flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-4 text-center transition ${dragging ? "border-brand-500 bg-brand-50" : "border-zinc-300 bg-zinc-50 hover:border-zinc-400 hover:bg-zinc-100/50"}`}
        >
          {upload ? (
            <>
              <Spinner className="size-6 text-brand-500" />
              <span className="text-sm font-medium text-zinc-800">
                Uploading {Math.min(upload.done + BATCH, upload.total)} of {upload.total}
              </span>
              <span className="h-1.5 w-40 overflow-hidden rounded-full bg-zinc-200">
                <span className="block h-full rounded-full bg-brand-gradient transition-[width]" style={{ width: `${(upload.done / upload.total) * 100}%` }} />
              </span>
            </>
          ) : (
            <>
              <Icon name="upload" className="size-6 text-brand-500" />
              <span className="text-sm font-semibold text-ink">{visit.photoCount ? "Add more photos" : "Add photos"}</span>
              <span className="text-xs text-zinc-500">
                {pendingPhotos > 0 ? `${visit.photoCount} uploaded, ${pendingPhotos} saved on this phone` : visit.photoCount ? `${visit.photoCount} uploaded` : "Pick many at once from the gallery"}
              </span>
            </>
          )}
        </button>

        <button
          type="button"
          disabled={busy || visit.segmentCount > 0}
          onClick={() => transcriptInput.current?.click()}
          className={`flex min-h-28 flex-col items-center justify-center gap-1.5 rounded-xl border-2 px-4 py-4 text-center transition ${visit.segmentCount ? "border-emerald-200 bg-emerald-50" : "border-dashed border-zinc-300 bg-zinc-50 hover:border-zinc-400 hover:bg-zinc-100/50"}`}
        >
          {transcriptBusy ? <Spinner className="size-6 text-brand-500" /> : <Icon name={visit.segmentCount ? "check" : "file"} className={`size-6 ${visit.segmentCount ? "text-emerald-600" : "text-brand-500"}`} />}
          <span className="text-sm font-semibold text-ink">{visit.segmentCount ? "Transcript attached" : "Add the transcript"}</span>
          <span className="text-xs text-zinc-500">{visit.segmentCount ? `${visit.segmentCount} lines` : "The JSON file from the meeting recording"}</span>
        </button>
      </div>

      {visit.photos.length > 0 && (
        <div className="no-scrollbar -mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {visit.photos.map((photo) => (
            <Thumb key={photo.photoId} visitId={visit.visitId} photoId={photo.photoId} photo={photo} onClick={() => onOpenPhoto(photo.photoId)} className="size-14" />
          ))}
        </div>
      )}

      {messages.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {messages.slice(0, 4).map((message) => (
            <li key={message}>{message}</li>
          ))}
          {messages.length > 4 && <li>and {messages.length - 4} more.</li>}
        </ul>
      )}

      <button
        type="button"
        disabled={!ready || busy || running || starting || runQueued}
        onClick={onRun}
        className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-4 py-3 text-base font-semibold text-paper shadow-sm transition hover:bg-ink-soft disabled:bg-zinc-200 disabled:text-zinc-500 disabled:shadow-none"
      >
        {running || starting ? <Spinner /> : <Icon name={hasRun ? "refresh" : "sparkle"} className="size-5" />}
        {running ? "Filling the checklist" : runQueued ? "Fills when you are back online" : hasRun ? "Run again" : "Fill the checklist"}
      </button>
      {!ready && <p className="mt-2 text-center text-xs text-zinc-500">Add photos or a transcript first.</p>}
      {hasRun && ready && <p className="mt-2 text-center text-xs text-zinc-500">Answers you set yourself are kept.</p>}
    </section>
  );
}
