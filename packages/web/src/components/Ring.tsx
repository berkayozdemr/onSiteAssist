import type { ReactNode } from "react";
import type { ItemStatus } from "@onsite/shared";
import { STATUS } from "./StatusBadge";

/** One arc of a ring: a share of the whole (0 to 1) and the Tailwind stroke class that colours it. */
type Arc = { key: string; share: number; stroke: string };

/**
 * The drawing both rings share. The circle's path length is set to 100, so an arc's dash is its share in
 * percent. Arcs start at twelve o'clock and run clockwise, with a small gap between two neighbours.
 */
function RingSvg({ arcs, thickness, track }: { arcs: Arc[]; thickness: number; track: string }) {
  const shown = arcs.filter((arc) => arc.share > 0);
  const gap = shown.length > 1 ? 2 : 0;
  let offset = 0;
  return (
    <svg viewBox="0 0 36 36" className="size-full -rotate-90" aria-hidden>
      <circle cx="18" cy="18" r={18 - thickness / 2} fill="none" strokeWidth={thickness} className={track} />
      {shown.map((arc) => {
        const length = arc.share * 100;
        const start = offset;
        offset += length;
        return (
          <circle
            key={arc.key}
            cx="18"
            cy="18"
            r={18 - thickness / 2}
            fill="none"
            strokeWidth={thickness}
            pathLength={100}
            strokeDasharray={`${Math.max(length - gap, 1.5)} 100`}
            strokeDashoffset={-start}
            strokeLinecap={shown.length > 1 ? "butt" : "round"}
            className={`transition-[stroke-dasharray,stroke-dashoffset] duration-500 ease-out ${arc.stroke}`}
          />
        );
      })}
    </svg>
  );
}

const RING_STATUSES = ["filled", "needs_human", "conflict", "missing"] as const;

/** A ring split by status: how much of a visit, block or segment is filled, and what is in the way. */
export function StatusRing({ counts, className = "size-10", thickness = 5, children }: { counts: Partial<Record<ItemStatus, number>>; className?: string; thickness?: number; children?: ReactNode }) {
  const total = RING_STATUSES.reduce((sum, status) => sum + (counts[status] ?? 0), 0);
  const arcs = total > 0 ? RING_STATUSES.map((status) => ({ key: status, share: (counts[status] ?? 0) / total, stroke: STATUS[status].stroke })) : [];
  const label = RING_STATUSES.filter((status) => (counts[status] ?? 0) > 0)
    .map((status) => `${counts[status]} ${STATUS[status].label}`)
    .join(", ");
  return (
    <span className={`relative inline-flex shrink-0 ${className}`} role="img" aria-label={label}>
      <RingSvg arcs={arcs} thickness={thickness} track="stroke-zinc-200" />
      {children !== undefined && <span className="absolute inset-0 flex items-center justify-center">{children}</span>}
    </span>
  );
}

/** A ring that fills up: one value from 0 to 1. `tone` is the stroke class of the filled part. */
export function ProgressRing({
  value,
  tone = "stroke-brand-500",
  track = "stroke-zinc-200",
  className = "size-10",
  thickness = 5,
  label,
  children,
}: {
  value: number;
  tone?: string;
  track?: string;
  className?: string;
  thickness?: number;
  label?: string;
  children?: ReactNode;
}) {
  const share = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  return (
    <span className={`relative inline-flex shrink-0 ${className}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} aria-label={label}>
      <RingSvg arcs={[{ key: "value", share, stroke: tone }]} thickness={thickness} track={track} />
      {children !== undefined && <span className="absolute inset-0 flex items-center justify-center">{children}</span>}
    </span>
  );
}
