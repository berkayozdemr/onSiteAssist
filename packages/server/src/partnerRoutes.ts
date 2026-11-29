/**
 * Route handlers of the partners module: the homeowner loop and its Vonage webhooks, voice notes and camera
 * speech (Gradium), and the web lookups (Tavily). index.ts registers one line per route.
 */
import { CameraHintCodeSchema, OutreachBodySchema, PrevisitBodySchema, type PrevisitReply, type CameraHint, type HomeownerAnswerReply, type HomeownerRequestView, type NameplateCheck, type OutreachReply, type VoiceNoteReply } from "@onsite/shared";
import type { Context, Handler } from "hono";
import { z } from "zod";
import type { Config } from "./config";
import { HttpError } from "./errors";
import { log } from "./log";
import { handleInboundWhatsApp } from "./outreach/chat";
import {
  draftOutreach,
  editDraft,
  getRequest,
  handleInboundSms,
  handleSmsStatus,
  handleWhatsAppStatus,
  homeownerHint,
  homeownerView,
  receivePhoto,
  receiveText,
  sendOutreach,
  uploadUrl,
  openLink,
} from "./outreach";
import { homeownerKey, oneAtATime } from "./outreach/serial";
import { startPrevisit } from "./outreach/previsit";
import type { Deps } from "./outreach/textFacts";
import { GradiumError } from "./partners/gradium";
import { HINT_SENTENCES, MAX_SPEECH_CHARS, speak } from "./voice/speech";
import { checkVoiceNote, handleVoiceNote, MAX_AUDIO_BYTES } from "./voice/voiceNote";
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
 * A Vonage webhook's parameters as one object, and the body as it was sent (the Messages API signs a hash of it).
 * Depending on the account setting Vonage calls with GET (query string), POST form or POST JSON, so all
 * three are read. SMS webhooks are flat; WhatsApp webhooks are JSON with nested parts.
 */
async function webhookParams(c: Context): Promise<{ params: Record<string, unknown>; raw: string | undefined }> {
  const query = c.req.query();
  if (c.req.method === "GET") return { params: query, raw: undefined };
  const type = c.req.header("content-type") ?? "";
  if (type.includes("application/json")) {
    const raw = await c.req.text().catch(() => "");
    let body: unknown = {};
    try {
      body = JSON.parse(raw);
    } catch {
      // Handled as an empty body, which the parsers turn down.
    }
    return { params: { ...query, ...(body && typeof body === "object" ? body : {}) }, raw };
  }
  const body = await c.req.parseBody().catch(() => ({}));
  return { params: { ...query, ...(body && typeof body === "object" ? body : {}) }, raw: undefined };
}

/**
 * Work that goes on after a webhook was answered. Vonage wants its 200 within a few seconds and sends the
 * webhook again otherwise, but checking a photo takes longer. The server keeps its CPU between requests
 * (see scripts/deploy.sh), so the work simply continues. Tests wait for it with webhookWorkDone.
 */
const webhookWork = new Set<Promise<unknown>>();
function afterReply(work: Promise<unknown>, webhook: string): void {
  const tracked = work.catch((error) => log.error("A webhook could not be handled", { event: "webhook_failed", webhook, error })).finally(() => webhookWork.delete(tracked));
  webhookWork.add(tracked);
}
export const webhookWorkDone = async (): Promise<void> => {
  while (webhookWork.size > 0) await Promise.all(webhookWork);
};

/**
 * In demo mode anybody can press Send, and every message costs money and reaches a real phone. So the messages
 * of one day are counted and refused beyond the limit. The count is per server copy and starts again with it,
 * which is enough to stop a script: the rate limit per client (httpGuards.ts) is in front of it as well.
 */
export const demoMessages = (() => {
  let day = "";
  let sent = 0;
  return {
    count(config: Pick<Config, "demoMode" | "demoMessagesPerDay">, now: () => number = Date.now) {
      if (!config.demoMode) return;
      const today = new Date(now()).toISOString().slice(0, 10);
      if (today !== day) [day, sent] = [today, 0];
      if (sent >= config.demoMessagesPerDay) throw new HttpError(429, "The demo has sent its messages for today. The link and the QR code still work.");
      sent += 1;
    },
    reset() {
      [day, sent] = ["", 0];
    },
  };
})();

export function createPartnerRoutes(deps: Deps, identify?: (c: Context) => Promise<{ subject: string } | null>) {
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
      // Alone for this homeowner, so a double tap sends once: the second send finds the request already sent.
      if (body.send) {
        const draft = request;
        const visit = await partners.store.getVisit(visitId);
        demoMessages.count(deps.config);
        request = await oneAtATime(deps, homeownerKey({ homeownerPhone: body.phone ?? visit?.homeownerPhone, visitId }), () => sendOutreach(deps, draft, body.message, undefined, null, body.phone));
      } else if (body.open) {
        request = await openLink(deps, request, body.message);
      }
      return c.json({ request, uploadUrl: uploadUrl(deps, request) } satisfies OutreachReply);
    }),

    /**
     * POST /api/visits/:id/previsit. Body: PrevisitBody. Reply: PrevisitReply. Starts the pre-visit prep: the
     * bot asks the homeowner a few questions before the visit. Like every send, only on the consultant's tap.
     */
    previsit: guarded(async (c) => {
      const body = PrevisitBodySchema.parse(await c.req.json().catch(() => ({})));
      demoMessages.count(deps.config);
      const visitId = param(c, "id");
      if (body.background) {
        // What can be said at once is said at once. Picking the questions (a model call) and sending the first
        // one (a translation and a message) take many seconds, and nobody should wait for them on "Create visit".
        const visit = await partners.store.getVisit(visitId);
        if (!visit) throw new HttpError(404, "Visit not found.");
        if (!visit.homeownerPhone) throw new HttpError(400, "This visit has no homeowner phone number.");
        if (body.visitDate && Date.parse(`${body.visitDate}T23:59:59Z`) < Date.now()) throw new HttpError(400, "The visit date is in the past.");
        const started = Date.now();
        afterReply(
          startPrevisit(deps, visitId, body).then((result) => log.info("Pre-visit prep started in the background", { event: "previsit_started", visitId, started: result.started, durationMs: Date.now() - started })),
          "previsit",
        );
        return c.json({ requests: [], started: true } satisfies PrevisitReply, 202);
      }
      return c.json((await startPrevisit(deps, visitId, body)) satisfies PrevisitReply);
    }),

    /** GET /api/h/:token. Reply: HomeownerRequestView. */
    homeownerView: guarded(async (c) => c.json((await homeownerView(deps, param(c, "token"))) satisfies HomeownerRequestView)),

    /**
     * POST /api/h/:token/photo. Multipart, field "photo". Reply: HomeownerAnswerReply. A photo that does not show
     * what was asked for comes back with ok false and advice; the link stays open for another try.
     */
    homeownerPhoto: guarded(async (c) => {
      const { file } = await formFile(c, "photo");
      const outcome = await receivePhoto(deps, param(c, "token"), { mimeType: file.type, data: new Uint8Array(await file.arrayBuffer()), fileName: file.name || undefined });
      return c.json((outcome.accepted ? { ok: true } : { ok: false, guidance: outcome.guidance }) satisfies HomeownerAnswerReply);
    }),

    /** POST /api/h/:token/hint. Multipart, field "frame" (a small JPEG). Reply: CameraHint. The homeowner's guided camera. */
    homeownerHint: guarded(async (c) => {
      const { file } = await formFile(c, "frame");
      if (!file.type.startsWith("image/") || file.size === 0 || file.size > 400_000) throw new HttpError(400, "The frame must be a small image.");
      const hint = await homeownerHint(deps, param(c, "token"), { mimeType: file.type, data: new Uint8Array(await file.arrayBuffer()) });
      return c.json(hint satisfies CameraHint);
    }),

    /** POST /api/h/:token/answer. Body: { text }. A written answer from the page, treated like an SMS reply. */
    homeownerAnswer: guarded(async (c) => {
      const { text } = z.object({ text: z.string() }).parse(await c.req.json().catch(() => ({})));
      await receiveText(deps, param(c, "token"), text);
      return c.json({ ok: true } satisfies HomeownerAnswerReply);
    }),

    /**
     * GET or POST /webhooks/vonage/inbound. SMS replies and WhatsApp messages both arrive here; a WhatsApp
     * webhook is told apart by its message_uuid. Always answers 200 once the signature is fine: Vonage resends
     * on any other reply, and a message we could not use will not get better by being sent again.
     */
    vonageInbound: guarded(async (c) => {
      const { params, raw } = await webhookParams(c);
      if (partners.whatsapp.isMessagesWebhook(params)) {
        const message = partners.whatsapp.parseInbound(params, c.req.raw.headers, raw);
        if (!message) return c.json({ error: "rejected", message: "Missing fields or a wrong signature." }, 401);
        afterReply(handleInboundWhatsApp(deps, message), "whatsapp_inbound");
        return c.body(null, 200);
      }
      const sms = partners.vonage.parseInbound(params, c.req.raw.headers);
      if (!sms) return c.json({ error: "rejected", message: "Missing fields or a wrong signature." }, 401);
      await handleInboundSms(deps, sms).catch((error) => log.error("Inbound SMS could not be handled", { event: "webhook_failed", webhook: "vonage_inbound", error }));
      return c.body(null, 200);
    }),

    /** GET or POST /webhooks/vonage/status. Vonage's delivery receipt, for an SMS or a WhatsApp message. */
    vonageStatus: guarded(async (c) => {
      const { params, raw } = await webhookParams(c);
      if (partners.whatsapp.isMessagesWebhook(params)) {
        const status = partners.whatsapp.parseStatus(params, c.req.raw.headers, raw);
        if (!status) return c.json({ error: "rejected", message: "Missing fields or a wrong signature." }, 401);
        afterReply(handleWhatsAppStatus(deps, status), "whatsapp_status");
        return c.body(null, 200);
      }
      const status = partners.vonage.parseStatus(params, c.req.raw.headers);
      if (!status) return c.json({ error: "rejected", message: "Missing fields or a wrong signature." }, 401);
      await handleSmsStatus(deps, status).catch((error) => log.error("SMS status could not be handled", { event: "webhook_failed", webhook: "vonage_status", error }));
      return c.body(null, 200);
    }),

    /** POST /api/visits/:id/voice-notes. Multipart, field "audio" (WAV or Ogg Opus), optional field "itemId". Reply: VoiceNoteReply. */
    voiceNote: guarded(async (c) => {
      // Before the body is read: the visit exists, has room for another note, and the upload is not oversized.
      const declared = Number(c.req.header("content-length"));
      await checkVoiceNote(deps, { visitId: param(c, "id"), declaredBytes: Number.isFinite(declared) ? declared : undefined });
      const { file, form } = await formFile(c, "audio");
      if (file.size > MAX_AUDIO_BYTES) throw new HttpError(413, "The recording is too long. The limit is 10 MB.");
      const itemId = typeof form.itemId === "string" && form.itemId ? form.itemId : undefined;
      const reply = await handleVoiceNote(deps, {
        visitId: param(c, "id"),
        itemId,
        userKey: (await identify?.(c))?.subject,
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
