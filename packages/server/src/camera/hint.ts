/**
 * Live camera hint: one small frame plus the target slot in, "ok" or one hint out.
 * Owner: guided camera thread. Fast Gemini model, one request at a time per camera session.
 * The reply is a CameraHint from @onsite/shared. When speech is on, the message is also read by Gradium.
 *
 * The phone decides when to ask (frame sharp, bright enough and changed, at most one request every 1.5 seconds),
 * so this function makes exactly one Gemini call per request and never retries on its own.
 */
import { CAMERA_HINT_MESSAGES, type CameraHint, type PhotoSlot } from "@onsite/shared";
import type { Partners } from "../partners";
import { CameraHintReplySchema, cameraHintPrompt, cameraHintSystem } from "../prompts/camera-hint";

export type HintRequest = {
  frame: { mimeType: string; data: Uint8Array };
  slot: Pick<PhotoSlot, "itemId" | "partId" | "title" | "description">;
  /** For the usage row only. */
  visitId?: string;
  /** What was wrong with the earlier photo, if any. */
  previousProblem?: string;
  /** The last hint spoken, so the same hint is not read aloud twice. */
  lastHint?: CameraHint["hint"];
  speak: boolean;
};

const MAX_MESSAGE_LENGTH = 80;

export async function cameraHint(partners: Pick<Partners, "gemini" | "gradium">, request: HintRequest): Promise<CameraHint> {
  const { data } = await partners.gemini.generateJson({
    tier: "fast",
    system: cameraHintSystem,
    prompt: cameraHintPrompt({ title: request.slot.title, description: request.slot.description, previousProblem: request.previousProblem }),
    images: [request.frame],
    schema: CameraHintReplySchema,
    visitId: request.visitId ?? null,
    step: "camera_hint",
  });

  const text = data.message.trim();
  const message = text.length > 0 && text.length <= MAX_MESSAGE_LENGTH ? text : CAMERA_HINT_MESSAGES[data.hint];
  const hint: CameraHint = { hint: data.hint, message };

  if (request.speak && data.hint !== request.lastHint) {
    // Speech is an extra. A missing key or a Gradium error must never cost the consultant the hint itself.
    try {
      const audio = await partners.gradium.textToSpeech(message);
      hint.audioDataUrl = `data:${audio.mimeType};base64,${Buffer.from(audio.data).toString("base64")}`;
    } catch {
      // The phone falls back to its own voice.
    }
  }
  return hint;
}
