import { useEffect, useRef, useState } from "react";
import { enqueueSync, outbox } from "../offline/outbox";
import { describeJobs, type QueuedJob } from "../offline/queue";
import { useOnline, useOutbox } from "../offline/useOutbox";
import { Icon, Spinner } from "./Icon";

const LABEL: Record<QueuedJob["job"]["kind"], string> = {
  edit: "An answer",
  removeSlotPhoto: "Removing a photo from a slot",
  photo: "A photo",
  slotPhoto: "A photo for a slot",
  voiceNote: "A voice note",
  transcript: "The transcript",
  run: "Filling the checklist",
};

/**
 * The strip under the header that says where the work is: offline and kept on the phone, on its way to the
 * server, or not accepted. It shows nothing while online with an empty outbox.
 */
export function OfflineBar() {
  const online = useOnline();
  const { jobs, syncing } = useOutbox();
  const waiting = jobs.filter((entry) => entry.error === undefined);
  const failed = jobs.filter((entry) => entry.error !== undefined);
  const [showFailed, setShowFailed] = useState(false);

  // "Everything is synced", shown for a moment when the outbox has just emptied.
  const [justSynced, setJustSynced] = useState(false);
  const hadWaiting = useRef(false);
  useEffect(() => {
    if (waiting.length > 0) {
      hadWaiting.current = true;
      setJustSynced(false);
      return;
    }
    if (!hadWaiting.current) return;
    hadWaiting.current = false;
    setJustSynced(true);
    const timer = window.setTimeout(() => setJustSynced(false), 4000);
    return () => window.clearTimeout(timer);
  }, [waiting.length]);

  const what = describeJobs(waiting);
  let tone = "bg-zinc-100 text-zinc-800";
  let icon = <Icon name="cloudOff" />;
  let text: string | null = null;
  let action: { label: string; run: () => void } | null = null;

  if (!online) {
    tone = "bg-amber-100 text-amber-950";
    text = waiting.length ? `Offline. ${capital(what)} saved on this phone. Sent when you are back online.` : "Offline. Keep working: photos, answers and voice notes are saved on this phone.";
  } else if (syncing) {
    icon = <Spinner />;
    text = `Sending ${what}…`;
  } else if (waiting.length) {
    icon = <Icon name="upload" />;
    text = `${capital(what)} waiting to be sent.`;
    action = { label: "Send now", run: enqueueSync };
  } else if (justSynced && failed.length === 0) {
    tone = "bg-emerald-100 text-emerald-950";
    icon = <Icon name="check" />;
    text = "Everything is sent. Nothing is waiting on this phone.";
  }

  if (!text && failed.length === 0) return null;

  return (
    <div data-testid="offline-bar" data-online={online} data-waiting={waiting.length} data-failed={failed.length}>
      {text && (
        <div role="status" aria-live="polite" className={`${tone} border-b border-black/5`}>
          <p className="mx-auto flex max-w-3xl items-center gap-2 px-4 py-2 text-sm font-medium">
            {icon}
            <span className="min-w-0 flex-1">{text}</span>
            {action && (
              <button type="button" onClick={action.run} className="shrink-0 rounded-full bg-white px-3 py-1 text-sm font-semibold ring-1 ring-inset ring-zinc-300 hover:bg-zinc-50">
                {action.label}
              </button>
            )}
          </p>
        </div>
      )}
      {failed.length > 0 && (
        <div role="alert" className="border-b border-rose-200 bg-rose-50 text-rose-900">
          <div className="mx-auto max-w-3xl px-4 py-2 text-sm">
            <button type="button" onClick={() => setShowFailed((open) => !open)} aria-expanded={showFailed} className="flex w-full items-center gap-2 text-left font-medium">
              <Icon name="alert" />
              <span className="flex-1">{failed.length === 1 ? "1 thing was not accepted by the server." : `${failed.length} things were not accepted by the server.`}</span>
              <span className="underline underline-offset-2">{showFailed ? "Hide" : "Show"}</span>
            </button>
            {showFailed && (
              <ul className="mt-2 space-y-2">
                {failed.map((entry) => (
                  <li key={entry.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-inset ring-rose-200">
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{LABEL[entry.job.kind]}</span>
                      {"file" in entry.job && <span className="text-rose-700"> ({entry.job.file.name})</span>}: {entry.error}
                    </span>
                    <button type="button" onClick={() => void outbox.retry(entry.id).then(enqueueSync)} className="rounded-full px-3 py-1 font-semibold ring-1 ring-inset ring-rose-300 hover:bg-rose-50">
                      Try again
                    </button>
                    <button type="button" onClick={() => void outbox.discard(entry.id)} className="rounded-full px-3 py-1 font-semibold text-rose-700 hover:bg-rose-50">
                      Discard
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
