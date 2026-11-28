/**
 * Route handlers of the partners module: the homeowner loop and its Vonage webhooks, voice notes and camera
 * speech (Gradium), and the web lookups (Tavily). index.ts registers one line per route.
 */
import { CameraHintCodeSchema, OutreachBodySchema, type HomeownerRequestView, type NameplateCheck, type OutreachReply, type VoiceNoteReply } from "@onsite/shared";
import type { Context, Handler } from "hono";
import { z } from "zod";
import { HttpError } from "./errors";
import { log } from "./log";
import {
  draftOutreach,
  editDraft,
  getRequest,
  handleInboundSms,
  handleSmsStatus,
  homeownerView,
  receivePhoto,
  receiveText,
  sendOutreach,
  uploadUrl,
} from "./outreach";
import type { Deps } from "./outreach/textFacts";
import { GradiumError } from "./partners/gradium";
import { HINT_SENTENCES, MAX_SPEECH_CHARS, speak } from "./voice/speech";
import { handleVoiceNote } from "./voice/voiceNote";
import { checkNameplate } from "./weblookup/nameplate";
import { listRuleSources } from "./weblookup/ruleSources";

/** Turns an HttpError into its JSON reply. Anything else goes to the app's own error handler. */
const guarded =
  (handler: (c: Context) => Promise<Response>): Handler =>
  async (c) => {
    try {
      return await handler(c);
    } catch (error) {
      if (error instanceof HttpError) return c.json({ error: "request_failed", message: error.message }, error.status);
      if (error instanceof z.ZodError) return c.json({ error: "bad_request", message: "The request body has the wrong shape." }, 400);
      throw error;
    }
  };

const param = (c: Context, name: string): string => {
  const value = c.req.param(name);
  if (!value) throw new HttpError(400, `Missing ${name}.`);
  return value;
};

/** One uploaded file from a multipart form field. */
async function formFile(c: Context, field: string): Promise<{ file: File; form: Record<string, string | File> }> {
  const form = (await c.req.parseBody().catch(() => ({}))) as Record<string, string | File>;
  const file = form[field];
  if (!(file instanceof File)) throw new HttpError(400, `Send the file as multipart form field "${field}".`);
  return { file, form };
}

/**
 * A Vonage webhook's parameters as one flat object. Depending on the account setting Vonage calls with GET
 * (query string), POST form or POST JSON, so all three are read.
 */
async function webhookParams(c: Context): Promise<Record<string, unknown>> {
  const query = c.req.query();
  if (c.req.method === "GET") return query;
  const type = c.req.header("content-type") ?? "";
  const body = type.includes("application/json") ? await c.req.json().catch(() => ({})) : await c.req.parseBody().catch(() => ({}));
  return { ...query, ...(body && typeof body === "object" ? body : {}) };
}

export function createPartnerRoutes(deps: Deps) {
  const { partners } = deps;

  return {
    /** POST /api/visits/:id/outreach. Body: OutreachBody. Reply: OutreachReply. */
    outreach: guarded(async (c) => {
      const visitId = param(c, "id");
      const body = OutreachBodySchema.parse(await c.req.json().catch(() => ({})));
      let request;
      if (body.requestId) {
        request = await getRequest(deps, visitId, body.requestId);
        if (body.message && !body.send) request = await editDraft(deps, request, body.message);
      } else {
        if (!body.itemId) throw new HttpError(400, "Give an itemId to draft a request, or a requestId to send one.");
        request = await draftOutreach(deps, { visitId, itemId: body.itemId, partId: body.partId ?? null });
      }
      // Sending only ever happens here, on an explicit send: true from the consultant's tap.
      if (body.send) request = await sendOutreach(deps, request, body.message);
      return c.json({ request, uploadUrl: uploadUrl(deps, request) } satisfies OutreachReply);
    }),

    /** GET /api/h/:token. Reply: HomeownerRequestView. */
    homeownerView: guarded(async (c) => c.json((await homeownerView(deps, param(c, "token"))) satisfies HomeownerRequestView)),

    /** POST /api/h/:token/photo. Multipart, field "photo". */
    homeownerPhoto: guarded(async (c) => {
      const { file } = await formFile(c, "photo");
      await receivePhoto(deps, param(c, "token"), { mimeType: file.type, data: new Uint8Array(await file.arrayBuffer()), fileName: file.name || undefined });
      return c.json({ ok: true });
    }),

    /** POST /api/h/:token/answer. Body: { text }. A written answer from the page, treated like an SMS reply. */
    homeownerAnswer: guarded(async (c) => {
      const { text } = z.object({ text: z.string() }).parse(await c.req.json().catch(() => ({})));
      await receiveText(deps, param(c, "token"), text);
      return c.json({ ok: true });
    }),

    /**
     * GET or POST /webhooks/vonage/inbound. Always answers 200 once the signature is fine: Vonage resends for
     * 24 hours on any other reply, and a reply we could not use will not get better by being sent again.
     */
    vonageInbound: guarded(async (c) => {
      const sms = partners.vonage.parseInbound(await webhookParams(c), c.req.raw.headers);
      if (!sms) return c.json({ error: "rejected", message: "Missing fields or a wrong signature." }, 401);
      await handleInboundSms(deps, sms).catch((error) => log.error("Inbound SMS could not be handled", { event: "webhook_failed", webhook: "vonage_inbound", error }));
      return c.body(null, 200);
    }),

    /** GET or POST /webhooks/vonage/status. Vonage's delivery receipt. */
    vonageStatus: guarded(async (c) => {
      const status = partners.vonage.parseStatus(await webhookParams(c), c.req.raw.headers);
      if (!status) return c.json({ error: "rejected", message: "Missing fields or a wrong signature." }, 401);
      await handleSmsStatus(deps, status).catch((error) => log.error("SMS status could not be handled", { event: "webhook_failed", webhook: "vonage_status", error }));
      return c.body(null, 200);
    }),

    /** POST /api/visits/:id/voice-notes. Multipart, field "audio" (WAV or Ogg Opus), optional field "itemId". Reply: VoiceNoteReply. */
    voiceNote: guarded(async (c) => {
      const { file, form } = await formFile(c, "audio");
      const itemId = typeof form.itemId === "string" && form.itemId ? form.itemId : undefined;
      const reply = await handleVoiceNote(deps, {
        visitId: param(c, "id"),
        itemId,
        audio: { mimeType: file.type, data: new Uint8Array(await file.arrayBuffer()) },
      });
      return c.json(reply satisfies VoiceNoteReply);
    }),

    /**
     * GET /api/camera/speech?hint=move_left or ?text=Open%20the%20cover. Reply: a WAV file.
     * The camera page can play the address directly in an audio element. Answers 503 when Gradium is not available,
     * so the camera simply stays silent.
     */
    cameraSpeech: guarded(async (c) => {
      const hint = CameraHintCodeSchema.safeParse(c.req.query("hint"));
      const text = (c.req.query("text") ?? (hint.success ? HINT_SENTENCES[hint.data] : "")).trim();
      if (!text) throw new HttpError(400, "Give a hint code or a text.");
      if (text.length > MAX_SPEECH_CHARS) throw new HttpError(400, `The text may have at most ${MAX_SPEECH_CHARS} characters.`);
      try {
        const audio = await speak(partners.gradium, text);
        return c.body(Buffer.from(audio.data), 200, { "content-type": audio.mimeType, "cache-control": "public, max-age=86400" });
      } catch (error) {
        if (error instanceof GradiumError) throw new HttpError(503, error.message);
        throw error;
      }
    }),

    /** GET /api/rule-sources. Reply: RuleSourcesReply. The first call after a deploy looks the links up and saves them. */
    ruleSources: guarded(async (c) => c.json({ sources: await listRuleSources(partners) })),

    /** POST /api/visits/:id/nameplate-check. Reply: NameplateCheck. */
    nameplateCheck: guarded(async (c) => {
      const visitId = param(c, "id");
      if (!(await partners.store.getVisit(visitId))) throw new HttpError(404, "Visit not found.");
      return c.json((await checkNameplate(partners, visitId, await partners.store.listFacts(visitId))) satisfies NameplateCheck);
    }),
  };
}
