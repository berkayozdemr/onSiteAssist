import { WEBHOOK_EVENTS, type Integration, type WebhookDelivery, type WebhookEvent } from "@onsite/shared";
import { useEffect, useState, type FormEvent } from "react";
import { createIntegration, listIntegrations, removeIntegration, rotateIntegrationKey, saveIntegration, testIntegrationWebhook } from "../api";
import { Spinner } from "./Icon";

const INPUT = "block w-full rounded-xl border border-zinc-300 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25";
const LABEL = "block text-sm font-semibold text-ink";
const PRIMARY = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-ink px-5 py-2 text-sm font-semibold text-paper hover:bg-ink-soft disabled:opacity-60";
const SECONDARY = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-zinc-300 px-4 py-2 text-sm font-medium text-ink hover:bg-zinc-50 disabled:opacity-60";
const DOCS = "/api/integration/v1/docs";

const EVENT_LABEL: Record<WebhookEvent, string> = {
  "visit.completed": "Visit completed",
  "visit.checklist_exported": "Filled checklist (sent with completed)",
  "visit.items_changed": "Answers changed",
  "visit.reopened": "Visit reopened",
};
const message = (cause: unknown, fallback: string) => (cause instanceof Error ? cause.message : fallback);
const when = (iso: string) => new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** A value to copy once. Selecting works everywhere; the button needs a secure page, which the deployed app is. */
function Secret({ label, value, note }: { label: string; value: string; note?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    void navigator.clipboard
      ?.writeText(value)
      .then(() => setCopied(true))
      .catch(() => undefined);
  return (
    <div>
      <p className={LABEL}>{label}</p>
      <div className="mt-1.5 flex items-stretch gap-2">
        <code className="min-w-0 flex-1 select-all overflow-x-auto whitespace-nowrap rounded-xl bg-zinc-100 px-3 py-2.5 font-mono text-sm text-ink">{value}</code>
        <button type="button" onClick={copy} className={SECONDARY}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      {note && <p className="mt-1 text-xs text-zinc-500">{note}</p>}
    </div>
  );
}

function DeliveryLine({ delivery }: { delivery: WebhookDelivery }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 text-sm">
      <span className={`size-2 shrink-0 self-center rounded-full ${delivery.ok ? "bg-emerald-500" : "bg-rose-500"}`} />
      <span className="font-mono text-xs text-ink">{delivery.event}</span>
      <span className="text-zinc-500">{when(delivery.at)}</span>
      <span className={delivery.ok ? "text-zinc-500" : "text-rose-700"}>{delivery.ok ? `Received (${delivery.status})` : (delivery.error ?? "Not delivered")}</span>
    </li>
  );
}

function IntegrationCard({ integration, newKey, onChange, onKey }: { integration: Integration; newKey: string | null; onChange: (integrations: Integration[]) => void; onKey: (integrationId: string, apiKey: string) => void }) {
  const [webhookUrl, setWebhookUrl] = useState(integration.webhookUrl ?? "");
  const [events, setEvents] = useState<WebhookEvent[]>(integration.events);
  const [autoPrep, setAutoPrep] = useState(integration.autoPrep);
  const [prepDays, setPrepDays] = useState(integration.prepDaysBefore ? String(integration.prepDaysBefore) : "");
  const [createUsers, setCreateUsers] = useState(integration.createUsers);
  const [busy, setBusy] = useState<"save" | "test" | "rotate" | "remove" | null>(null);
  const [confirm, setConfirm] = useState<"rotate" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [test, setTest] = useState<WebhookDelivery | null>(null);
  const id = integration.integrationId;
  const days = prepDays.trim() ? Number(prepDays) : null;
  const daysValid = days === null || (Number.isInteger(days) && days >= 1 && days <= 30);
  const dirty =
    webhookUrl.trim() !== (integration.webhookUrl ?? "") ||
    autoPrep !== integration.autoPrep ||
    createUsers !== integration.createUsers ||
    days !== (integration.prepDaysBefore ?? null) ||
    [...events].sort().join() !== [...integration.events].sort().join();

  const run = async (kind: NonNullable<typeof busy>, work: () => Promise<void>) => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    setSaved(false);
    try {
      await work();
    } catch (cause) {
      setError(message(cause, "That did not work. Try again."));
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run("save", async () => {
      onChange((await saveIntegration(id, { name: integration.name, webhookUrl: webhookUrl.trim() || null, events, autoPrep, prepDaysBefore: days, createUsers })).integrations);
      setSaved(true);
    });
  };
  const toggle = (event: WebhookEvent) => (setEvents((current) => (current.includes(event) ? current.filter((entry) => entry !== event) : [...current, event])), setSaved(false));

  return (
    <li className="py-4 first:pt-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-semibold text-ink">{integration.name}</h3>
        <p className="text-sm text-zinc-500">
          Key <span className="font-mono">{integration.keyPrefix}…</span> · since {when(integration.createdAt)}
        </p>
      </div>

      {newKey && (
        <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3">
          <Secret label="API key" value={newKey} note="Copy it now and give it to the CRM. It is shown only this once; if it gets lost, make a new key." />
        </div>
      )}

      <form onSubmit={save} className="mt-3 space-y-3">
        <div>
          <label htmlFor={`hook-${id}`} className={LABEL}>
            Webhook address
          </label>
          <input id={`hook-${id}`} type="url" inputMode="url" autoComplete="off" placeholder="https://crm.example/webhooks/site-visit" value={webhookUrl} onChange={(event) => (setWebhookUrl(event.target.value), setSaved(false))} maxLength={500} className={`mt-1.5 ${INPUT}`} />
          <p className="mt-1 text-xs text-zinc-500">Where the CRM hears back. Leave empty to send nothing.</p>
        </div>
        {webhookUrl.trim() && (
          <fieldset>
            <legend className={LABEL}>Tell the CRM about</legend>
            <div className="mt-1.5 grid gap-x-4 gap-y-1 sm:grid-cols-2">
              {WEBHOOK_EVENTS.map((event) => (
                <label key={event} className="flex min-h-9 items-center gap-2 text-sm text-ink">
                  <input type="checkbox" checked={events.includes(event)} onChange={() => toggle(event)} className="size-4 accent-ink" /> {EVENT_LABEL[event]}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {integration.webhookSecret && integration.webhookUrl && <Secret label="Webhook signing secret" value={integration.webhookSecret} note="The CRM checks every webhook's signature with this." />}

        <div className="space-y-1">
          <label className="flex min-h-9 items-start gap-2 text-sm text-ink">
            <input type="checkbox" checked={autoPrep} onChange={(event) => (setAutoPrep(event.target.checked), setSaved(false))} className="mt-0.5 size-4 accent-ink" />
            <span>
              Send the pre-visit questions to the homeowner by itself
              <span className="block text-xs text-zinc-500">For appointments with the customer's phone number. Between 8:00 and 20:00 only, and once per visit.</span>
            </span>
          </label>
          {autoPrep && (
            <div className="pl-6">
              <label htmlFor={`days-${id}`} className="text-sm text-ink">
                Days before the appointment
              </label>
              <input id={`days-${id}`} type="number" inputMode="numeric" min={1} max={30} placeholder="At once" value={prepDays} onChange={(event) => (setPrepDays(event.target.value), setSaved(false))} className={`mt-1 w-32 ${INPUT}`} />
              <p className="mt-1 text-xs text-zinc-500">{daysValid ? "Empty sends them as soon as the appointment comes in." : "A whole number from 1 to 30, or empty."}</p>
            </div>
          )}
          <label className="flex min-h-9 items-start gap-2 text-sm text-ink">
            <input type="checkbox" checked={createUsers} onChange={(event) => (setCreateUsers(event.target.checked), setSaved(false))} className="mt-0.5 size-4 accent-ink" />
            <span>
              Add installers the CRM names as users
              <span className="block text-xs text-zinc-500">Someone the app does not know yet can then sign in with their phone. Never as an admin.</span>
            </span>
          </label>
        </div>

        {error && (
          <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={busy !== null || !dirty || !daysValid} className={PRIMARY}>
            {busy === "save" && <Spinner />} Save
          </button>
          {integration.webhookUrl && !dirty && (
            <button type="button" disabled={busy !== null} onClick={() => void run("test", async () => setTest(await testIntegrationWebhook(id)))} className={SECONDARY}>
              {busy === "test" && <Spinner />} Send a test webhook
            </button>
          )}
          {confirm ? (
            <>
              <span className="text-sm text-zinc-600">{confirm === "rotate" ? "The current key stops working." : "The key stops working. Its visits stay."}</span>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  void run(confirm, async () => {
                    if (confirm === "remove") return onChange((await removeIntegration(id)).integrations);
                    const reply = await rotateIntegrationKey(id);
                    onChange(reply.integrations);
                    onKey(id, reply.apiKey);
                  })
                }
                className={`${SECONDARY} text-rose-700`}
              >
                {(busy === "rotate" || busy === "remove") && <Spinner />} {confirm === "rotate" ? "Make a new key" : "Remove"}
              </button>
              <button type="button" disabled={busy !== null} onClick={() => setConfirm(null)} className={SECONDARY}>
                Cancel
              </button>
            </>
          ) : (
            <>
              <button type="button" disabled={busy !== null} onClick={() => setConfirm("rotate")} className={SECONDARY}>
                New key
              </button>
              <button type="button" disabled={busy !== null} onClick={() => setConfirm("remove")} className={`${SECONDARY} text-rose-700`}>
                Remove
              </button>
            </>
          )}
          {saved && (
            <p role="status" className="text-sm text-emerald-700">
              Saved
            </p>
          )}
        </div>
      </form>

      {(test || integration.recentDeliveries.length > 0) && (
        <div className="mt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{test ? "Test result" : "Last webhooks"}</p>
          <ul className="mt-1 space-y-1">{test ? <DeliveryLine delivery={test} /> : integration.recentDeliveries.map((delivery) => <DeliveryLine key={delivery.deliveryId} delivery={delivery} />)}</ul>
        </div>
      )}
    </li>
  );
}

/** Admin page: the CRMs that may push visits in, with their API keys and webhooks. */
export function IntegrationsPanel() {
  const [integrations, setIntegrations] = useState<Integration[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  /** The key of an integration made or re-keyed on this screen. Gone after a reload, like on the server. */
  const [fresh, setFresh] = useState<{ integrationId: string; apiKey: string } | null>(null);

  useEffect(() => {
    listIntegrations()
      .then((reply) => setIntegrations(reply.integrations))
      .catch((cause: unknown) => setError(message(cause, "Could not load the integrations.")));
  }, []);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const reply = await createIntegration({ name: name.trim() });
      setIntegrations(reply.integrations);
      setFresh({ integrationId: reply.integrationId, apiKey: reply.apiKey });
      setName("");
    } catch (cause) {
      setError(message(cause, "The integration could not be added. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
      <h2 className="font-semibold text-ink">CRM integrations</h2>
      <p className="mt-0.5 text-sm text-zinc-500">
        A CRM pushes its appointments in with an API key, so the visit is ready with customer, address and time when the installer opens the app.{" "}
        <a href={DOCS} target="_blank" rel="noreferrer" className="font-medium text-ink underline underline-offset-2">
          Guide for developers
        </a>
      </p>
      <div className="mt-3">
        {error && (
          <p role="alert" className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800">
            {error}
          </p>
        )}
        {!integrations && !error && (
          <div className="flex justify-center py-8 text-zinc-400">
            <Spinner className="size-6" />
          </div>
        )}
        {integrations && integrations.length > 0 && (
          <ul className="divide-y divide-zinc-100 border-y border-zinc-100">
            {integrations.map((integration) => (
              <IntegrationCard
                key={integration.integrationId}
                integration={integration}
                newKey={fresh?.integrationId === integration.integrationId ? fresh.apiKey : null}
                onChange={setIntegrations}
                onKey={(integrationId, apiKey) => setFresh({ integrationId, apiKey })}
              />
            ))}
          </ul>
        )}
        <form onSubmit={add} className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <div>
            <label htmlFor="new-integration-name" className={LABEL}>
              Name of the CRM
            </label>
            <input id="new-integration-name" type="text" autoComplete="off" placeholder="Reonic" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} className={`mt-1.5 ${INPUT}`} />
          </div>
          <button type="submit" disabled={busy || !name.trim()} className={PRIMARY}>
            {busy && <Spinner />} Add integration
          </button>
        </form>
      </div>
    </section>
  );
}
