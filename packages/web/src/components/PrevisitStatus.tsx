import type { VisitDetail } from "@onsite/shared";
import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { startPrevisit } from "../api";
import { Icon, Spinner } from "./Icon";

/**
 * Handed over by the create form when "Ask the homeowner to prepare the visit" was ticked. `starting` is false
 * when the server did not take the request.
 */
export type PrevisitHandover = { prep?: { starting: boolean; visitDate?: string } };

const shortDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * One line about the pre-visit prep, and only when there is something to say: the questions are going out,
 * how many the homeowner has answered, or that the first message did not go out (with a way to send it again).
 * A visit without a prep shows nothing. The prep itself is switched on in the create form or by the CRM.
 *
 * Coming from "Create visit" the server is still picking and sending the questions. Until one has left, the
 * line says so and looks again every few seconds, for a minute at most.
 */
export function PrevisitStatus({ visit, onChanged }: { visit: VisitDetail; onChanged: () => void }) {
  const handover = (useLocation().state as PrevisitHandover | null)?.prep;
  const [looks, setLooks] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** True once "Send again" was used: from then on the stored state counts, not the handover. */
  const [retried, setRetried] = useState(false);

  const questions = visit.outreach.filter((request) => request.prep).sort((a, b) => (a.prep?.position ?? 0) - (b.prep?.position ?? 0));
  const visitDate = questions[0]?.prep?.visitDate ?? handover?.visitDate;
  const left = questions.some((request) => request.status !== "draft" && request.status !== "failed");
  const firstFailed = questions.some((request) => request.status === "failed");

  const expected = Boolean(handover) && !retried;
  const waiting = expected && handover!.starting && !left && !firstFailed && looks < 20;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => {
      setLooks((count) => count + 1);
      onChanged();
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [waiting, looks]); // eslint-disable-line react-hooks/exhaustive-deps

  const sendAgain = async () => {
    setBusy(true);
    setError(null);
    try {
      await startPrevisit(visit.visitId, { visitDate });
      setRetried(true);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The questions could not be sent.");
    } finally {
      setBusy(false);
    }
  };

  const line = "flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-sm";
  const when = visitDate ? ` · visit on ${shortDate(visitDate)}` : "";

  if (waiting || busy) {
    return (
      <p className={`${line} text-zinc-600`}>
        <Spinner /> Sending the homeowner the first question{when}
      </p>
    );
  }
  // Nothing has left: the first message failed, or the prep that was asked for never showed up.
  if (!left && (error || questions.length > 0 || expected)) {
    return (
      <p className={`${line} text-rose-800`}>
        <Icon name="alert" /> {error ?? "The questions for the homeowner did not go out."}
        <button type="button" onClick={() => void sendAgain()} className="font-semibold underline underline-offset-2">
          Send again
        </button>
      </p>
    );
  }
  if (questions.length === 0) return null;

  const answered = questions.filter((request) => request.status === "answered").length;
  return (
    <p className={`${line} text-zinc-600`}>
      <Icon name="send" /> Homeowner prep: {answered} of {questions.length} answered{when}
    </p>
  );
}
