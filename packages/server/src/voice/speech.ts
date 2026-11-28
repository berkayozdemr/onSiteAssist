/**
 * Camera hints read aloud with Gradium, so the consultant can look at the meter instead of the screen.
 * Owner: partners thread.
 *
 * Two ways to use it:
 *   - The camera page plays `GET /api/camera/speech?hint=move_left` (or `?text=...`) in an <audio> element.
 *   - The hint route (camera/hint.ts) calls `speechDataUrl` to fill CameraHint.audioDataUrl.
 *
 * There are only a dozen hints, so each sentence is spoken by Gradium once per server copy and then reused.
 * This is a cache, not state: losing it only costs one more Gradium call.
 */
import type { CameraHintCode } from "@onsite/shared";
import type { Audio, GradiumClient } from "../partners/gradium";

/** The sentence spoken for each hint, when the caller has no text of its own. */
export const HINT_SENTENCES: Record<CameraHintCode, string> = {
  ok: "Good, hold still.",
  move_left: "Move left.",
  move_right: "Move right.",
  move_up: "Move up.",
  move_down: "Move down.",
  move_closer: "Move closer.",
  move_back: "Move back.",
  open_cover: "Open the cover.",
  too_dark: "Too dark. Turn on the flash.",
  reduce_glare: "There is glare. Change the angle.",
  hold_still: "Hold still.",
  remove_obstruction: "Something is in the way.",
  wrong_target: "This is not the right object.",
};

export const MAX_SPEECH_CHARS = 200;
const MAX_CACHED = 200;
const cache = new Map<string, Promise<Audio>>();

/** Speech for one short sentence. Throws when Gradium is not configured or fails. */
export function speak(gradium: GradiumClient, text: string, voiceId?: string): Promise<Audio> {
  const sentence = text.replace(/\s+/g, " ").trim().slice(0, MAX_SPEECH_CHARS);
  const key = `${voiceId ?? ""}|${sentence.toLowerCase()}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const pending = gradium.textToSpeech(sentence, voiceId ? { voiceId } : undefined);
  cache.set(key, pending);
  // A failure is not remembered, so the next request tries again.
  pending.catch(() => cache.delete(key));
  if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value as string);
  return pending;
}

/** For CameraHint.audioDataUrl. Never throws: without speech the hint is still shown as text. */
export async function speechDataUrl(gradium: GradiumClient, text: string): Promise<string | undefined> {
  try {
    const audio = await speak(gradium, text);
    return `data:${audio.mimeType};base64,${Buffer.from(audio.data).toString("base64")}`;
  } catch {
    return undefined;
  }
}

export function clearSpeechCache(): void {
  cache.clear();
}
