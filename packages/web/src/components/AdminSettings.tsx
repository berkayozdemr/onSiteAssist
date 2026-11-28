/**
 * The settings part of the Admin page. The form is drawn from SETTING_GROUPS in @onsite/shared, so a new
 * setting shows up here once it is added there. Nothing is saved until "Save" is pressed; the bar at the
 * bottom shows how many values differ. The server checks every value again and answers with what is wrong,
 * by field.
 */
import { SETTING_GROUPS, type AdminSettings, type AppSettings, type MustHaveOption, type MustHaveOverrides, type SettingField, type SettingKey } from "@onsite/shared";
import { useEffect, useMemo, useState } from "react";
import { ApiError, getAdminSettings, saveAdminSettings } from "../api";
import { refreshAppSettings } from "../lib/appSettings";
import { Spinner } from "./Icon";

const INPUT = "block w-full min-w-0 rounded-xl border bg-white px-3 py-2.5 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25";
const LABEL = "block text-sm font-semibold text-ink";
const PRIMARY = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-ink px-5 py-2 text-sm font-semibold text-paper hover:bg-ink-soft disabled:opacity-60";
const QUIET = "inline-flex min-h-11 items-center justify-center rounded-full border border-zinc-300 bg-white px-4 text-sm font-medium text-ink hover:bg-zinc-50 disabled:opacity-60";

/** What is typed into the form: text for every plain field, the map for the must-haves. */
type Draft = { [K in SettingKey]?: K extends "mustHaves" ? MustHaveOverrides : string };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const asText = (value: unknown) => (value === null || value === undefined ? "" : String(value));

/** The typed text as the value the server expects, or a problem to show under the field. */
function parse(field: SettingField, text: string, canBeEmpty: boolean): { value: unknown } | { problem: string } {
  if (field.kind !== "number") return { value: text.trim() };
  if (text.trim() === "") return canBeEmpty ? { value: null } : { problem: "Enter a number" };
  const number = Number(text.replace(",", "."));
  return Number.isFinite(number) ? { value: number } : { problem: "Enter a number" };
}

export function Settings() {
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [reset, setReset] = useState<SettingKey[]>([]);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAdminSettings()
      .then(setSettings)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not load the settings."));
  }, []);

  /** The value a field shows: what was typed, else the default when it is being reset, else what is in use. */
  const shown = <K extends SettingKey>(key: K): AppSettings[K] | string | MustHaveOverrides => {
    if (key in draft) return draft[key] as string | MustHaveOverrides;
    return reset.includes(key) ? settings!.defaults[key] : settings!.values[key];
  };

  /** What "Save" would send. */
  const pending = useMemo(() => {
    const values: Partial<Record<SettingKey, unknown>> = {};
    const found: Record<string, string> = {};
    if (!settings) return { values, found, count: 0 };
    for (const field of SETTING_GROUPS.flatMap((group) => group.fields)) {
      if (!(field.key in draft)) continue;
      const typed = draft[field.key]!;
      const parsed = typeof typed === "string" ? parse(field, typed, settings.defaults[field.key] === null || settings.values[field.key] === null) : { value: typed };
      if ("problem" in parsed) found[field.key] = parsed.problem;
      else if (!same(parsed.value, reset.includes(field.key) ? settings.defaults[field.key] : settings.values[field.key])) values[field.key] = parsed.value;
    }
    const resets = reset.filter((key) => !(key in values) && !(key in found));
    return { values, found, resets, count: Object.keys(values).length + resets.length + Object.keys(found).length };
  }, [settings, draft, reset]);

  const edit = (key: SettingKey, value: string | MustHaveOverrides) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setProblems(({ [key]: _gone, ...rest }) => rest);
    setSaved(false);
    setError(null);
  };
  const toDefault = (key: SettingKey) => {
    setDraft(({ [key]: _gone, ...rest }) => rest);
    setReset((current) => (current.includes(key) ? current : [...current, key]));
    setProblems(({ [key]: _gone, ...rest }) => rest);
    setSaved(false);
  };
  const discard = () => (setDraft({}), setReset([]), setProblems({}), setError(null));

  const save = async () => {
    if (busy || !settings) return;
    if (Object.keys(pending.found).length > 0) return setProblems(pending.found);
    setBusy(true);
    setError(null);
    try {
      setSettings(await saveAdminSettings({ values: pending.values as Partial<AppSettings>, reset: pending.resets ?? [] }));
      setDraft({});
      setReset([]);
      setProblems({});
      setSaved(true);
      void refreshAppSettings(true);
    } catch (cause) {
      if (cause instanceof ApiError && Object.keys(cause.fields).length > 0) setProblems(cause.fields);
      setError(cause instanceof Error ? cause.message : "Could not save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!settings) {
    return (
      <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
        <h2 className="font-semibold text-ink">Settings</h2>
        {error ? (
          <p role="alert" className="mt-2 text-sm text-rose-700">
            {error}
          </p>
        ) : (
          <div className="flex justify-center py-8 text-zinc-400">
            <Spinner className="size-6" />
          </div>
        )}
      </section>
    );
  }

  return (
    <>
      {SETTING_GROUPS.map((group) => (
        <section key={group.id} aria-labelledby={`settings-${group.id}`} className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
          <h2 id={`settings-${group.id}`} className="font-semibold text-ink">
            {group.title}
          </h2>
          <div className="mt-3 grid gap-x-4 gap-y-3 sm:grid-cols-2">
            {group.fields.map((field) => {
              const custom = (settings.changed.includes(field.key) && !reset.includes(field.key)) || field.key in draft;
              const common = { field, problem: problems[field.key], onDefault: custom ? () => toDefault(field.key) : undefined, defaultText: asText(settings.defaults[field.key]) };
              return field.kind === "must_haves" ? (
                <MustHaves key={field.key} {...common} options={settings.mustHaveOptions} value={shown("mustHaves") as MustHaveOverrides} onChange={(value) => edit("mustHaves", value)} />
              ) : (
                <Field key={field.key} {...common} value={asText(shown(field.key))} onChange={(value) => edit(field.key, value)} />
              );
            })}
          </div>
        </section>
      ))}

      {settings.history.length > 0 && (
        <details className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
          <summary className="cursor-pointer font-semibold text-ink">Changes</summary>
          <ul className="mt-3 divide-y divide-zinc-100 text-sm">
            {settings.history.map((change, index) => (
              <li key={`${change.key}-${change.at}-${index}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2">
                <span className="min-w-0 text-ink">
                  <span className="font-medium">{change.label}</span> <span className="break-words text-zinc-600">{change.value}</span>
                </span>
                <span className="text-xs text-zinc-500">
                  {change.by} · {new Date(change.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {(pending.count > 0 || saved || error) && (
        <div className={`${pending.count > 0 ? "sticky bottom-3 z-20 shadow-lg" : ""} flex flex-wrap items-center gap-3 rounded-2xl border border-zinc-200 bg-white/95 p-3 backdrop-blur`}>
          {error ? (
            <p role="alert" className="min-w-0 flex-1 text-sm text-rose-700">
              {error}
            </p>
          ) : (
            <p role="status" className={`min-w-0 flex-1 text-sm ${pending.count === 0 ? "text-emerald-700" : "text-zinc-600"}`}>
              {pending.count === 0 ? "Saved" : `${pending.count} ${pending.count === 1 ? "change" : "changes"}`}
            </p>
          )}
          {pending.count > 0 && (
            <>
              <button type="button" onClick={discard} disabled={busy} className={QUIET}>
                Discard
              </button>
              <button type="button" onClick={() => void save()} disabled={busy} className={PRIMARY}>
                {busy && <Spinner />} Save
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
}

type FieldProps = { field: SettingField; problem?: string; onDefault?: () => void; defaultText: string };

/** The label row: the name, and a way back to the default once the value is the admin's own. */
function FieldHead({ field, onDefault, defaultText, htmlFor }: FieldProps & { htmlFor?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <label htmlFor={htmlFor} className={LABEL}>
        {field.label}
      </label>
      {onDefault && (
        <button type="button" onClick={onDefault} title={defaultText ? `Default: ${defaultText}` : "Default: empty"} className="shrink-0 text-xs font-medium text-brand-700 underline-offset-2 hover:underline">
          Reset
        </button>
      )}
    </div>
  );
}

function Problem({ id, text }: { id: string; text?: string }) {
  return text ? (
    <p id={id} role="alert" className="mt-1 text-sm text-rose-700">
      {text}
    </p>
  ) : null;
}

function Field(props: FieldProps & { value: string; onChange: (value: string) => void }) {
  const { field, value, onChange, problem } = props;
  const id = `setting-${field.key}`;
  const border = problem ? "border-rose-400" : "border-zinc-300";
  const described = problem ? `${id}-problem` : undefined;
  return (
    <div className={field.wide ? "sm:col-span-2" : ""}>
      <FieldHead {...props} htmlFor={id} />
      {field.kind === "select" ? (
        <select id={id} value={value} onChange={(event) => onChange(event.target.value)} aria-invalid={Boolean(problem)} aria-describedby={described} className={`mt-1.5 ${INPUT} ${border}`}>
          {field.options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <div className="relative mt-1.5">
          <input
            id={id}
            type="text"
            inputMode={field.kind === "number" ? "decimal" : undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder={field.placeholder}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            aria-invalid={Boolean(problem)}
            aria-describedby={described}
            className={`${INPUT} ${border} ${field.unit ? "pr-24" : ""} ${field.kind === "number" ? "tabular-nums" : ""}`}
          />
          {field.unit && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-zinc-500">{field.unit}</span>}
        </div>
      )}
      <Problem id={`${id}-problem`} text={problem} />
    </div>
  );
}

/** The checklist's items and photo slots, each with a tick for "must be in before leaving". */
function MustHaves(props: FieldProps & { options: MustHaveOption[]; value: MustHaveOverrides; onChange: (value: MustHaveOverrides) => void }) {
  const { options, value, onChange, problem } = props;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const isOn = (option: MustHaveOption) => value[option.key] ?? option.required;
  const count = options.filter(isOn).length;

  const toggle = (option: MustHaveOption) => {
    const next = { ...value };
    // Back to what the checklist says needs no entry.
    if (!isOn(option) === option.required) delete next[option.key];
    else next[option.key] = !isOn(option);
    onChange(next);
  };

  const groups = useMemo(() => {
    const words = search.trim().toLowerCase();
    const byPlace = new Map<string, MustHaveOption[]>();
    for (const option of options) {
      if (words && !`${option.title} ${option.where}`.toLowerCase().includes(words)) continue;
      byPlace.set(option.where, [...(byPlace.get(option.where) ?? []), option]);
    }
    return [...byPlace];
  }, [options, search]);

  return (
    <div className="sm:col-span-2">
      <FieldHead {...props} />
      <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)} className="mt-1.5 flex min-h-11 w-full items-center justify-between rounded-xl border border-zinc-300 bg-white px-3 text-base text-ink hover:bg-zinc-50">
        <span>
          {count} of {options.length}
        </span>
        <span className="text-zinc-500">{open ? "Close" : "Choose"}</span>
      </button>
      <Problem id="setting-mustHaves-problem" text={problem} />
      {open && (
        <div className="mt-2 rounded-xl border border-zinc-200">
          <input type="search" aria-label="Search the checklist" placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} className="block w-full rounded-t-xl border-b border-zinc-200 px-3 py-2.5 text-base outline-none" />
          <div className="max-h-96 overflow-y-auto px-3 pb-2">
            {groups.length === 0 && <p className="py-3 text-sm text-zinc-500">Nothing found</p>}
            {groups.map(([where, items]) => (
              <fieldset key={where} className="mt-3">
                <legend className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{where}</legend>
                {items.map((option) => (
                  <label key={option.key} className="flex min-h-11 cursor-pointer items-center gap-3 py-1 text-sm text-ink">
                    <input type="checkbox" checked={isOn(option)} onChange={() => toggle(option)} className="size-5 shrink-0 accent-brand-600" />
                    <span className="min-w-0 flex-1">{option.title}</span>
                    <span className="shrink-0 text-xs text-zinc-500">{option.kind === "photo" ? "Photo" : "Answer"}</span>
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
