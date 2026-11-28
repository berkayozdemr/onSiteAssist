/**
 * Keeps the last copy of the visit list and of each opened visit on the phone, so the checklist opens without
 * a connection. The network is always asked first; the copy is used only when the server cannot be reached.
 */
import { VisitDetailSchema, VisitSummarySchema, type VisitDetail, type VisitSummary } from "@onsite/shared";
import { getVisit, listVisits } from "../api";
import { CACHE, dbClear, dbGet, dbPut } from "./db";
import { isOffline } from "./outbox";

const LIST_KEY = "visits";
const visitKey = (visitId: string) => `visit:${visitId}`;

/** `saved` is true when this is the phone's copy, not a fresh answer. */
export type Cached<T> = { data: T; saved: boolean };

async function remember(key: string, value: unknown) {
  await dbPut(CACHE, value, key).catch(() => undefined);
}

async function recall<T>(key: string, parse: (value: unknown) => T | undefined): Promise<T | undefined> {
  const value = await dbGet<unknown>(CACHE, key).catch(() => undefined);
  return value === undefined ? undefined : parse(value);
}

export async function loadVisit(visitId: string): Promise<Cached<VisitDetail>> {
  try {
    const data = await getVisit(visitId);
    void remember(visitKey(visitId), data);
    return { data, saved: false };
  } catch (error) {
    if (!isOffline(error)) throw error;
    // A copy from an older build may not fit today's schema. Then it is as if there were none.
    const data = await recall(visitKey(visitId), (value) => VisitDetailSchema.safeParse(value).data);
    if (!data) throw error;
    return { data, saved: true };
  }
}

export async function loadVisits(): Promise<Cached<VisitSummary[]>> {
  try {
    const data = await listVisits();
    void remember(LIST_KEY, data);
    return { data, saved: false };
  } catch (error) {
    if (!isOffline(error)) throw error;
    const data = await recall(LIST_KEY, (value) => VisitSummarySchema.array().safeParse(value).data);
    if (!data) throw error;
    return { data, saved: true };
  }
}

/**
 * Fetches the newest visits in the background so they open offline even if they were never opened on this
 * phone. Called when the list has loaded, which is usually before the consultant walks into the house.
 */
export async function prefetchVisits(visits: VisitSummary[], limit = 8): Promise<void> {
  for (const visit of visits.slice(0, limit)) {
    try {
      await remember(visitKey(visit.visitId), await getVisit(visit.visitId));
    } catch {
      return;
    }
  }
}

/** On sign-out: customer data must not stay readable on the phone. The outbox is kept, it is unsent work. */
export async function forgetSavedVisits(): Promise<void> {
  await dbClear(CACHE).catch(() => undefined);
  if (typeof caches !== "undefined") await caches.delete("photos").catch(() => false);
}
