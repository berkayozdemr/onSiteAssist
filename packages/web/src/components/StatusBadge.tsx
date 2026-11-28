import type { ItemStatus } from "@onsite/shared";
import { Icon, type IconName } from "./Icon";

/** One place for how each status looks: label, icon and colours. */
export const STATUS: Record<ItemStatus, { label: string; icon: IconName; badge: string; dot: string; bar: string; text: string; soft: string }> = {
  filled: { label: "Filled", icon: "check", badge: "bg-emerald-50 text-emerald-800 ring-emerald-600/20", dot: "bg-emerald-500", bar: "bg-emerald-500", text: "text-emerald-700", soft: "bg-emerald-50 border-emerald-200 text-emerald-900" },
  needs_human: { label: "Needs a look", icon: "help", badge: "bg-amber-50 text-amber-800 ring-amber-600/25", dot: "bg-amber-500", bar: "bg-amber-400", text: "text-amber-700", soft: "bg-amber-50 border-amber-200 text-amber-900" },
  missing: { label: "Missing", icon: "alert", badge: "bg-rose-50 text-rose-800 ring-rose-600/20", dot: "bg-rose-500", bar: "bg-rose-500", text: "text-rose-700", soft: "bg-rose-50 border-rose-200 text-rose-900" },
  conflict: { label: "Conflict", icon: "compare", badge: "bg-violet-50 text-violet-800 ring-violet-600/20", dot: "bg-violet-500", bar: "bg-violet-500", text: "text-violet-700", soft: "bg-violet-50 border-violet-200 text-violet-900" },
  hidden: { label: "Hidden", icon: "eyeOff", badge: "bg-slate-100 text-slate-600 ring-slate-500/20", dot: "bg-slate-400", bar: "bg-slate-300", text: "text-slate-500", soft: "bg-slate-50 border-slate-200 text-slate-700" },
};

export const STATUS_ORDER: ItemStatus[] = ["conflict", "missing", "needs_human", "filled", "hidden"];

export function StatusBadge({ status, label }: { status: ItemStatus; label?: string }) {
  const style = STATUS[status];
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${style.badge}`}>
      <Icon name={style.icon} className="size-3" />
      {label ?? style.label}
    </span>
  );
}

/** A thin stacked bar: how much of a visit, block or segment has each status. */
export function StatusBar({ counts, className = "h-1.5" }: { counts: Partial<Record<ItemStatus, number>>; className?: string }) {
  const shown = (["filled", "needs_human", "conflict", "missing"] as const).filter((status) => (counts[status] ?? 0) > 0);
  const total = shown.reduce((sum, status) => sum + (counts[status] ?? 0), 0);
  return (
    <div className={`flex w-full gap-0.5 overflow-hidden rounded-full bg-slate-200 ${className}`} role="img" aria-label={shown.map((status) => `${counts[status]} ${STATUS[status].label}`).join(", ")}>
      {total > 0 && shown.map((status) => <span key={status} className={STATUS[status].bar} style={{ width: `${((counts[status] ?? 0) / total) * 100}%` }} />)}
    </div>
  );
}
