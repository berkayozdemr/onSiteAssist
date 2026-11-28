/** POST /api/visits/:id/live-audio. See packages/shared/liveApi.ts for the fields and liveAudio.ts for what happens. */
import type { LiveAudioReply } from "@onsite/shared";
import type { Handler } from "hono";
import { HttpError } from "../errors";
import type { Deps } from "../outreach/textFacts";
import { handleLiveAudio, parsePending } from "./liveAudio";

export function liveAudioRoute(deps: Deps): Handler {
  return async (c) => {
    try {
      const form = (await c.req.parseBody().catch(() => ({}))) as Record<string, string | File>;
      const file = form.audio instanceof File ? form.audio : undefined;
      const offset = typeof form.offsetSeconds === "string" ? Number(form.offsetSeconds) : NaN;
      const reply = await handleLiveAudio(deps, {
        visitId: c.req.param("id") ?? "",
        ...(file ? { audio: { mimeType: file.type, data: new Uint8Array(await file.arrayBuffer()) } } : {}),
        pending: parsePending(form.pending),
        offsetSeconds: Number.isFinite(offset) && offset >= 0 ? Math.round(offset) : null,
      });
      return c.json(reply satisfies LiveAudioReply);
    } catch (error) {
      if (error instanceof HttpError) return c.json({ error: "request_failed", message: error.message }, error.status);
      throw error;
    }
  };
}
