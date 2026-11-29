import type { OutreachRequest, VisitDetail } from "@onsite/shared";
import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { startPrevisit } from "../api";
import { Icon, Spinner } from "./Icon";

const STATE: Record<OutreachRequest["status"], { label: string; tone: string }> = {
  draft: { label: "Comes next", tone: "text-zinc-500" },
  sent: { label: "Asked, waiting", tone: "text-amber-700" },
  delivered: { label: "Asked, waiting", tone: "text-amber-700" },
  answered: { label: "Answered", tone: "text-emerald-700" },
  expired: { label: "Skipped", tone: "text-zinc-500" },
  failed: { label: "Not sent", tone: "text-rose-700" },
};

/**
 * Pre-visit prep: before the visit, the WhatsApp assistant asks the homeowner for what they can give alone
 * (meter cabinet, meter, heating nameplate, a few facts), one question after the other, and the answers fill
 * the checklist. Before anything was asked this card offers to start it; afterwards it shows how far it is.
 * Nothing is sent until the consultant taps the button.
 */
export function PrevisitCard({ visit, onChanged }: { visit: VisitDetail; onChanged: () => void }) {
  const [visitDate, setVisitDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Coming from "Create visit" with the prep switched on: the server is picking and sending the questions right
  // now. Until they show up the card says so and looks again every few seconds, for a minute at most.
  const comingFromCreate = Boolean((useLocation().state as { prepStarting?: boolean } | null)?.prepStarting);
  const [looks, setLooks] = useState(0);
  const waiting = comingFromCreate && looks < 20 && !visit.outreach.some((request) => request.prep && request.status !== "draft");
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => {
      setLooks((count) => count + 1);
      onChanged();
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [waiting, looks]);

  const questions = visit.outreach.filter((request) => request.prep).sort((a, b) => (a.prep?.position ?? 0) - (b.prep?.position ?? 0));
  const neverSent = questions.every((request) => request.status === "draft" || request.status === "failed");

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      await startPrevisit(visit.visitId, { visitDate: visitDate || undefined });
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The questions could not be sent.");
    } finally {
      setBusy(false);
    }
  };

  // The offer is for before the visit: once photos or a transcript are in, the visit has happened.
  if (!visit.homeownerPhone || visit.isSample) return null;
  if (questions.length === 0 && (visit.output || visit.photoCount > 0 || visit.segmentCount > 0)) return null;

  if (waiting) {
    return (
      <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
        <h2 className="flex items-center gap-2 font-semibold text-ink">
          <Spinner /> Sending the questions to the homeowner
        </h2>
        <p className="mt-1 text-sm text-zinc-600">The assistant is picking the questions and sending the first one. You can already start working on the visit.</p>
      </section>
    );
  }

  if (neverSent) {
    return (
      <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
        <h2 className="flex items-center gap-2 font-semibold text-ink">
          <Icon name="send" /> Prepare the visit with the homeowner
        </h2>
        <p className="mt-1 text-sm text-zinc-600">
          The assistant asks the homeowner on WhatsApp for what they can give alone: photos of the meter cabinet, the meter and the heating, and a few facts about the house. One question at a time, and every answer fills the
          checklist, so the visit starts half done.
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-sm font-medium text-ink">
            Day of the visit <span className="font-normal text-zinc-500">(optional)</span>
            <input
              type="date"
              value={visitDate}
              min={new Date().toISOString().slice(0, 10)}
              onChange={(event) => setVisitDate(event.target.value)}
              className="mt-1 block rounded-xl border border-zinc-300 px-3 py-2 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25"
            />
          </label>
          <button type="button" disabled={busy} onClick={() => void start()} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper hover:bg-ink-soft disabled:opacity-60">
            {busy ? <Spinner /> : <Icon name="send" />} {questions.length > 0 ? "Send again" : "Ask the homeowner now"}
          </button>
        </div>
        {error && <p className="mt-3 rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">{error}</p>}
      </section>
    );
  }

  const answered = questions.filter((request) => request.status === "answered").length;
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
      <h2 className="flex items-center justify-between gap-3 font-semibold text-ink">
        <span className="flex items-center gap-2">
          <Icon name="send" /> Asked before the visit
        </span>
        <span className="text-sm font-medium text-zinc-600">
          {answered} of {questions.length} answered
        </span>
      </h2>
      <ol className="mt-2 divide-y divide-zinc-100">
        {questions.map((request) => (
          <li key={request.requestId} className="flex items-start justify-between gap-3 py-2 text-sm">
            <span className="min-w-0 text-zinc-700">
              {request.partId && <Icon name="camera" className="mr-1.5 inline size-3.5 text-zinc-400" />}
              {request.message}
            </span>
            <span className={`shrink-0 font-medium ${STATE[request.status].tone}`}>{STATE[request.status].label}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
