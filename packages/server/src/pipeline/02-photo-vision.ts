/**
 * Step 2: look at each photo. One Gemini vision call per photo (fast model), in parallel.
 * The reply has a fixed JSON schema: category, caption, quality, facts from the fixed vocabulary and any
 * readable text. A cheap local check scores sharpness and finds near-duplicates. Results are cached by file
 * hash, so the same photo is never analysed twice. Photos are shrunk to about 1024 px before sending.
 */
import type { PhotoRecord } from "@onsite/shared";
import { NotImplementedError } from "../errors";
import type { PhotoAnalysis, RunContext } from "./types";

/** Analyse one photo. `photo` is the stored record with the step 2 fields still null. */
export async function analyzePhoto(_ctx: RunContext, _photo: PhotoRecord): Promise<PhotoAnalysis> {
  throw new NotImplementedError("pipeline/02-photo-vision.analyzePhoto");
}

/** Analyse many photos within the concurrency cap, emitting step_progress after each one. */
export async function analyzePhotos(_ctx: RunContext, _photos: PhotoRecord[]): Promise<PhotoAnalysis[]> {
  throw new NotImplementedError("pipeline/02-photo-vision.analyzePhotos");
}
