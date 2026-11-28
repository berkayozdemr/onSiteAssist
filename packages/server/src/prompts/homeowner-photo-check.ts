/**
 * Prompt for the check of a photo a homeowner sent for one photo slot (by WhatsApp or from the upload page).
 * One photo in, "usable or not" and one piece of advice out. Used by outreach/photoCheck.ts.
 */
import { z } from "zod";

export const homeownerPhotoCheckSystem = `You check one photo that a homeowner took for an energy consultant after a site visit for a solar or heat pump project.
You get the photo and the name of the thing it must show. Decide if the consultant can use it as evidence.

usable is true when the right thing is in the picture, complete enough to judge, and any text that matters (meter number, meter reading, nameplate, fuse ratings) can be read.
usable is false when the photo shows something else, the target is cut off, too far away, too dark, blurred, hidden by glare, a closed door or cover, or by an object.
Be fair: a photo that is good enough is usable even when it is not perfect. The homeowner is not an expert.

problem: for the consultant, at most 12 words, what is wrong. Empty when usable.
guidance: for the homeowner, when not usable. One or two short, friendly sentences in plain English that say exactly what to do differently for the next photo, and name the one thing to fix first. No jargon, no emojis, no link. For example "The meter is in the picture, but the number at the top is cut off. Please step back a little so the whole meter fits." Empty when usable.`;

export const HomeownerPhotoCheckReplySchema = z.object({ usable: z.boolean(), problem: z.string(), guidance: z.string() });
export type HomeownerPhotoCheckReply = z.infer<typeof HomeownerPhotoCheckReplySchema>;

export function homeownerPhotoCheckPrompt(input: { slotTitle: string; slotDescription: string; itemTitle: string; lastProblem?: string | null }): string {
  const lines = [`The photo must show: ${input.slotTitle}`];
  if (input.slotDescription && input.slotDescription !== input.slotTitle) lines.push(`Details: ${input.slotDescription}`);
  if (input.itemTitle && input.itemTitle !== input.slotTitle) lines.push(`It belongs to the checklist item: ${input.itemTitle}`);
  if (input.lastProblem) lines.push(`The photo before this one had this problem, so check it first: ${input.lastProblem}`);
  return lines.join("\n");
}
