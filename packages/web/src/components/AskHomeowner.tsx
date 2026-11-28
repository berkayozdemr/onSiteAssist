import type { OutreachRequest } from "@onsite/shared";
import { useEffect, useState } from "react";
import { outreach } from "../api";
import { Icon, Spinner } from "./Icon";

export type AskTarget = { itemId: string; partId: string | null; title: string };

/**
 * Asks the homeowner about one open item by SMS. The text is drafted by the server and can be edited.
 * Nothing is sent until the consultant taps Send.
 */
export function AskHomeowner({ visitId, target, phone, onSent }: { visitId: string; target: AskTarget; phone: string | null; onSent: () => void }) {
  const [request, setRequest] = useState<OutreachRequest | null>(null);
  const [uploadUrl, setUploadUrl] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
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
  }, [visitId, target.itemId, target.partId]);

  const send = async () => {
    if (!request) return;
    setSending(true);
    setError(null);
    try {
      await outreach(visitId, { requestId: request.requestId, send: true, message: message.trim() || undefined });
      setSent(true);
      onSent();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The SMS could not be sent.");
    }
    setSending(false);
  };

  if (sent) {
    return (
      <div className="py-6 text-center">
        <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
          <Icon name="check" className="size-6" />
        </span>
        <p className="mt-3 font-semibold text-slate-900">Sent to the homeowner</p>
        <p className="mt-1 text-sm text-slate-500">The checklist updates by itself when the answer comes in.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {!phone && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">This visit has no homeowner phone number, so the message cannot be sent. You can still read the draft.</p>}
      {!request && !error && (
        <p className="flex items-center gap-2 py-6 text-sm text-slate-500">
          <Spinner /> Writing the message
        </p>
      )}
      {request && (
        <>
          <label htmlFor="sms-text" className="block text-sm font-medium text-slate-700">
            Message{phone ? ` to ${phone}` : ""}
          </label>
          <textarea
            id="sms-text"
            rows={5}
            maxLength={600}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            className="block w-full rounded-xl border border-slate-300 px-3 py-2 text-base leading-snug outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/30"
          />
          <p className="flex items-start gap-1.5 text-xs text-slate-500">
            <Icon name="link" className="mt-0.5 size-3.5" />
            <span className="break-all">The SMS ends with a personal link for the answer: {uploadUrl}</span>
          </p>
        </>
      )}
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
      <button
        type="button"
        disabled={!request || !phone || sending || !message.trim()}
        onClick={() => void send()}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-3 text-base font-semibold text-white hover:bg-teal-700 disabled:bg-slate-200 disabled:text-slate-500"
      >
        {sending ? <Spinner /> : <Icon name="send" />} Send SMS
      </button>
      <p className="text-center text-xs text-slate-500">Nothing is sent until you tap Send.</p>
    </div>
  );
}
