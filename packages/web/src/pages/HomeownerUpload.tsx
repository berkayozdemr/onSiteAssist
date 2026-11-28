import { HomeownerAnswerReplySchema, HomeownerRequestViewSchema, type HomeownerRequestView } from "@onsite/shared";
import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { api, ApiError } from "../api";

/**
 * The page a homeowner opens from the SMS link. No login: the one-time token in the address is the key, and
 * it only allows answering the one question it was made for.
 * Owner: partners thread.
 *
 * It shows the question, then either a photo button (which opens the phone camera) or a text field. The photo
 * is a plain upload for now. Once the guided camera component exists it replaces the photo button here.
 */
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
      await api(`/api/h/${encodeURIComponent(token)}/${path}`, HomeownerAnswerReplySchema, { method: "POST", ...init });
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

  if (state.step === "loading") return <p className="text-slate-500">Loading…</p>;
  if (state.step === "gone") return <Card title="This link is no longer active">{state.message}</Card>;
  if (state.step === "done") return <Card title="Thank you!">Your answer has reached your consultant. You can close this page now.</Card>;

  const { view } = state;
  const sending = state.step === "sending";

  return (
    <section className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <p className="text-sm text-slate-500">A question from your energy consultant</p>
        <h1 className="mt-1 text-lg font-semibold">{view.question}</h1>
        {view.kind === "photo" && view.slotTitle && (
          <p className="mt-3 text-sm text-slate-700">
            <span className="font-medium">Photo needed:</span> {view.slotTitle}
            {view.slotDescription ? `. ${view.slotDescription}` : ""}
          </p>
        )}
      </div>

      {view.kind === "photo" ? (
        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(event) => setPhoto(event.target.files?.[0] ?? null)}
          />
          {previewUrl && <img src={previewUrl} alt="Your photo" className="max-h-96 w-full rounded-md object-contain" />}
          <button
            type="button"
            disabled={sending}
            onClick={() => fileInput.current?.click()}
            className={`w-full rounded-md px-4 py-3 font-medium ${photo ? "border border-slate-300 text-slate-700" : "bg-slate-900 text-white"} disabled:opacity-50`}
          >
            {photo ? "Take another photo" : "Take a photo"}
          </button>
          {photo && (
            <button type="button" disabled={sending} onClick={() => sendPhoto(view)} className="w-full rounded-md bg-green-700 px-4 py-3 font-medium text-white disabled:opacity-50">
              {sending ? "Sending…" : "Send this photo"}
            </button>
          )}
          <p className="text-xs text-slate-500">Tip: good light, no flash glare, and the whole object in the picture.</p>
        </div>
      ) : (
        <form
          className="space-y-3 rounded-lg border border-slate-200 bg-white p-4"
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
                  className={`rounded-full border px-3 py-1 text-sm ${text === option ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 text-slate-700"}`}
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
            className="w-full rounded-md border border-slate-300 p-2"
          />
          <button type="submit" disabled={sending || !text.trim()} className="w-full rounded-md bg-green-700 px-4 py-3 font-medium text-white disabled:opacity-50">
            {sending ? "Sending…" : "Send answer"}
          </button>
          <p className="text-xs text-slate-500">You can also simply reply to the SMS.</p>
        </form>
      )}

      {error && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
          {error}
        </p>
      )}
    </section>
  );
}

function Card({ title, children }: { title: string; children: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-6 text-center">
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className="mt-2 text-slate-600">{children}</p>
    </div>
  );
}
