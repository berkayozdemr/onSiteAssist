import { formatAddress, type VisitAddress, type VisitSummary } from "@onsite/shared";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { createDemoVisit, createVisit, startPrevisit } from "../api";
import { useViewer } from "../components/AccessGate";
import type { PrevisitHandover } from "../components/PrevisitStatus";
import { useOnline } from "../offline/useOutbox";
import { loadVisits, prefetchVisits } from "../offline/visitCache";
import { AddressPicker } from "../components/AddressPicker";
import { Icon, Spinner } from "../components/Icon";
import { StatusRing } from "../components/Ring";
import { STATUS } from "../components/StatusBadge";
import { ATTENTION } from "../lib/checklist";
import { formatDate } from "../lib/format";

function VisitCard({ visit }: { visit: VisitSummary }) {
  const counts = visit.counts;
  const attention = counts ? ATTENTION.reduce((sum, status) => sum + counts[status], 0) : 0;
  const running = visit.run?.status === "running";
  return (
    <Link to={`/visits/${visit.visitId}`} className="block min-w-0 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm transition hover:border-zinc-300 hover:shadow">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold text-ink">{visit.name}</h2>
          {visit.address && (
            <p className="mt-0.5 flex items-center gap-1 truncate text-sm text-zinc-600">
              <Icon name="pin" className="size-3.5 shrink-0" /> <span className="truncate">{formatAddress(visit.address)}</span>
            </p>
          )}
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-zinc-500">
            {/* A visit from the CRM has an appointment, which says more than the time the record was made. */}
            <span>{visit.appointmentAt ? `Appointment ${formatDate(visit.appointmentAt)}` : formatDate(visit.createdAt)}</span>
            {visit.assignee && <span className={visit.assignedToMe ? "font-medium text-ink" : undefined}>{visit.assignedToMe ? "Assigned to you" : (visit.assignee.name ?? visit.assignee.phone)}</span>}
            <span className="inline-flex items-center gap-1">
              <Icon name="image" className="size-3.5" /> {visit.photoCount}
            </span>
            <span className="inline-flex items-center gap-1">
              <Icon name="quote" className="size-3.5" /> {visit.segmentCount ? "Transcript" : "No transcript"}
            </span>
          </p>
        </div>
        {visit.closure && (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${visit.closure.openGaps.length ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-700"}`}
            title={visit.closure.overrideReason ?? undefined}
          >
            <Icon name="check" className="size-3" /> {visit.closure.openGaps.length ? `Done, ${visit.closure.openGaps.length} open` : "Done"}
          </span>
        )}
        {visit.isSample && <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Sample</span>}
        {visit.isDemo && <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-brand-600">Demo</span>}
        <Icon name="chevronRight" className="mt-1 size-5 text-zinc-300" />
      </div>

      {running ? (
        <p className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-ink">
          <Spinner /> Filling the checklist
        </p>
      ) : counts ? (
        <div className="mt-3">
          <div className="flex items-center gap-3">
            <StatusRing counts={counts} className="size-11">
              <span className="text-[11px] font-semibold tabular-nums text-ink">{Math.round((counts.filled / Math.max(1, counts.filled + attention)) * 100)}%</span>
            </StatusRing>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="font-medium text-ink">
              {counts.filled} of {counts.filled + attention} filled
            </span>
            {(["conflict", "missing", "needs_human"] as const)
              .filter((status) => counts[status] > 0)
              .map((status) => (
                <span key={status} className="inline-flex items-center gap-1.5 text-zinc-600">
                  <span className={`size-2 rounded-full ${STATUS[status].dot}`} /> {counts[status]} {STATUS[status].label.toLowerCase()}
                </span>
              ))}
          </div>
          </div>
          {visit.flagCounts.high + visit.flagCounts.medium > 0 && (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800 ring-1 ring-inset ring-rose-600/20">
              <Icon name="alert" className="size-3.5" />
              {visit.flagCounts.high > 0 && `${visit.flagCounts.high} high risk`}
              {visit.flagCounts.high > 0 && visit.flagCounts.medium > 0 && " · "}
              {visit.flagCounts.medium > 0 && `${visit.flagCounts.medium} medium`}
            </p>
          )}
        </div>
      ) : (
        <p className="mt-3 text-sm text-zinc-500">{visit.photoCount || visit.segmentCount ? "Ready to fill. Open to start." : "Waiting for photos and transcript."}</p>
      )}
    </Link>
  );
}

/** All visits, newest first, and the way to start a new one. */
export function VisitList() {
  const navigate = useNavigate();
  const [visits, setVisits] = useState<VisitSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<"new" | "sample" | "demo" | null>(null);
  const { demo } = useViewer();
  const [name, setName] = useState("");
  const [address, setAddress] = useState<VisitAddress | null>(null);
  const [addressText, setAddressText] = useState("");
  const [phone, setPhone] = useState("");
  const [prepare, setPrepare] = useState(false);
  const [visitDate, setVisitDate] = useState("");

  const online = useOnline();
  const load = () =>
    loadVisits()
      .then(({ data, saved }) => {
        setVisits(data);
        setError(null);
        // Fresh from the server: keep the newest visits on the phone too, so they open in a house without signal.
        if (!saved) void prefetchVisits(data);
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not load the visits."));

  // On opening, and again when the connection comes back.
  useEffect(() => {
    void load();
  }, [online]);

  // Keep the list fresh while a run is going somewhere.
  const anyRunning = visits?.some((visit) => visit.run?.status === "running") ?? false;
  useEffect(() => {
    if (!anyRunning) return;
    const timer = window.setInterval(() => void load(), 3000);
    return () => window.clearInterval(timer);
  }, [anyRunning]);

  const create = async (body: Parameters<typeof createVisit>[0], kind: "new" | "sample", previsit?: { visitDate?: string }) => {
    setBusy(kind);
    try {
      const visit = await createVisit(body);
      // The questions are picked and sent by the server after it has answered, so creating does not wait for
      // them. The visit page says so in one line (PrevisitStatus), and offers to send them again if that did not work.
      const prepStarting = previsit ? await startPrevisit(visit.visitId, { ...previsit, background: true }).then(() => true, () => false) : false;
      navigate(`/visits/${visit.visitId}`, { state: (previsit ? { prep: { starting: prepStarting, visitDate: previsit.visitDate } } : {}) satisfies PrevisitHandover });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The visit could not be created.");
      setBusy(null);
    }
  };

  /** Demo mode: the server makes the visit from its bundled test data and starts the run. */
  const tryDemo = async () => {
    setBusy("demo");
    try {
      const visit = await createDemoVisit();
      navigate(`/visits/${visit.visitId}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The demo visit could not be started.");
      setBusy(null);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // An address that was typed and not picked has no position. It is kept as the name, so it is not lost.
    const typedOnly = address ? "" : addressText.trim().slice(0, 120);
    void create({ name: [name.trim(), typedOnly].filter(Boolean).join(", ").slice(0, 120) || undefined, address: address ?? undefined, homeownerPhone: phone.trim() || undefined }, "new", phone.trim() && prepare ? { visitDate: visitDate || undefined } : undefined);
  };

  const hasSample = visits?.some((visit) => visit.isSample) ?? false;

  return (
    <section className="space-y-4 pb-12">
      <div className="flex items-end justify-between gap-3 pt-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Site visits</h1>
          <p className="text-sm text-zinc-500">Photos and the conversation in, a filled checklist with evidence out.</p>
        </div>
        {!creating && (
          <button type="button" disabled={!online} title={online ? undefined : "A new visit needs a connection. Start it before you go inside."} onClick={() => setCreating(true)} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper shadow-sm hover:bg-ink-soft disabled:opacity-50">
            <Icon name="plus" /> New visit
          </button>
        )}
      </div>

      {demo && !creating && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-500/30 bg-brand-50 p-4">
          <div className="min-w-0">
            <h2 className="font-semibold text-ink">New here? Try a demo visit</h2>
            <p className="text-sm text-zinc-600">One tap loads 9 photos and a transcript and fills the checklist. Takes about two minutes.</p>
          </div>
          <button type="button" disabled={busy !== null || !online} onClick={() => void tryDemo()} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-ink px-5 py-2 text-sm font-semibold text-paper shadow-sm hover:bg-ink-soft disabled:opacity-60">
            {busy === "demo" ? <Spinner /> : <Icon name="play" className="size-4" />} Try a demo visit
          </button>
        </div>
      )}

      {creating && (
        <form onSubmit={submit} className="rounded-2xl border border-zinc-300 bg-white p-4 shadow-sm">
          <label htmlFor="visit-name" className="text-sm font-semibold text-ink">
            Name of the visit
          </label>
          <input
            id="visit-name"
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={120}
            placeholder="Customer, for example Familie Schmidt"
            className="mt-1.5 block w-full rounded-xl border border-zinc-300 px-3 py-2.5 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25"
          />
          <AddressPicker value={address} onChange={setAddress} onTextChange={setAddressText} />
          <label htmlFor="visit-phone" className="mt-3 block text-sm font-semibold text-ink">
            Homeowner's mobile number <span className="font-normal text-zinc-500">(optional, for questions by WhatsApp or SMS)</span>
          </label>
          <input
            id="visit-phone"
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            maxLength={40}
            placeholder="+49 151 23456789"
            className="mt-1.5 block w-full rounded-xl border border-zinc-300 px-3 py-2.5 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25"
          />
          {phone.trim() && (
            <div className="mt-3 rounded-xl bg-zinc-50 p-3">
              <label className="flex items-start gap-2.5 text-sm text-ink">
                <input type="checkbox" checked={prepare} onChange={(event) => setPrepare(event.target.checked)} className="mt-0.5 size-4 accent-ink" />
                <span>
                  <span className="font-semibold">Ask the homeowner to prepare the visit</span>
                  <span className="block text-zinc-600">Asked now on WhatsApp. The answers fill the checklist.</span>
                </span>
              </label>
              {prepare && (
                <label className="mt-2.5 block pl-6.5 text-sm font-medium text-ink">
                  Day of the visit <span className="font-normal text-zinc-500">(optional)</span>
                  <input
                    type="date"
                    value={visitDate}
                    min={new Date().toISOString().slice(0, 10)}
                    onChange={(event) => setVisitDate(event.target.value)}
                    className="mt-1 block rounded-xl border border-zinc-300 bg-white px-3 py-2 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25"
                  />
                </label>
              )}
            </div>
          )}
          <div className="mt-3 flex gap-2">
            <button type="submit" disabled={busy !== null} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper hover:bg-ink-soft disabled:opacity-60">
              {busy === "new" && <Spinner />} Create visit
            </button>
            <button type="button" onClick={() => { setCreating(false); setAddress(null); setAddressText(""); }} className="rounded-full px-4 py-2 text-sm font-medium text-zinc-600 hover:bg-zinc-100">
              Cancel
            </button>
          </div>
        </form>
      )}

      {error && (
        <p className="flex items-center justify-between gap-3 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
          <button type="button" onClick={() => void load()} className="font-semibold underline underline-offset-2">
            Retry
          </button>
        </p>
      )}

      {visits === null && !error && (
        <div className="flex justify-center py-16 text-zinc-400">
          <Spinner className="size-6" />
        </div>
      )}

      {visits && visits.length === 0 && (
        <div className="rounded-2xl border border-dashed border-zinc-300 bg-white/60 px-6 py-12 text-center">
          <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-brand-50 text-brand-500">
            <Icon name="camera" className="size-6" />
          </span>
          <h2 className="mt-3 font-semibold text-ink">No visits yet</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-zinc-500">Start a visit and upload its photos and transcript, or look around with the sample visit first.</p>
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-2">{visits?.map((visit) => <VisitCard key={visit.visitId} visit={visit} />)}</div>

      {visits && !hasSample && (
        <button type="button" disabled={busy !== null} onClick={() => void create({ sample: true }, "sample")} className="mx-auto flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-ink ring-1 ring-inset ring-zinc-300 hover:bg-zinc-100 disabled:opacity-60">
          {busy === "sample" ? <Spinner /> : <Icon name="sparkle" />} Load the sample visit
        </button>
      )}
    </section>
  );
}
