/**
 * Checks a photo the homeowner sent against the photo slot it was asked for, before it is accepted.
 * One Gemini call on the fast model per photo. When Gemini cannot be reached the photo is accepted as it is:
 * the pipeline's own photo step still judges it, and the homeowner is never stuck because of us.
 */
import type { ImagePart } from "@onsite/shared";
import { HomeownerPhotoCheckReplySchema, homeownerPhotoCheckPrompt, homeownerPhotoCheckSystem } from "../prompts/homeowner-photo-check";
import type { Deps } from "./textFacts";

export type PhotoVerdict = { usable: true } | { usable: false; problem: string; guidance: string };

/** After this many photos that were not good enough, the next one is passed on to the consultant as it is. */
/** As shipped. The number in use follows the photo quality setting (PHOTO_STRICTNESS in @onsite/shared). */
export const MAX_PHOTO_ATTEMPTS = 3;

const FALLBACK_GUIDANCE = "This photo does not quite show what we need yet. Please make sure the whole object is in the picture, with good light and no blur.";

const clean = (text: string, max: number) => text.replace(/\s+/g, " ").trim().slice(0, max);

export async function checkHomeownerPhoto(
  deps: Deps,
  input: { visitId: string; itemTitle: string; slot: ImagePart; image: { mimeType: string; data: Uint8Array }; lastProblem?: string | null },
): Promise<PhotoVerdict> {
  try {
    const { data } = await deps.partners.gemini.generateJson({
      tier: "fast",
      system: homeownerPhotoCheckSystem,
      prompt: homeownerPhotoCheckPrompt({ slotTitle: input.slot.title, slotDescription: input.slot.description ?? "", itemTitle: input.itemTitle, lastProblem: input.lastProblem }),
      images: [input.image],
      schema: HomeownerPhotoCheckReplySchema,
      visitId: input.visitId,
      step: "outreach",
      thinkingBudget: 0,
    });
    if (data.usable) return { usable: true };
    const guidance = clean(data.guidance, 400);
    return {
      usable: false,
      problem: clean(data.problem, 160) || "Not usable",
      // A text with its own link is not passed on. The link is ours to add.
      guidance: guidance.length >= 10 && !/https?:\/\//i.test(guidance) ? guidance : FALLBACK_GUIDANCE,
    };
  } catch (error) {
    console.warn(`The homeowner photo of visit ${input.visitId} was not checked and is accepted as it is: ${error instanceof Error ? error.message : error}`);
    return { usable: true };
  }
}
