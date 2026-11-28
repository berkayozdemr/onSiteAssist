import type { Flag, FlagLevel } from "@onsite/shared";
import { Icon, type IconName } from "./Icon";

const LEVEL: Record<FlagLevel, { label: string; icon: IconName; card: string; chip: string; iconClass: string }> = {
  high: { label: "High risk", icon: "alert", card: "border-rose-200 bg-rose-50", chip: "bg-rose-600 text-white", iconClass: "text-rose-600" },
  medium: { label: "Medium risk", icon: "alert", card: "border-amber-200 bg-amber-50", chip: "bg-amber-500 text-white", iconClass: "text-amber-600" },
  info: { label: "Good to know", icon: "info", card: "border-sky-200 bg-sky-50", chip: "bg-sky-600 text-white", iconClass: "text-sky-600" },
};
const ORDER: FlagLevel[] = ["high", "medium", "info"];

const RULE_TITLE: Record<Flag["ruleId"], string> = {
  possible_asbestos: "Possible asbestos",
  old_meter_cabinet: "Old meter cabinet",
  weak_main_fuse: "Main fuse",
  no_hot_water_tank: "No hot water tank",
  heat_pump_near_neighbours: "Heat pump near neighbours",
  existing_pv_or_solar_thermal: "Existing PV or solar thermal",
  existing_wallbox: "Existing wallbox",
  tight_access: "Tight access",
  possible_listed_building: "Possible listed building",
};

/** The risk flags for the planner, most serious first. Each one opens its evidence. */
export function FlagList({ flags, onOpenEvidence }: { flags: Flag[]; onOpenEvidence: (flag: Flag, title: string) => void }) {
  if (flags.length === 0) return null;
  const sorted = [...flags].sort((a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level));
  return (
    <section aria-labelledby="flags-title">
      <h2 id="flags-title" className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold uppercase tracking-wide text-slate-500">
        <Icon name="shield" /> Risks for the planner
        <span className="rounded-full bg-slate-200 px-1.5 text-xs text-slate-700">{flags.length}</span>
      </h2>
      <ul className="grid gap-2 md:grid-cols-2">
        {sorted.map((flag) => {
          const style = LEVEL[flag.level];
          const title = RULE_TITLE[flag.ruleId];
          return (
            <li key={flag.ruleId} className={`rounded-xl border p-3 ${style.card}`}>
              <div className="flex items-start gap-2.5">
                <Icon name={style.icon} className={`mt-0.5 size-5 ${style.iconClass}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-slate-900">{title}</h3>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${style.chip}`}>{style.label}</span>
                  </div>
                  <p className="mt-1 text-sm leading-snug text-slate-800">{flag.text}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-medium">
                    {flag.evidence.length > 0 && (
                      <button type="button" onClick={() => onOpenEvidence(flag, title)} className="inline-flex items-center gap-1 text-slate-900 underline decoration-slate-400 underline-offset-2">
                        Show evidence ({flag.evidence.length})
                      </button>
                    )}
                    {flag.sourceUrl && (
                      <a href={flag.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-slate-700 underline decoration-slate-400 underline-offset-2">
                        <Icon name="link" className="size-3.5" /> Guidance
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
