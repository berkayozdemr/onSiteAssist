import type { AdminSettings, Role, User } from "@onsite/shared";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { getAdminSettings, listUsers, removeUser, saveAdminSettings, saveUser } from "../api";
import { Spinner } from "../components/Icon";

const ROLES: { role: Role; label: string; note: string }[] = [
  { role: "installer", label: "Installer", note: "Visits" },
  { role: "consultant", label: "Consultant", note: "Visits" },
  { role: "admin", label: "Admin", note: "Visits, Ops, Evals and this page" },
];
const INPUT = "block w-full rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25";
const LABEL = "block text-sm font-semibold text-ink";
const PRIMARY = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-ink px-5 py-2 text-sm font-semibold text-paper hover:bg-ink-soft disabled:opacity-60";
const message = (cause: unknown, fallback: string) => (cause instanceof Error ? cause.message : fallback);

function Panel({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
      <h2 className="font-semibold text-ink">{title}</h2>
      <p className="mt-0.5 text-sm text-zinc-500">{note}</p>
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** For admins: who may sign in and with which role, and the settings that can change without a deploy. */
export function Admin() {
  return (
    <section className="space-y-4 pb-12">
      <div className="pt-2">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Admin</h1>
        <p className="text-sm text-zinc-500">Users and settings. Only admins see this page.</p>
      </div>
      <Users />
      <ContactSetting />
    </section>
  );
}

function Users() {
  const [users, setUsers] = useState<User[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("installer");

  useEffect(() => {
    listUsers()
      .then((reply) => setUsers(reply.users))
      .catch((cause: unknown) => setError(message(cause, "Could not load the users.")));
  }, []);

  /** Every call answers with the new list. `key` marks the row (or the form) that shows the spinner. */
  const run = async (key: string, work: () => Promise<{ users: User[] }>, after?: () => void) => {
    if (busy) return;
    setBusy(key);
    setError(null);
    try {
      setUsers((await work()).users);
      after?.();
    } catch (cause) {
      setError(message(cause, "That did not work. Try again."));
    } finally {
      setBusy(null);
    }
  };

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!phone.trim()) return;
    void run("add", () => saveUser({ phone: phone.trim(), name: name.trim() || null, role }), () => (setPhone(""), setName(""), setRole("installer")));
  };

  return (
    <Panel title="Users" note="People sign in with a code sent by SMS to their number. A change counts within half a minute, also for someone who is signed in.">
      {error && (
        <p role="alert" className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800">
          {error}
        </p>
      )}
      {!users && !error && (
        <div className="flex justify-center py-8 text-zinc-400">
          <Spinner className="size-6" />
        </div>
      )}
      {users && (
        <ul className="divide-y divide-zinc-100 border-y border-zinc-100">
          {users.length === 0 && <li className="py-3 text-sm text-zinc-500">No users yet. Add the first one below.</li>}
          {users.map((user) => {
            const locked = user.pinned || user.self;
            return (
              <li key={user.phone} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="truncate text-sm font-medium text-ink">
                    {user.name ?? "No name"}
                    {user.self && <span className="ml-2 rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600">You</span>}
                  </p>
                  <p className="text-sm tabular-nums text-zinc-500">{user.phone}</p>
                </div>
                {locked ? (
                  <p className="text-sm text-zinc-600">
                    {ROLES.find((option) => option.role === user.role)?.label}
                    {user.pinned && <span className="text-zinc-400"> · set on the server</span>}
                  </p>
                ) : (
                  <>
                    <select
                      aria-label={`Role of ${user.name ?? user.phone}`}
                      value={user.role}
                      disabled={busy !== null}
                      onChange={(event) => void run(user.phone, () => saveUser({ phone: user.phone, name: user.name, role: event.target.value as Role }))}
                      className="min-h-11 rounded-xl border border-zinc-300 bg-white px-2.5 text-sm text-ink"
                    >
                      {ROLES.map((option) => (
                        <option key={option.role} value={option.role}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void run(user.phone, () => removeUser(user.phone))}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-zinc-300 px-3.5 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                    >
                      {busy === user.phone && <Spinner />} Remove
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <form onSubmit={add} className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
        <div>
          <label htmlFor="new-user-phone" className={LABEL}>
            Mobile number
          </label>
          <input id="new-user-phone" type="tel" inputMode="tel" autoComplete="off" placeholder="+49 170 1234567" value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={40} className={`mt-1.5 ${INPUT}`} />
        </div>
        <div>
          <label htmlFor="new-user-name" className={LABEL}>
            Name
          </label>
          <input id="new-user-name" type="text" autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} className={`mt-1.5 ${INPUT}`} />
        </div>
        <div>
          <label htmlFor="new-user-role" className={LABEL}>
            Role
          </label>
          <select id="new-user-role" value={role} onChange={(event) => setRole(event.target.value as Role)} className={`mt-1.5 ${INPUT}`}>
            {ROLES.map((option) => (
              <option key={option.role} value={option.role}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" disabled={busy !== null || !phone.trim()} className={PRIMARY}>
          {busy === "add" && <Spinner />} Add user
        </button>
      </form>
      <p className="mt-2 text-xs text-zinc-500">{ROLES.map((option) => `${option.label}: ${option.note}`).join(". ")}.</p>
    </Panel>
  );
}

function ContactSetting() {
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const show = (next: AdminSettings) => (setSettings(next), setValue(next.homeownerContact));
  useEffect(() => {
    getAdminSettings()
      .then(show)
      .catch((cause: unknown) => setError(message(cause, "Could not load the settings.")));
  }, []);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      show(await saveAdminSettings({ homeownerContact: value.trim() }));
      setSaved(true);
    } catch (cause) {
      setError(message(cause, "Could not save. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="Homeowner contact" note="How a homeowner can reach you back: a phone number, an email address or both. It is added to the first WhatsApp message, the SMS and the homeowner's page.">
      <form onSubmit={save}>
        <label htmlFor="homeowner-contact" className={LABEL}>
          Contact line
        </label>
        <input
          id="homeowner-contact"
          type="text"
          autoComplete="off"
          placeholder="+49 30 1234567 or service@example.com"
          value={value}
          disabled={!settings}
          onChange={(event) => (setValue(event.target.value), setSaved(false))}
          maxLength={200}
          className={`mt-1.5 ${INPUT}`}
        />
        <p className="mt-1.5 text-xs text-zinc-500">
          Saved empty, the line is left out of the messages.
          {settings?.homeownerContactDefault && ` Before the first save, the server's own setting is used: ${settings.homeownerContactDefault}.`}
        </p>
        {error && (
          <p role="alert" className="mt-2 text-sm text-rose-700">
            {error}
          </p>
        )}
        <div className="mt-3 flex items-center gap-3">
          <button type="submit" disabled={busy || !settings || value.trim() === settings.homeownerContact} className={PRIMARY}>
            {busy && <Spinner />} Save
          </button>
          {saved && (
            <p role="status" className="text-sm text-emerald-700">
              Saved. New messages use it within half a minute.
            </p>
          )}
        </div>
      </form>
    </Panel>
  );
}
