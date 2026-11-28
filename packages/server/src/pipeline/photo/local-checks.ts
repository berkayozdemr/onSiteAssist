/**
 * Cheap checks that run on our own server before and beside the Gemini call of step 2. No tokens.
 *   - Shrinks the photo to about 1024 px, which is what Gemini gets.
 *   - Scores sharpness and brightness, as a second opinion on the model's blur and dark verdict.
 *   - Computes a small fingerprint to find near-duplicate photos, so they are analysed once.
 */
import sharp from "sharp";

/** Longest side of the image sent to Gemini. Enough to read a meter display, about a quarter of the tokens of a phone photo. */
export const VISION_MAX_SIDE_PX = 1024;
const VISION_JPEG_QUALITY = 80;
const CHECK_SIDE_PX = 256;

export type PreparedImage = {
  /** The shrunk JPEG for Gemini. */
  image: { mimeType: "image/jpeg"; data: Uint8Array };
  width: number;
  height: number;
  /** Variance of the Laplacian on a 256 px grey copy. Low means few sharp edges. */
  sharpness: number;
  /** Mean brightness from 0 (black) to 255 (white). */
  brightness: number;
  /** 64-bit difference hash as 16 hex characters. */
  fingerprint: string;
};

export async function prepareImage(data: Uint8Array): Promise<PreparedImage> {
  // rotate() with no argument applies the camera's orientation tag, so portrait photos arrive upright.
  const upright = sharp(data, { failOn: "none" }).rotate();
  const shrunk = await upright
    .clone()
    .resize({ width: VISION_MAX_SIDE_PX, height: VISION_MAX_SIDE_PX, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: VISION_JPEG_QUALITY, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });

  const grey = await upright.clone().resize({ width: CHECK_SIDE_PX, height: CHECK_SIDE_PX, fit: "inside" }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const tiny = await upright.clone().resize(9, 8, { fit: "fill" }).greyscale().raw().toBuffer();

  return {
    image: { mimeType: "image/jpeg", data: new Uint8Array(shrunk.data) },
    width: shrunk.info.width,
    height: shrunk.info.height,
    sharpness: laplacianVariance(grey.data, grey.info.width, grey.info.height),
    brightness: mean(grey.data),
    fingerprint: differenceHash(tiny),
  };
}

function mean(pixels: Uint8Array): number {
  if (pixels.length === 0) return 0;
  let sum = 0;
  for (const value of pixels) sum += value;
  return sum / pixels.length;
}

/** Variance of the 4-neighbour Laplacian. Exported for tests. */
export function laplacianVariance(pixels: Uint8Array, width: number, height: number): number {
  if (width < 3 || height < 3) return 0;
  let sum = 0;
  let sumSquares = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const value = (pixels[i - 1] ?? 0) + (pixels[i + 1] ?? 0) + (pixels[i - width] ?? 0) + (pixels[i + width] ?? 0) - 4 * (pixels[i] ?? 0);
      sum += value;
      sumSquares += value * value;
      count += 1;
    }
  }
  const average = sum / count;
  return sumSquares / count - average * average;
}

/** Difference hash of a 9 x 8 grey image: one bit per pixel, set when it is brighter than its right neighbour. */
export function differenceHash(pixels: Uint8Array): string {
  let hex = "";
  for (let y = 0; y < 8; y += 1) {
    let byte = 0;
    for (let x = 0; x < 8; x += 1) {
      const left = pixels[y * 9 + x] ?? 0;
      const right = pixels[y * 9 + x + 1] ?? 0;
      byte = (byte << 1) | (left > right ? 1 : 0);
    }
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

/** Number of differing bits between two fingerprints. */
export function fingerprintDistance(a: string, b: string): number {
  let distance = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 2) {
    let diff = parseInt(a.slice(i, i + 2), 16) ^ parseInt(b.slice(i, i + 2), 16);
    while (diff) {
      distance += diff & 1;
      diff >>= 1;
    }
  }
  return distance;
}

/** Two photos count as near-duplicates at or below this distance (out of 64 bits). */
export const NEAR_DUPLICATE_MAX_DISTANCE = 3;
