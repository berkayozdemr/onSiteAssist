import { CameraHintSchema, HomeownerAnswerReplySchema, HomeownerRequestViewSchema, type HomeownerRequestView } from "@onsite/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { api, ApiError } from "../api";
import { GuidedCamera, type GuidedCameraProps } from "../camera/GuidedCamera";
import type { HintPolicy } from "../camera/hintClient";
import { pickOverlayShape } from "../camera/shape";

/**
 * The page a homeowner opens from the link in the WhatsApp message or SMS. No login: the one-time token in
 * the address is the key, and it only allows answering the one question it was made for.
 * Owner: partners thread.
 *
 * A photo request opens the guided camera straight away: the outline of the thing to photograph, live hints,
 * and the photo is taken by itself once everything fits. The server checks the photo once more; one that
 * does not show what is needed comes back with advice and the camera opens again. Closing the camera shows
 * the question with a plain photo button as the way out for phones where the camera cannot be started.
 * A written request shows a text field.
 */

/** The homeowner's camera asks for fewer hints than the consultant's: one every two seconds, sixty per opening. */
const HOMEOWNER_HINT_POLICY: HintPolicy = { minIntervalMs: 2000, minChange: 5, maxRequestsPerSession: 60 };

type State =
  | { step: "loading" }
  | { step: "gone"; message: string }
  | { step: "ask"; view: HomeownerRequestView }
  | { step: "sending"; view: HomeownerRequestView }
  | { step: "done" };

const GONE = "This link has already been used or has expired. If your consultant still needs something, they will send you a new one.";

export function HomeownerUpload() {
  const { token = "" } = useParams();
  const [state, setState] = useState<State>({ step: "loading" });
  const [error, setError] = useState<string | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [cameraOpen, setCameraOpen] = useState(true);
  const path = `/api/h/${encodeURIComponent(token)}`;

  const cameraHint = useCallback<GuidedCameraProps["requestHint"]>(
    (frame, options) => {
      const form = new FormData();
      form.set("frame", frame, "frame.jpg");
      return api(`${path}/hint`, CameraHintSchema, { method: "POST", body: form, signal: options.signal });
    },
    [path],
  );
  const cameraSave = useCallback<GuidedCameraProps["save"]>(
    async (blob) => {
      const form = new FormData();
      form.set("photo", blob, `camera-${Date.now()}.jpg`);
      let reply;
      try {
        reply = await api(`${path}/photo`, HomeownerAnswerReplySchema, { method: "POST", body: form });
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 410) setState({ step: "gone", message: GONE });
        throw cause;
      }
      if (!reply.ok) return { status: "rejected", guidance: reply.guidance ?? "This photo does not quite show what is needed yet. Please try once more." };
      return { status: "saved", message: "Thank you! The photo has arrived.", closeAfterMs: 1200, done: () => setState({ step: "done" }) };
    },
    [path],
  );
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    api(`/api/h/${encodeURIComponent(token)}`, HomeownerRequestViewSchema)
      .then((view) => !cancelled && setState({ step: "ask", view }))
      .catch((cause: unknown) => {
        if (cancelled) return;
        const expired = cause instanceof ApiError && (cause.status === 410 || cause.status === 404);
        setState({ step: "gone", message: expired ? GONE : "The page could not be loaded. Please check your connection and open the link again." });
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  // The preview address belongs to the chosen file and is released when the file changes.
  useEffect(() => {
    if (!photo) return setPreviewUrl(null);
    const url = URL.createObjectURL(photo);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  async function send(view: HomeownerRequestView, init: RequestInit, path: "photo" | "answer") {
    setError(null);
    setState({ step: "sending", view });
    try {
      const reply = await api(`/api/h/${encodeURIComponent(token)}/${path}`, HomeownerAnswerReplySchema, { method: "POST", ...init });
      if (!reply.ok) {
        setPhoto(null);
        setError(reply.guidance ?? "This photo does not quite show what is needed yet. Please try once more.");
        return setState({ step: "ask", view });
      }
      setState({ step: "done" });
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 410) return setState({ step: "gone", message: GONE });
      setError(cause instanceof ApiError ? cause.message : "Sending did not work. Please check your connection and try again.");
      setState({ step: "ask", view });
    }
  }

  function sendPhoto(view: HomeownerRequestView) {
    if (!photo) return;
    const form = new FormData();
    form.set("photo", photo);
    void send(view, { body: form }, "photo");
  }

  function sendText(view: HomeownerRequestView, answer: string) {
    void send(view, { headers: { "content-type": "application/json" }, body: JSON.stringify({ text: answer }) }, "answer");
  }

  if (state.step === "loading") return <p className="text-zinc-500">Loading…</p>;
  if (state.step === "gone") return <Card title="This link is no longer active">{state.message}</Card>;
  if (state.step === "done") return <Card title="Thank you!">Your answer has reached your consultant. You can close this page now.</Card>;

  const { view } = state;
  const sending = state.step === "sending";

  if (view.kind === "photo" && cameraOpen) {
    const title = view.slotTitle ?? view.itemTitle;
    return (
      <GuidedCamera
        title={title}
        problem={view.problem ?? undefined}
        shape={pickOverlayShape(title, view.slotDescription ?? "")}
        autoCapture
        strictness={view.photoStrictness}
        hintPolicy={HOMEOWNER_HINT_POLICY}
        requestHint={cameraHint}
        save={cameraSave}
        onClose={() => setCameraOpen(false)}
      />
    );
  }

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-zinc-200 bg-white p-4">
        <p className="text-sm text-zinc-500">A question from {view.company || "your energy consultant"}</p>
        <h1 className="mt-1 text-xl font-semibold leading-snug text-ink">{view.question}</h1>
        {view.kind === "photo" && view.slotTitle && (
          <p className="mt-3 text-sm text-zinc-700">
            <span className="font-medium">Photo needed:</span> {view.slotTitle}
            {view.slotDescription ? `. ${view.slotDescription}` : ""}
          </p>
        )}
      </div>

      {view.kind === "photo" ? (
        <div className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4">
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(event) => setPhoto(event.target.files?.[0] ?? null)}
          />
          {previewUrl && <img src={previewUrl} alt="Your photo" className="max-h-96 w-full rounded-xl object-contain" />}
          {!photo && (
            <button type="button" disabled={sending} onClick={() => setCameraOpen(true)} className="min-h-12 w-full rounded-full bg-ink px-4 py-3 font-semibold text-paper disabled:opacity-50">
              Open the guided camera
            </button>
          )}
          <button
            type="button"
            disabled={sending}
            onClick={() => fileInput.current?.click()}
            className="min-h-12 w-full rounded-full border border-zinc-300 px-4 py-3 font-semibold text-zinc-700 disabled:opacity-50"
          >
            {photo ? "Take another photo" : "Use the phone's own camera instead"}
          </button>
          {photo && (
            <button type="button" disabled={sending} onClick={() => sendPhoto(view)} className="min-h-12 w-full rounded-full bg-ink px-4 py-3 font-semibold text-paper disabled:opacity-50">
              {sending ? "Sending…" : "Send this photo"}
            </button>
          )}
          <p className="text-xs text-zinc-500">The guided camera shows an outline and takes the photo by itself when everything fits. Tip: good light and the whole object in the picture.</p>
        </div>
      ) : (
        <form
          className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim()) sendText(view, text.trim());
          }}
        >
          {view.options.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {view.options.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setText(option)}
                  className={`rounded-full border px-3.5 py-1.5 text-sm font-medium ${text === option ? "border-ink bg-ink text-paper" : "border-zinc-300 text-zinc-700"}`}
                >
                  {option}
                </button>
              ))}
            </div>
          )}
          <label className="block text-sm font-medium" htmlFor="answer">
            Your answer
          </label>
          <textarea
            id="answer"
            rows={3}
            value={text}
            maxLength={2000}
            onChange={(event) => setText(event.target.value)}
            className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25"
          />
          <button type="submit" disabled={sending || !text.trim()} className="min-h-12 w-full rounded-full bg-ink px-4 py-3 font-semibold text-paper disabled:opacity-50">
            {sending ? "Sending…" : "Send answer"}
          </button>
          <p className="text-xs text-zinc-500">You can also simply reply to the message you got.</p>
        </form>
      )}

      {error && (
        <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </p>
      )}
      {view.contact && <ContactNote contact={view.contact} />}
    </section>
  );
}

function Card({ title, children }: { title: string; children: string }) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-6 text-center">
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className="mt-2 text-zinc-600">{children}</p>
    </div>
  );
}

/** How to reach the company. A lone phone number or email address becomes a link the phone can open. */
function ContactNote({ contact }: { contact: string }) {
  const href = /^[^\s@]+@[^\s@]+$/.test(contact) ? `mailto:${contact}` : /^\+?[\d\s()/-]{6,}$/.test(contact) ? `tel:${contact.replace(/[^\d+]/g, "")}` : null;
  return (
    <p className="px-1 text-center text-sm text-zinc-600">
      Would you rather talk to us directly? You can reach us at{" "}
      {href ? (
        <a href={href} className="font-medium text-ink underline">
          {contact}
        </a>
      ) : (
        <span className="font-medium text-ink">{contact}</span>
      )}
      .
    </p>
  );
}
