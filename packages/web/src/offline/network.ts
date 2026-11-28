/**
 * Whether the server can be reached right now. `navigator.onLine` alone is not enough: a phone in a basement
 * often still shows bars, or sits on a wifi that leads nowhere. So every API call reports how it went, and
 * while the server is out of reach a small check is repeated until it answers again.
 */
type Listener = () => void;

const listeners = new Set<Listener>();
let reachable = true;
let probe: ReturnType<typeof setTimeout> | null = null;

const browserOnline = () => typeof navigator === "undefined" || navigator.onLine !== false;

export const isOnline = () => reachable && browserOnline();

export function onNetworkChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const PROBE_MS = 10_000;

function scheduleProbe() {
  if (probe || typeof window === "undefined") return;
  probe = setTimeout(async () => {
    probe = null;
    if (!browserOnline()) return scheduleProbe();
    try {
      // The health route needs no sign-in and is never answered by the service worker.
      const response = await fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(8000) });
      reportNetwork(response.ok || response.status < 500);
    } catch {
      scheduleProbe();
    }
  }, PROBE_MS);
}

/** Called after every API call: true when the server answered (with anything), false when it could not be reached. */
export function reportNetwork(ok: boolean) {
  const before = isOnline();
  reachable = ok;
  if (!ok) scheduleProbe();
  if (before !== isOnline()) for (const listener of listeners) listener();
}

if (typeof window !== "undefined") {
  const changed = () => {
    // Back on a network: assume the server is there, the next call or the outbox will find out.
    if (navigator.onLine) reachable = true;
    for (const listener of listeners) listener();
  };
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
}
