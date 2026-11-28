/**
 * Decides when a frame goes to Gemini, and sends it. The rules keep the request count low:
 *   - only when the on-phone checks pass (a dark or blurred frame teaches Gemini nothing),
 *   - only when the picture has changed since the last frame that was sent,
 *   - one request at a time, and at most one every 1.5 seconds,
 *   - never more than a fixed number per opened camera,
 *   - and with a growing pause after a failure, so a server without Gemini is not hammered.
 */
import { CameraHintSchema, type CameraHint, type CameraHintCode } from "@onsite/shared";
import { api } from "../api";
import { signatureDifference } from "./frame";

export type HintPolicy = {
  minIntervalMs: number;
  /** Signature difference (0 to 255) from the last sent frame that counts as a new picture. */
  minChange: number;
  maxRequestsPerSession: number;
};

export const DEFAULT_HINT_POLICY: HintPolicy = { minIntervalMs: 1500, minChange: 5, maxRequestsPerSession: 150 };

export type HintGateInput = { now: number; localOk: boolean; signature: Float32Array };

/** The pure "may I send now" logic, separate from the network so it can be tested. */
export function createHintGate(policy: HintPolicy = DEFAULT_HINT_POLICY) {
  let inFlight = false;
  let lastSentAt = -Infinity;
  let lastSignature: Float32Array | null = null;
  let sent = 0;
  let failures = 0;
  let blockedUntil = -Infinity;
  return {
    shouldSend({ now, localOk, signature }: HintGateInput): boolean {
      if (!localOk || inFlight || sent >= policy.maxRequestsPerSession) return false;
      if (now < blockedUntil || now - lastSentAt < policy.minIntervalMs) return false;
      return lastSignature === null || signatureDifference(lastSignature, signature) >= policy.minChange;
    },
    started(now: number, signature: Float32Array) {
      inFlight = true;
      lastSentAt = now;
      lastSignature = signature;
      sent++;
    },
    succeeded() {
      inFlight = false;
      failures = 0;
    },
    failed(now: number) {
      inFlight = false;
      failures++;
      // 3, 6, 12, 24, then 30 seconds. The same frame may be tried again afterwards.
      blockedUntil = now + Math.min(30_000, 1500 * 2 ** failures);
      lastSignature = null;
    },
    exhausted: () => sent >= policy.maxRequestsPerSession,
    sentCount: () => sent,
  };
}

export type HintTarget = { visitId: string; itemId: string; partId: string; title: string; description?: string; problem?: string };

export async function requestHint(
  target: HintTarget,
  frame: Blob,
  options: { speak: boolean; lastHint: CameraHintCode | null; signal?: AbortSignal },
): Promise<CameraHint> {
  const form = new FormData();
  form.set("frame", frame, "frame.jpg");
  form.set("visitId", target.visitId);
  form.set("itemId", target.itemId);
  form.set("partId", target.partId);
  form.set("title", target.title);
  if (target.description) form.set("description", target.description);
  if (target.problem) form.set("previousProblem", target.problem);
  if (options.lastHint) form.set("lastHint", options.lastHint);
  form.set("speak", String(options.speak));
  return api("/api/camera/hint", CameraHintSchema, { method: "POST", body: form, signal: options.signal });
}
