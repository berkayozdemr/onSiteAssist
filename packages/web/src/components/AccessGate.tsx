import type { Role } from "@onsite/shared";
import { useEffect, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { checkSmsCode, getSession, requestSmsCode, signIn, SIGN_IN_REQUIRED_EVENT, signOut, type Session } from "../api";
import { enqueueSync } from "../offline/outbox";
import { forgetSavedVisits } from "../offline/visitCache";
import { Spinner } from "./Icon";

/** Remembers that this phone was let in, so the app still opens where there is no signal to ask the server. */
const OPEN_KEY = "session.open";
function readOpen(): { required: boolean } | null {
  try {
    const value = localStorage.getItem(OPEN_KEY);
    return value === null ? null : { required: value === "required" };
  } catch {
    return null;
  }
}
function writeOpen(open: { required: boolean } | null) {
  try {
    if (open) localStorage.setItem(OPEN_KEY, open.required ? "required" : "free");
    else localStorage.removeItem(OPEN_KEY);
  } catch {
    // Without storage the app simply needs a connection to open.
  }
}

type State = "checking" | "open" | "locked" | "unreachable";
/** Which form is showing: the phone number, the code from the SMS, or the shared access code. */
type Step = "phone" | "sms-code" | "access-code";

const CARD = "mx-auto mt-16 max-w-sm rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm";
const INPUT = "mt-1.5 block w-full rounded-xl border border-zinc-300 px-3 py-2.5 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25";
const PRIMARY = "mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper hover:bg-ink-soft disabled:opacity-60";
const LINK = "inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 underline-offset-2 hover:underline";

/**
 * Who is using the app right now. The gate sets it, and the header and the admin pages read it: `role` decides
 * which links and pages show, `canSignOut` whether there is a session to sign out of. The server checks the
 * role again on every call, so this only keeps people from seeing links that would not work.
 */
type Viewer = { role: Role | null; canSignOut: boolean; demo: boolean };
const NOBODY: Viewer = { role: null, canSignOut: false, demo: false };
let viewer = NOBODY;
const watchers = new Set<() => void>();
const setViewer = (next: Viewer) => {
  if (next.role === viewer.role && next.canSignOut === viewer.canSignOut && next.demo === viewer.demo) return;
  viewer = next;
  for (const tell of watchers) tell();
};
export const useViewer = (): Viewer =>
  useSyncExternalStore(
    (tell) => (watchers.add(tell), () => void watchers.delete(tell)),
    () => viewer,
  );

/** Shows its content to admins only. Everyone else reads why not. */
export function AdminOnly({ children }: { children: ReactNode }) {
  if (useViewer().role === "admin") return <>{children}</>;
  return (
    <div className={`${CARD} text-center`}>
      <h1 className="font-semibold text-ink">This page is for admins</h1>
      <p className="mt-1 text-sm text-zinc-500">Your account can open and fill visits. Ask an admin if you need more.</p>
    </div>
  );
}

/**
 * Asks the person to sign in before it shows the app, when the server wants that: with a code sent by SMS
 * to their phone, or with the shared access code. The homeowner's upload page is not wrapped in this: its
 * link is its key.
 */
export function AccessGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>("checking");
  const [required, setRequired] = useState(false);
  const [role, setRole] = useState<Role | null>(null);
  const [ways, setWays] = useState<Pick<Session, "smsLogin" | "codeLogin">>({ smsLogin: false, codeLogin: true });
  const [loginHint, setLoginHint] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);
  const [step, setStep] = useState<Step>("access-code");
  const [phone, setPhone] = useState("");
  const [challenge, setChallenge] = useState("");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = () =>
    getSession()
      .then((session) => {
        setRequired(session.required);
        setRole(session.role);
        setWays({ smsLogin: session.smsLogin, codeLogin: session.codeLogin });
        setLoginHint(session.loginHint);
        setDemo(session.demo);
        setStep(session.smsLogin ? "phone" : "access-code");
        setState(session.signedIn ? "open" : "locked");
        writeOpen(session.signedIn ? { required: session.required } : null);
        // Signed out, or the session ran out: the saved customer data goes too.
        if (!session.signedIn) void forgetSavedVisits();
      })
      .catch(() => {
        // No connection. A phone that was signed in last time may work on its saved copy: the server still
        // checks the session on every call, so nothing new can be read or sent without it.
        const before = readOpen();
        if (before) {
          setRequired(before.required);
          setState("open");
        } else setState("unreachable");
      });

  useEffect(() => {
    void check();
    // A session can run out while the app is open, or the person signs out. Any call that is turned away
    // brings the form back, on its first step.
    const lock = () => void check();
    window.addEventListener(SIGN_IN_REQUIRED_EVENT, lock);
    return () => window.removeEventListener(SIGN_IN_REQUIRED_EVENT, lock);
  }, []);

  // Tells the header who is here. "Sign out" shows only while signed in to an app that asks for a sign-in.
  useEffect(() => {
    setViewer(state === "open" ? { role, canSignOut: required, demo } : NOBODY);
    return () => setViewer(NOBODY);
  }, [state, required, role, demo]);

  if (state === "open") {
    return (
      <>
        {demo && (
          <p role="note" className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <strong className="font-semibold">Demo mode.</strong> Sign-in is switched off so the hackathon jury can try everything. Users and settings cannot be changed.
          </p>
        )}
        {children}
      </>
    );
  }

  if (state === "checking") {
    return (
      <div className="flex justify-center py-24 text-zinc-400">
        <Spinner className="size-6" />
      </div>
    );
  }

  if (state === "unreachable") {
    return (
      <div className={`${CARD} text-center`}>
        <h1 className="font-semibold text-ink">Cannot reach the server</h1>
        <p className="mt-1 text-sm text-zinc-500">Check the connection and try again.</p>
        <button type="button" onClick={() => (setState("checking"), void check())} className="mt-4 inline-flex min-h-11 items-center rounded-full bg-ink px-5 py-2 text-sm font-semibold text-paper hover:bg-ink-soft">
          Try again
        </button>
      </div>
    );
  }

  const go = (next: Step) => {
    setStep(next);
    setValue("");
    setError(null);
  };

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Signing in did not work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const sendCode = (number: string) =>
    run(async () => {
      const reply = await requestSmsCode(number);
      setPhone(number);
      setChallenge(reply.challenge);
      go("sms-code");
    });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = value.trim();
    if (!text) return;
    if (step === "phone") return void sendCode(text);
    void run(async () => {
      const session = step === "sms-code" ? await checkSmsCode(challenge, text) : await signIn(text);
      setRole(session.role);
      setValue("");
      setState("open");
      writeOpen({ required: true });
      // Signed in again after the session ran out: what was held back in the outbox can go now.
      enqueueSync();
    });
  };

  const field = {
    phone: { title: "Sign in", hint: "Enter your mobile number. We send you a code by SMS.", label: "Mobile number", button: "Send code" },
    "sms-code": { title: "Enter the code", hint: "If this number is registered, a six-digit code is on its way. It is good for five minutes.", label: "Code from the SMS", button: "Sign in" },
    "access-code": { title: "Enter the access code", hint: "This app holds customer data. Ask your team lead for the code.", label: "Access code", button: "Continue" },
  }[step];

  return (
    <form onSubmit={submit} className={CARD}>
      <h1 className="text-lg font-semibold tracking-tight text-ink">{field.title}</h1>
      <p className="mt-1 text-sm text-zinc-500">{field.hint}</p>
      {loginHint && (
        <p role="note" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {loginHint}
        </p>
      )}
      <label htmlFor="sign-in-field" className="mt-4 block text-sm font-semibold text-ink">
        {field.label}
      </label>
      {step === "phone" && (
        <input id="sign-in-field" key="phone" type="tel" inputMode="tel" autoFocus autoComplete="tel" placeholder="+49 170 1234567" value={value} onChange={(event) => setValue(event.target.value)} maxLength={40} aria-invalid={error ? true : undefined} aria-describedby={error ? "sign-in-error" : undefined} className={INPUT} />
      )}
      {step === "sms-code" && (
        <input id="sign-in-field" key="sms-code" type="text" inputMode="numeric" pattern="[0-9 ]*" autoFocus autoComplete="one-time-code" value={value} onChange={(event) => setValue(event.target.value)} maxLength={12} aria-invalid={error ? true : undefined} aria-describedby={error ? "sign-in-error" : undefined} className={`${INPUT} tracking-widest`} />
      )}
      {step === "access-code" && (
        <input id="sign-in-field" key="access-code" type="password" autoFocus autoComplete="current-password" value={value} onChange={(event) => setValue(event.target.value)} maxLength={200} aria-invalid={error ? true : undefined} aria-describedby={error ? "sign-in-error" : undefined} className={INPUT} />
      )}
      {error && (
        <p id="sign-in-error" role="alert" className="mt-2 text-sm text-rose-700">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy || !value.trim()} className={PRIMARY}>
        {busy && <Spinner />} {field.button}
      </button>
      <div className="mt-2 flex flex-wrap justify-between gap-x-4">
        {step === "sms-code" && (
          <>
            <button type="button" disabled={busy} onClick={() => void sendCode(phone)} className={LINK}>
              Send a new code
            </button>
            <button type="button" onClick={() => go("phone")} className={LINK}>
              Change the number
            </button>
          </>
        )}
        {step !== "access-code" && ways.codeLogin && (
          <button type="button" onClick={() => go("access-code")} className={LINK}>
            Use the access code instead
          </button>
        )}
        {step === "access-code" && ways.smsLogin && (
          <button type="button" onClick={() => go("phone")} className={LINK}>
            Sign in with your phone instead
          </button>
        )}
      </div>
    </form>
  );
}

/** "Sign out" in the header. Hidden on the homeowner's page, on the sign-in form and when the app asks for no sign-in. */
export function SignOutButton() {
  const shown = useViewer().canSignOut;
  const [busy, setBusy] = useState(false);

  if (!shown) return null;

  const leave = async () => {
    if (busy) return;
    setBusy(true);
    // Even when the call fails (no network), the form comes back. The gate then asks the server what is true.
    await signOut().catch(() => undefined);
    writeOpen(null);
    await forgetSavedVisits();
    setBusy(false);
    window.dispatchEvent(new Event(SIGN_IN_REQUIRED_EVENT));
  };

  return (
    <button type="button" onClick={() => void leave()} disabled={busy} className="ml-1 whitespace-nowrap rounded-full border border-zinc-300 px-3 py-1 text-sm font-medium text-zinc-700 hover:bg-zinc-100 hover:text-ink disabled:opacity-60">
      Sign out
    </button>
  );
}
