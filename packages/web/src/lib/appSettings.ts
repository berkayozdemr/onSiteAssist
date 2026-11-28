/**
 * The settings an admin changes on the Admin page, as far as the app itself needs them: the company name, how
 * many items the guide shows, how strict the guided camera is, and which checklist items are must-haves.
 *
 * Read from the server once the app is open, again whenever the tab comes back to the front and every minute,
 * so a change arrives without a reload. The last copy is kept on the device, so it also counts without signal.
 */
import { ClientSettingsSchema, DEFAULT_CLIENT_SETTINGS, type ClientSettings } from "@onsite/shared";
import { useSyncExternalStore } from "react";

const KEY = "svc:app-settings";
const REFRESH_MS = 60_000;

function stored(): ClientSettings {
  try {
    const parsed = ClientSettingsSchema.safeParse(JSON.parse(localStorage.getItem(KEY) ?? "null"));
    if (parsed.success) return parsed.data;
  } catch {
    // No storage, or nothing stored yet.
  }
  return DEFAULT_CLIENT_SETTINGS;
}

let current: ClientSettings = stored();
let loadedAt = 0;
let loading = false;
const listeners = new Set<() => void>();
let timer = 0;

export function setAppSettings(next: ClientSettings): void {
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Without storage the settings are simply read again next time.
  }
  for (const listener of listeners) listener();
}

/** Reads the settings again. `force` skips the one-minute wait, for right after an admin saved. */
export async function refreshAppSettings(force = false): Promise<void> {
  if (loading || (!force && Date.now() - loadedAt < REFRESH_MS)) return;
  loading = true;
  try {
    // A plain fetch: on the homeowner's page nobody is signed in, and a 401 here must not ask them to.
    const response = await fetch("/api/app-settings", { signal: AbortSignal.timeout(15_000) });
    const parsed = response.ok ? ClientSettingsSchema.safeParse(await response.json()) : null;
    if (parsed?.success) {
      setAppSettings(parsed.data);
      loadedAt = Date.now();
    }
  } catch {
    // Offline or not signed in: the last copy stays.
  } finally {
    loading = false;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    timer = window.setInterval(onWake, REFRESH_MS);
  }
  void refreshAppSettings();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
      window.clearInterval(timer);
    }
  };
}
const onWake = () => {
  if (document.visibilityState === "visible") void refreshAppSettings();
};

export function useAppSettings(): ClientSettings {
  return useSyncExternalStore(subscribe, () => current);
}
