import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { getSession, signIn, SIGN_IN_REQUIRED_EVENT } from "../api";
import { Spinner } from "./Icon";

type State = "checking" | "open" | "locked" | "unreachable";

/**
 * Asks for the shared access code before it shows the app, when the server wants one. The homeowner's
 * upload page is not wrapped in this: its link is its key.
 */
export function AccessGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>("checking");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = () =>
    getSession()
      .then((session) => setState(session.signedIn ? "open" : "locked"))
      .catch(() => setState("unreachable"));

  useEffect(() => {
    void check();
    // A session can run out while the app is open. Any call that is turned away brings the form back.
    const lock = () => setState("locked");
    window.addEventListener(SIGN_IN_REQUIRED_EVENT, lock);
    return () => window.removeEventListener(SIGN_IN_REQUIRED_EVENT, lock);
  }, []);

  if (state === "open") return <>{children}</>;

  if (state === "checking") {
    return (
      <div className="flex justify-center py-24 text-zinc-400">
        <Spinner className="size-6" />
      </div>
    );
  }

  if (state === "unreachable") {
    return (
      <div className="mx-auto mt-16 max-w-sm rounded-2xl border border-zinc-200 bg-white p-6 text-center shadow-sm">
        <h1 className="font-semibold text-ink">Cannot reach the server</h1>
        <p className="mt-1 text-sm text-zinc-500">Check the connection and try again.</p>
        <button type="button" onClick={() => (setState("checking"), void check())} className="mt-4 inline-flex min-h-11 items-center rounded-full bg-ink px-5 py-2 text-sm font-semibold text-paper hover:bg-ink-soft">
          Try again
        </button>
      </div>
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!code.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await signIn(code);
      setCode("");
      setState("open");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Signing in did not work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="mx-auto mt-16 max-w-sm rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
      <h1 className="text-lg font-semibold tracking-tight text-ink">Enter the access code</h1>
      <p className="mt-1 text-sm text-zinc-500">This app holds customer data. Ask your team lead for the code.</p>
      <label htmlFor="access-code" className="mt-4 block text-sm font-semibold text-ink">
        Access code
      </label>
      <input
        id="access-code"
        type="password"
        autoFocus
        autoComplete="current-password"
        value={code}
        onChange={(event) => setCode(event.target.value)}
        maxLength={200}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "access-code-error" : undefined}
        className="mt-1.5 block w-full rounded-xl border border-zinc-300 px-3 py-2.5 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25"
      />
      {error && (
        <p id="access-code-error" role="alert" className="mt-2 text-sm text-rose-700">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy || !code.trim()} className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper hover:bg-ink-soft disabled:opacity-60">
        {busy && <Spinner />} Continue
      </button>
    </form>
  );
}
