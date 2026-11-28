import { useMemo, useSyncExternalStore } from "react";
import { isOnline, onNetworkChange } from "./network";
import { outbox } from "./outbox";
import type { OutboxState, QueuedJob } from "./queue";

/** True while the server can be reached. */
export function useOnline(): boolean {
  return useSyncExternalStore(onNetworkChange, isOnline, () => true);
}

/** The outbox: every job on the phone, whether a pass is running, and a counter of sent jobs. */
export function useOutbox(): OutboxState {
  return useSyncExternalStore(outbox.subscribe, outbox.getState, outbox.getState);
}

/** The jobs of one visit that are still on the phone, failed ones included. */
export function useVisitJobs(visitId: string): QueuedJob[] {
  const { jobs } = useOutbox();
  return useMemo(() => jobs.filter((entry) => entry.job.visitId === visitId), [jobs, visitId]);
}
