/**
 * The leave-site gate. `finish` marks a visit done, and refuses while a must-have photo or answer is open
 * unless the consultant gives a reason for leaving anyway. `reopen` takes "done" back. Both only add a row
 * to `visit_closures`. What counts as a must-have is in @onsite/shared (leaveGate.ts), so the app's final
 * check and this route always agree.
 */
import { FinishVisitBodySchema, leaveGaps, type Checklist, type LeaveGap, type VisitClosure } from "@onsite/shared";
import type { Handler } from "hono";
import type { Config } from "../config";
import { publishVisitEvent } from "../integrations/events";
import type { Partners } from "../partners";
import { latestRun } from "./repo";
import { loadVisit } from "./routes";

type Deps = { config: Config; partners: Partners };

export function createLeaveRoutes(deps: Deps) {
  const { store } = deps.partners;

  const finish: Handler = async (c) => {
    const visitId = c.req.param("id")!;
    const visit = await store.getVisit(visitId);
    if (!visit) return c.json({ error: "not_found", message: "Visit not found." }, 404);
    const body = FinishVisitBodySchema.safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: "bad_request", message: "Say in a sentence why you are leaving with items open." }, 400);

    // Answers still change while the pipeline works, so the check would be out of date at once.
    if ((await latestRun(store, visitId))?.status === "running") {
      return c.json({ error: "run_in_progress", message: "The checklist is still being updated. Try again in a moment." }, 409);
    }

    const detail = await loadVisit(deps, visit);
    const gaps: LeaveGap[] = leaveGaps(detail.checklist as Checklist, detail.output, deps.config.leaveGate.mustHaves);
    const reason = body.data.overrideReason ?? null;
    if (gaps.length > 0 && !reason) {
      return c.json(
        { error: "must_haves_open", message: `${gaps.length} must-have ${gaps.length === 1 ? "item is" : "items are"} still open.`, gaps },
        409,
      );
    }

    // A reason is only kept when something was actually left open.
    const closure: VisitClosure = { status: "done", at: new Date().toISOString(), overrideReason: gaps.length > 0 ? reason : null, openGaps: gaps };
    await store.insert("visit_closures", [{ visitId, ...closure }]);
    if (gaps.length > 0) console.warn(`Visit ${visitId} was marked done with ${gaps.length} must-have items open.`);
    publishVisitEvent(deps, { type: "completed", visitId, closure });
    return c.json(closure);
  };

  const reopen: Handler = async (c) => {
    const visitId = c.req.param("id")!;
    if (!(await store.getVisit(visitId))) return c.json({ error: "not_found", message: "Visit not found." }, 404);
    const closure: VisitClosure = { status: "open", at: new Date().toISOString(), overrideReason: null, openGaps: [] };
    await store.insert("visit_closures", [{ visitId, ...closure }]);
    publishVisitEvent(deps, { type: "reopened", visitId });
    return c.json(closure);
  };

  return { finish, reopen };
}
