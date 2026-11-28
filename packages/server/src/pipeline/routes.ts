/** Handlers for the run and export routes. Registered in index.ts, one line each. */
import type { Handler } from "hono";
import type { Config } from "../config";
import type { Partners } from "../partners";
import { loadOutput, RunInProgressError, startRun, VisitNotFoundError } from "./run";

export function pipelineRoutes(deps: { config: Config; partners: Partners }): { run: Handler; exportOutput: Handler } {
  return {
    /** POST /api/visits/:id/run: start a full run and return at once with the run id. */
    run: async (c) => {
      const visitId = c.req.param("id")!;
      if (!(await deps.partners.store.getVisit(visitId))) return c.json({ error: "not_found", message: `Visit ${visitId} does not exist.` }, 404);
      try {
        return c.json(startRun(deps, { scope: "full", visitId }), 202);
      } catch (error) {
        if (error instanceof RunInProgressError) return c.json({ error: "run_in_progress", message: error.message }, 409);
        throw error;
      }
    },
    /** GET /api/visits/:id/export: the output JSON, built from the latest stored rows. */
    exportOutput: async (c) => {
      try {
        return c.json(await loadOutput(deps, c.req.param("id")!));
      } catch (error) {
        if (error instanceof VisitNotFoundError) return c.json({ error: "not_found", message: error.message }, 404);
        throw error;
      }
    },
  };
}
