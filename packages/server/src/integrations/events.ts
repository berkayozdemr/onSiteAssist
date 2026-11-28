/**
 * What happens to a visit that somebody outside may want to hear about. The routes and the pipeline only say
 * what happened (`publishVisitEvent`); who listens is set once when the server starts (webhooks.ts). This file
 * imports nothing from the rest of the server, so any module can publish without a circular import.
 */
import type { VisitClosure } from "@onsite/shared";
import type { Config } from "../config";
import type { Partners } from "../partners";

type Deps = { config: Config; partners: Partners };

export type VisitEvent =
  | { type: "completed"; visitId: string; closure: VisitClosure }
  | { type: "reopened"; visitId: string }
  /** Answers were written at or after `since` (an ISO time). */
  | { type: "items_changed"; visitId: string; since: string };

export type VisitEventHandler = (deps: Deps, event: VisitEvent) => void;

let handler: VisitEventHandler | null = null;

/** Null switches listening off, which is also the state in tests that do not set a handler. */
export function setVisitEventHandler(next: VisitEventHandler | null): void {
  handler = next;
}

/** Never throws and never waits: telling the CRM must not slow down or fail the request that caused it. */
export function publishVisitEvent(deps: Deps, event: VisitEvent): void {
  try {
    handler?.(deps, event);
  } catch (error) {
    console.warn("A visit event could not be handed on:", error);
  }
}
