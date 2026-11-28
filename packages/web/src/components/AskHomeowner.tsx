import type { OutreachRequest } from "@onsite/shared";
import { useEffect, useState } from "react";
import { outreach } from "../api";
import { Icon, Spinner } from "./Icon";

export type AskTarget = { itemId: string; partId: string | null; title: string };

/**
 * Asks the homeowner about one open item. The message goes out by WhatsApp, where an assistant then looks
 * after the conversation (checks the photo, explains what is wrong, leads back when the reply is about
 * something else), and by SMS when WhatsApp cannot be used. The text is drafted by the server and can be
 * edited. Nothing is sent until the consultant taps Send.
 *
 * After a run the server writes the messages for everything that is still missing ahead of time. Such a draft
 * comes in as `prepared` and is shown at once; only an item without one is drafted when the sheet opens.
 */
export function AskHomeowner({
  visitId,
  target,
  phone,
  prepared,
  onSent,
}: {
  visitId: string;
  target: AskTarget;
  phone: string | null;
  /** The draft the server wrote ahead for this item, if there is one. */
  prepared?: OutreachRequest;
  onSent: () => void;
}) {
  const ready = prepared?.status === "draft" ? prepared : null;
  const [request, setRequest] = useState<OutreachRequest | null>(ready);
  const [uploadUrl, setUploadUrl] = useState(ready ? `${window.location.origin}/h/${ready.token}` : "");
  const [message, setMessage] = useState(ready?.message ?? "");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<OutreachRequest | null>(null);

  useEffect(() => {
    if (ready) return;
    let stale = false;
    outreach(visitId, { itemId: target.itemId, partId: target.partId })
      .then((reply) => {
        if (stale) return;
        setRequest(reply.request);
        setMessage(reply.request.message);
        setUploadUrl(reply.uploadUrl);
      })
      .catch((cause: unknown) => !stale && setError(cause instanceof Error ? cause.message : "The message could not be drafted."));
    return () => {
      stale = true;
    };
    // `ready` is read once, when the sheet opens. A draft that arrives later does not replace what is being edited.
  }, [visitId, target.itemId, target.partId]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async () => {
    if (!request) return;
    setSending(true);
    setError(null);
    try {
      const reply = await outreach(visitId, { requestId: request.requestId, send: true, message: message.trim() || undefined });
      setSent(reply.request);
      onSent();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The message could not be sent.");
    }
    setSending(false);
  };

  if (sent) {
    return (
      <div className="py-6 text-center">
        <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
          <Icon name="check" className="size-6" />
        </span>
        <p className="mt-3 font-semibold text-ink">{sent.channel === "sms" ? "Sent to the homeowner by SMS" : "Sent to the homeowner on WhatsApp"}</p>
        <p className="mt-1 text-sm text-zinc-500">
          {sent.channel === "sms"
            ? "WhatsApp could not be used for this number. The checklist updates by itself when the answer comes in."
            : "The assistant looks after the chat: it checks the photo and explains what to do if it is not good yet. The checklist updates by itself when the answer comes in."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {!phone && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">This visit has no homeowner phone number, so the message cannot be sent. You can still read the draft.</p>}
      {!request && !error && (
        <p className="flex items-center gap-2 py-6 text-sm text-zinc-500">
          <Spinner /> Writing the message
        </p>
      )}
      {request && (
        <>
          <label htmlFor="sms-text" className="block text-sm font-medium text-zinc-700">
            Message{phone ? ` to ${phone}` : ""}
          </label>
          <textarea
            id="sms-text"
            rows={5}
            maxLength={600}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            className="block w-full rounded-xl border border-zinc-300 px-3 py-2 text-base leading-snug outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25"
          />
          {target.partId ? (
            <p className="flex items-start gap-1.5 text-xs text-zinc-500">
              <Icon name="link" className="mt-0.5 size-3.5" />
              <span className="break-all">The message ends with a personal link to the guided camera: {uploadUrl}</span>
            </p>
          ) : (
            <p className="text-xs text-zinc-500">No link is sent for a question. The homeowner answers in the chat and the assistant reads the answer from their reply.</p>
          )}
        </>
      )}
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
      <button
        type="button"
        disabled={!request || !phone || sending || !message.trim()}
        onClick={() => void send()}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-4 py-3 text-base font-semibold text-paper hover:bg-ink-soft disabled:bg-zinc-200 disabled:text-zinc-500"
      >
        {sending ? <Spinner /> : <Icon name="send" />} Send on WhatsApp
      </button>
      <p className="text-center text-xs text-zinc-500">Nothing is sent until you tap Send. If WhatsApp cannot reach the number, it goes out by SMS.</p>
    </div>
  );
}
