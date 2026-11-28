import type { GrayFrame } from "./frame";

/** Average pixel brightness, 0 (black) to 255 (white). */
export function averageBrightness(frame: GrayFrame): number {
  let sum = 0;
  for (let i = 0; i < frame.luma.length; i++) sum += frame.luma[i] ?? 0;
  return frame.luma.length === 0 ? 0 : sum / frame.luma.length;
}
