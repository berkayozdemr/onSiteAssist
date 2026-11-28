import type { ItemStatus } from "@onsite/shared";
import { Icon, type IconName } from "./Icon";

/** One place for how each status looks: label, icon and colours. */
export const STATUS: Record<ItemStatus, { label: string; icon: IconName; badge: string; dot: string; stroke: string; text: string; soft: string }> = {
  filled: { label: "Filled", icon: "check", badge: "bg-emerald-50 text-emerald-800 ring-emerald-600/20", dot: "bg-emerald-500", stroke: "stroke-emerald-500", text: "text-emerald-700", soft: "bg-emerald-50 border-emerald-200 text-emerald-900" },
  needs_human: { label: "Needs a look", icon: "help", badge: "bg-amber-50 text-amber-800 ring-amber-600/25", dot: "bg-amber-500", stroke: "stroke-amber-400", text: "text-amber-700", soft: "bg-amber-50 border-amber-200 text-amber-900" },
  missing: { label: "Missing", icon: "alert", badge: "bg-rose-50 text-rose-800 ring-rose-600/20", dot: "bg-rose-500", stroke: "stroke-rose-500", text: "text-rose-700", soft: "bg-rose-50 border-rose-200 text-rose-900" },
  conflict: { label: "Conflict", icon: "compare", badge: "bg-violet-50 text-violet-800 ring-violet-600/20", dot: "bg-violet-500", stroke: "stroke-violet-500", text: "text-violet-700", soft: "bg-violet-50 border-violet-200 text-violet-900" },
  hidden: { label: "Hidden", icon: "eyeOff", badge: "bg-zinc-100 text-zinc-600 ring-zinc-500/20", dot: "bg-zinc-400", stroke: "stroke-zinc-300", text: "text-zinc-500", soft: "bg-zinc-50 border-zinc-200 text-zinc-700" },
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
