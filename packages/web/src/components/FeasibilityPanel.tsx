import type { Evidence, Feasibility, FeasibilityOverall, FeasibilityPoint, FeasibilityStatus, FeasibilityTopic, FeasibilityTopicId } from "@onsite/shared";
import { useState } from "react";
import { percent } from "../lib/format";
import { Icon, type IconName } from "./Icon";

const OVERALL: Record<FeasibilityOverall, { icon: IconName; card: string; iconClass: string }> = {
  ready: { icon: "check", card: "border-emerald-200 bg-emerald-50", iconClass: "bg-emerald-600" },
  conditions: { icon: "check", card: "border-amber-200 bg-amber-50", iconClass: "bg-amber-500" },
  incomplete: { icon: "help", card: "border-zinc-200 bg-zinc-100", iconClass: "bg-zinc-500" },
  blocked: { icon: "alert", card: "border-rose-200 bg-rose-50", iconClass: "bg-rose-600" },
};

const STATUS: Record<FeasibilityStatus, { label: string; chip: string; dot: string }> = {
  ok: { label: "OK", chip: "bg-emerald-50 text-emerald-800 ring-emerald-600/20", dot: "bg-emerald-500" },
  caution: { label: "To quote", chip: "bg-amber-50 text-amber-800 ring-amber-600/25", dot: "bg-amber-500" },
  blocker: { label: "Blocker", chip: "bg-rose-50 text-rose-800 ring-rose-600/20", dot: "bg-rose-500" },
  unknown: { label: "Open", chip: "bg-zinc-100 text-zinc-700 ring-zinc-500/20", dot: "bg-zinc-400" },
  not_planned: { label: "Not planned", chip: "bg-zinc-100 text-zinc-500 ring-zinc-500/20", dot: "bg-zinc-300" },
};

const TOPIC: Record<FeasibilityTopicId, { title: string; question: string }> = {
  meter_cabinet: { title: "Meter cabinet", question: "Is an upgrade needed?" },
  heat_pump: { title: "Heat pump", question: "Is the placement OK?" },
  pv: { title: "PV size", question: "What fits the roof?" },
};

function Confidence({ topic }: { topic: FeasibilityTopic }) {
  const level = topic.confidence >= 0.75 ? "High" : topic.confidence >= 0.5 ? "Medium" : "Low";
  const tone = topic.confidence >= 0.75 ? "bg-emerald-500" : topic.confidence >= 0.5 ? "bg-amber-400" : "bg-rose-500";
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-zinc-600" title="How much of what this verdict needs is known, and how strong the sources are">
      <span className="h-1.5 w-12 overflow-hidden rounded-full bg-zinc-200">
        <span className={`block h-full rounded-full ${tone}`} style={{ width: percent(topic.confidence) }} />
      </span>
      <span className="font-medium text-zinc-800">
        {level} confidence, <span className="tabular-nums">{percent(topic.confidence)}</span>
      </span>
      <span className="text-zinc-500">· {topic.basis}</span>
    </p>
  );
}

function Point({ point, onOpenEvidence }: { point: FeasibilityPoint; onOpenEvidence: (evidence: Evidence[]) => void }) {
  return (
    <li className="flex items-start gap-2 text-sm leading-snug text-zinc-800">
      <span className={`mt-1.5 size-2 shrink-0 rounded-full ${STATUS[point.status].dot}`} aria-label={STATUS[point.status].label} />
      <span className="min-w-0">
        {point.text}{" "}
        {point.evidence.length > 0 && (
          <button type="button" onClick={() => onOpenEvidence(point.evidence)} className="whitespace-nowrap font-medium text-ink underline decoration-zinc-400 underline-offset-2">
            Evidence ({point.evidence.length})
          </button>
        )}
      </span>
    </li>
  );
}

function TopicCard({ topic, onOpenEvidence, onGoToItem }: { topic: FeasibilityTopic; onOpenEvidence: (title: string, evidence: Evidence[]) => void; onGoToItem: (itemId: string) => void }) {
  const [showFine, setShowFine] = useState(false);
  const meta = TOPIC[topic.topic];
  const style = STATUS[topic.status];
  const planned = topic.status !== "not_planned";
  const open = topic.points.filter((point) => point.status !== "ok");
  const fine = topic.points.filter((point) => point.status === "ok");
  // With nothing to worry about, the reasons that make it fine are the content, so they show at once.
  const fineShown = showFine || open.length === 0;
  const openEvidence = (evidence: Evidence[]) => onOpenEvidence(`${meta.title}: ${topic.headline}`, evidence);

  return (
    <li className="flex flex-col gap-2.5 rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-sm">
      <div>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{meta.title}</h3>
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${style.chip}`}>{style.label}</span>
        </div>
        <p className="sr-only">{meta.question}</p>
        <p className={`mt-1 text-lg font-semibold leading-tight ${planned ? "text-ink" : "text-zinc-500"}`}>{topic.headline}</p>
      </div>
      {planned && <Confidence topic={topic} />}

      {(fineShown ? topic.points : open).length > 0 && (
        <ul className="space-y-1.5">
          {(fineShown ? topic.points : open).map((point, index) => (
            <Point key={index} point={point} onOpenEvidence={openEvidence} />
          ))}
        </ul>
      )}
      {open.length > 0 && fine.length > 0 && (
        <button type="button" onClick={() => setShowFine((current) => !current)} className="inline-flex items-center gap-1 self-start text-sm font-medium text-zinc-600 hover:text-ink" aria-expanded={showFine}>
          <Icon name="chevronDown" className={`size-4 transition ${showFine ? "rotate-180" : ""}`} />
          {showFine ? "Hide what is fine" : `${fine.length} more that ${fine.length === 1 ? "is" : "are"} fine`}
        </button>
      )}

      {topic.missing.length > 0 && (
        <div className="mt-auto rounded-xl bg-sand p-2.5 ring-1 ring-inset ring-zinc-200">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Capture before you leave</p>
          <ul className="mt-1.5 space-y-1.5">
            {topic.missing.map((gap) => (
              <li key={gap.text}>
                {gap.itemId ? (
                  <button type="button" onClick={() => onGoToItem(gap.itemId!)} className="flex w-full items-start gap-2 text-left text-sm leading-snug text-zinc-800 hover:text-ink">
                    <Icon name="plus" className="mt-0.5 size-4 shrink-0 text-brand-600" />
                    <span className="min-w-0 flex-1">{gap.text}</span>
                    <Icon name="chevronRight" className="mt-0.5 size-4 shrink-0 text-zinc-400" />
                  </button>
                ) : (
                  <p className="flex items-start gap-2 text-sm leading-snug text-zinc-800">
                    <Icon name="plus" className="mt-0.5 size-4 shrink-0 text-brand-600" />
                    {gap.text}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

/**
 * The on-site verdict: can the consultant quote before leaving? One line for the whole visit, then one card
 * per topic with its confidence, the points behind it (each opens its evidence) and what is still to capture.
 */
export function FeasibilityPanel({
  feasibility,
  onOpenEvidence,
  onGoToItem,
}: {
  feasibility: Feasibility;
  onOpenEvidence: (title: string, evidence: Evidence[]) => void;
  onGoToItem: (itemId: string) => void;
}) {
  const overall = OVERALL[feasibility.overall];
  return (
    <section aria-labelledby="feasibility-title">
      <h2 id="feasibility-title" className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold uppercase tracking-wide text-zinc-500">
        <Icon name="sparkle" /> Can you quote today?
      </h2>
      <div className={`rounded-2xl border p-3.5 ${overall.card}`}>
        <div className="flex items-center gap-3">
          <span className={`flex size-9 shrink-0 items-center justify-center rounded-full text-white ${overall.iconClass}`}>
            <Icon name={overall.icon} className="size-5" />
          </span>
          <p className="text-base font-semibold leading-snug text-ink">{feasibility.headline}</p>
        </div>
        {feasibility.blockers.length > 0 && (
          <ul className="mt-2.5 space-y-1.5 border-t border-rose-200 pt-2.5">
            {feasibility.blockers.map((blocker, index) => (
              <Point key={index} point={blocker} onOpenEvidence={(evidence) => onOpenEvidence(`Blocker: ${TOPIC[blocker.topic].title}`, evidence)} />
            ))}
          </ul>
        )}
      </div>
      <ul className="mt-2 grid gap-2 lg:grid-cols-3">
        {feasibility.topics.map((topic) => (
          <TopicCard key={topic.topic} topic={topic} onOpenEvidence={onOpenEvidence} onGoToItem={onGoToItem} />
        ))}
      </ul>
      <p className="mt-1.5 px-1 text-xs text-zinc-500">A first verdict from fixed rules over what was captured. The planner confirms it.</p>
    </section>
  );
}
