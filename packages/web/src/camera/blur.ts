import type { GrayFrame } from "./frame";

/**
 * Edge sharpness as the variance of the Laplacian. Each pixel is compared with its four neighbours; a sharp
 * picture has many strong differences, so the values spread widely. A blurred or shaken picture gives a low number.
 * The number depends on the frame size and on how much detail the subject has, so the threshold is a setting.
 */
export function laplacianVariance(frame: GrayFrame): number {
  const { width, height, luma } = frame;
  if (width < 3 || height < 3) return 0;
  let sum = 0;
  let sumOfSquares = 0;
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const i = row + x;
      const value = (luma[i - 1] ?? 0) + (luma[i + 1] ?? 0) + (luma[i - width] ?? 0) + (luma[i + width] ?? 0) - 4 * (luma[i] ?? 0);
      sum += value;
      sumOfSquares += value * value;
    }
  }
  const count = (width - 2) * (height - 2);
  const mean = sum / count;
  return sumOfSquares / count - mean * mean;
}
