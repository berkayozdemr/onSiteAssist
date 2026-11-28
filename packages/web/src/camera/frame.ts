/**
 * The small grayscale copy of a camera frame that all on-phone checks work on.
 * Pure functions over plain arrays, so they run the same in the browser and in tests.
 */

export type GrayFrame = {
  width: number;
  height: number;
  /** One brightness value from 0 (black) to 255 (white) per pixel, row by row. */
  luma: Uint8Array;
};

/** Converts RGBA pixels (as from canvas getImageData) to brightness values. */
export function toGray(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): GrayFrame {
  const luma = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < luma.length; i++, p += 4) {
    // Rec. 601 weights in integer maths.
    luma[i] = ((rgba[p] ?? 0) * 77 + (rgba[p + 1] ?? 0) * 150 + (rgba[p + 2] ?? 0) * 29) >> 8;
  }
  return { width, height, luma };
}

export const SIGNATURE_COLUMNS = 16;
export const SIGNATURE_ROWS = 12;

/**
 * A 16 by 12 grid of average brightness. Two signatures are compared to tell whether the picture has changed,
 * both for the "hold still" hint and to avoid sending the same frame to Gemini twice.
 */
export function frameSignature(frame: GrayFrame): Float32Array {
  const signature = new Float32Array(SIGNATURE_COLUMNS * SIGNATURE_ROWS);
  const counts = new Uint32Array(signature.length);
  for (let y = 0; y < frame.height; y++) {
    const row = Math.min(SIGNATURE_ROWS - 1, Math.floor((y * SIGNATURE_ROWS) / frame.height));
    for (let x = 0; x < frame.width; x++) {
      const cell = row * SIGNATURE_COLUMNS + Math.min(SIGNATURE_COLUMNS - 1, Math.floor((x * SIGNATURE_COLUMNS) / frame.width));
      signature[cell] = (signature[cell] ?? 0) + (frame.luma[y * frame.width + x] ?? 0);
      counts[cell] = (counts[cell] ?? 0) + 1;
    }
  }
  for (let i = 0; i < signature.length; i++) signature[i] = (signature[i] ?? 0) / Math.max(1, counts[i] ?? 1);
  return signature;
}

/** Average brightness difference per grid cell, 0 to 255. 0 means the same picture. */
export function signatureDifference(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  return sum / Math.max(1, a.length);
}
