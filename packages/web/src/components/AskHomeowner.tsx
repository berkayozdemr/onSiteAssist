import type { OutreachRequest } from "@onsite/shared";
import { useEffect, useState } from "react";
import { outreach } from "../api";
import { useViewer } from "./AccessGate";
import { Icon, Spinner } from "./Icon";
import { QrCode } from "./QrCode";

export type AskTarget = { itemId: string; partId: string | null; title: string };

/**
 * Asks the homeowner about one open item. The message goes out by WhatsApp, where an assistant then looks
 * after the conversation (checks the photo, explains what is wrong, leads back when the reply is about
 * something else), and by SMS when WhatsApp cannot be used. The text is drafted by the server and can be
 * edited. Nothing is sent until the consultant taps Send.
 *
 * The number can be changed for this one message, for example to try it on your own phone. The homeowner's
 * page can also be handed over without a message: "Show the link" opens it and shows it as a QR code.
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
  const [to, setTo] = useState(phone ?? "");
  const [opening, setOpening] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const { demo } = useViewer();
  const number = to.trim();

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
      // The number is sent along only when it is not the visit's own, so a normal send stays what it was.
      const other = number && number !== (phone ?? "").trim() ? number : undefined;
      const reply = await outreach(visitId, { requestId: request.requestId, send: true, message: message.trim() || undefined, phone: other });
      setSent(reply.request);
      setLinkOpen(true);
      onSent();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The message could not be sent.");
    }
    setSending(false);
  };

  /** Opens the homeowner's page without sending anything, so it can be scanned or copied. */
  const showLink = async () => {
    if (!request) return;
    setOpening(true);
    setError(null);
    try {
      const reply = await outreach(visitId, { requestId: request.requestId, open: true, message: message.trim() || undefined });
      setRequest(reply.request);
      setUploadUrl(reply.uploadUrl);
      setLinkOpen(true);
      onSent();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The link could not be opened.");
    }
    setOpening(false);
  };

  const linkPanel = linkOpen && uploadUrl && <LinkPanel url={uploadUrl} photo={Boolean(target.partId)} />;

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
        {demo && <p className="mt-2 text-sm text-amber-900">No message on your phone? Scan the code below. It opens the same page the message links to.</p>}
        {linkPanel && <div className="mt-4 text-left">{linkPanel}</div>}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {!request && !error && (
        <p className="flex items-center gap-2 py-6 text-sm text-zinc-500">
          <Spinner /> Writing the message
        </p>
      )}
      {request && (
        <>
          <label htmlFor="sms-text" className="block text-sm font-medium text-zinc-700">
            Message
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
      {request && (
        <div>
          <label htmlFor="sms-to" className="block text-sm font-medium text-zinc-700">
            Send to
          </label>
          <input
            id="sms-to"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="+49 170 1234567"
            maxLength={40}
            value={to}
            onChange={(event) => setTo(event.target.value)}
            className="mt-1 block w-full rounded-xl border border-zinc-300 px-3 py-2 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25"
          />
          <p className="mt-1 text-xs text-zinc-500">{phone ? "The homeowner's number. Type your own to try the message on your phone." : "This visit has no homeowner number yet. Type the number the message should go to, with the country code."}</p>
        </div>
      )}
      {demo && request && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          This demo runs on trial accounts. WhatsApp only reaches phones that joined our Vonage sandbox, and SMS only reaches numbers registered with our account. If nothing arrives, choose <strong className="font-semibold">Show the link</strong> and scan the code.
        </p>
      )}
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
      {linkPanel}
      <button
        type="button"
        disabled={!request || !number || sending || !message.trim()}
        onClick={() => void send()}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-4 py-3 text-base font-semibold text-paper hover:bg-ink-soft disabled:bg-zinc-200 disabled:text-zinc-500"
      >
        {sending ? <Spinner /> : <Icon name="send" />} Send on WhatsApp
      </button>
      {request && !linkOpen && (
        <button
          type="button"
          disabled={opening}
          onClick={() => void showLink()}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-zinc-300 px-4 py-3 text-base font-semibold text-ink hover:bg-zinc-50 disabled:text-zinc-400"
        >
          {opening ? <Spinner /> : <Icon name="link" />} Show the link
        </button>
      )}
      <p className="text-center text-xs text-zinc-500">Nothing is sent until you tap Send. If WhatsApp cannot reach the number, it goes out by SMS. "Show the link" sends nothing: it opens the homeowner's page so it can be scanned or copied.</p>
    </div>
  );
}

/** The homeowner's page as a QR code and a link to copy, for handing it over without a message. */
function LinkPanel({ url, photo }: { url: string; photo: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard
      ?.writeText(url)
      .then(() => setCopied(true))
      .catch(() => setCopied(false));
  };
  return (
    <div className="rounded-xl border border-zinc-200 p-3">
      <p className="text-sm font-semibold text-ink">{photo ? "The homeowner's guided camera" : "The homeowner's page"}</p>
      <p className="mt-0.5 text-xs text-zinc-500">Scan the code with a phone, or copy the link. It is the page the message links to.</p>
      <div className="mt-3 flex justify-center">
        <QrCode value={url} label="QR code of the homeowner's link" />
      </div>
      <p className="mt-3 break-all rounded-lg bg-zinc-50 px-2 py-1.5 font-mono text-xs text-zinc-700">{url}</p>
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={copy} className="min-h-11 flex-1 rounded-full border border-zinc-300 px-3 text-sm font-semibold text-ink hover:bg-zinc-50">
          {copied ? "Copied" : "Copy the link"}
        </button>
        <a href={url} target="_blank" rel="noreferrer" className="flex min-h-11 flex-1 items-center justify-center rounded-full border border-zinc-300 px-3 text-sm font-semibold text-ink hover:bg-zinc-50">
          Open it here
        </a>
      </div>
    </div>
  );
}
