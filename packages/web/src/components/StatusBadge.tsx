import type { ItemStatus } from "@onsite/shared";

const STYLES: Record<ItemStatus, { label: string; className: string }> = {
  filled: { label: "Filled", className: "bg-green-100 text-green-800" },
  needs_human: { label: "Needs a look", className: "bg-amber-100 text-amber-800" },
  missing: { label: "Missing", className: "bg-red-100 text-red-800" },
  conflict: { label: "Conflict", className: "bg-purple-100 text-purple-800" },
  hidden: { label: "Hidden", className: "bg-slate-100 text-slate-500" },
};

export function StatusBadge({ status }: { status: ItemStatus }) {
  const style = STYLES[status];
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${style.className}`}>{style.label}</span>;
}
