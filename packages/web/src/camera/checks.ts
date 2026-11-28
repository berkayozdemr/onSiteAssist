/**
 * Turns the raw numbers of the last few frames into one verdict: too dark, not sharp, moving, or fine.
 * A short history is used so one odd frame does not make the hint flicker.
 */
import type { OverlayShape } from "@onsite/shared";
import { laplacianVariance } from "./blur";
import { averageBrightness } from "./brightness";
import { frameSignature, signatureDifference, type GrayFrame } from "./frame";

export type CheckThresholds = {
  /** Below this average brightness (0 to 255) the frame is too dark. */
  minBrightness: number;
  /** Below this variance of the Laplacian the frame is not sharp. Tuned on a 240 pixel wide frame. */
  minSharpness: number;
  /** Above this change between two frames (0 to 255) the phone is moving. */
  maxMotion: number;
};

export const DEFAULT_THRESHOLDS: CheckThresholds = { minBrightness: 50, minSharpness: 45, maxMotion: 9 };

/** Plain surfaces have few edges even when in focus, so wide shots get a lower sharpness bar. */
export function thresholdsFor(shape: OverlayShape, overrides: Partial<CheckThresholds> = {}, strictness = 1): CheckThresholds {
  const lowDetail = shape === "wall_area" || shape === "frame";
  const base = { ...DEFAULT_THRESHOLDS, ...(lowDetail ? { minSharpness: 18 } : {}) };
  // A stricter setting asks for more light and sharpness and allows less movement. See PHOTO_STRICTNESS in @onsite/shared.
  const scaled = { minBrightness: base.minBrightness * strictness, minSharpness: base.minSharpness * strictness, maxMotion: base.maxMotion / strictness };
  return { ...scaled, ...overrides };
}

export type FrameMeasure = { brightness: number; sharpness: number; signature: Float32Array };

export function measureFrame(frame: GrayFrame): FrameMeasure {
  return { brightness: averageBrightness(frame), sharpness: laplacianVariance(frame), signature: frameSignature(frame) };
}

export type LocalCheck = {
  dark: boolean;
  blurry: boolean;
  moving: boolean;
  /** True when a full photo taken now would be bright and sharp enough. */
  ok: boolean;
  brightness: number;
  sharpness: number;
  motion: number;
};

const HISTORY = 3;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Keeps the last few measures and gives a steady verdict. One instance per open camera. */
export function createLocalChecker(thresholds: CheckThresholds) {
  const history: FrameMeasure[] = [];
  const motions: number[] = [];
  return {
    add(measure: FrameMeasure): LocalCheck {
      const previous = history[history.length - 1];
      motions.push(previous ? signatureDifference(previous.signature, measure.signature) : 0);
      history.push(measure);
      if (history.length > HISTORY) history.shift();
      if (motions.length > HISTORY) motions.shift();

      const brightness = median(history.map((m) => m.brightness));
      const sharpness = median(history.map((m) => m.sharpness));
      const motion = median(motions);
      const dark = brightness < thresholds.minBrightness;
      const moving = motion > thresholds.maxMotion;
      // In the dark the sharpness number is meaningless, so darkness is reported alone.
      const blurry = !dark && sharpness < thresholds.minSharpness;
      return { dark, blurry, moving, ok: !dark && !blurry && !moving, brightness, sharpness, motion };
    },
  };
}
