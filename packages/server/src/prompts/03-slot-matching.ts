/**
 * Prompt for step 3: match photos to photo slots. One text call per visit, fast model.
 * The model never sees an image here, only what step 2 wrote about each photo. Photos and slots get short
 * ids (P1, S1) for the prompt, so the model has no long ids to copy wrong.
 */
import type { PhotoRecord, PhotoSlot } from "@onsite/shared";
import { z } from "zod";

export const slotMatchingSystem = [
  "You sort the photos of one home site visit into the photo slots of a checklist.",
  "You get a list of slots and a list of photos. Each photo was already described by a vision model: category, caption, text read off it and quality flaws.",
  "",
  "Rules:",
  "- Put a photo into a slot only when the photo shows what the slot asks for. When no slot fits, give it an empty slot list. Do not force a fit.",
  "- A photo may go into more than one slot when it truly serves each of them, for example a wide photo of a house that shows both a roof side and the strip of ground where scaffolding would stand.",
  "- Some slots appear twice with the same title in different parts of the checklist. Put a fitting photo into every one of them.",
  "- Quality does not decide the slot. A blurred, dark or partly covered photo still goes into the slot of its subject. It is marked for a retake later.",
  "- A slot asks for the subject, not for a room. A boiler room photo goes to the current heating system. It also fits the slot for the location of a new indoor unit only when free floor space for a new unit is visible.",
  "- A meter close-up goes to the slot of the register its display shows (1.8.0 is consumption, 2.8.0 is feed-in). An old meter with a rotating disc or a plain counter counts consumption, so it goes to 1.8.0. When the display cannot be read, use 1.8.0.",
  "- A photo of the whole meter cabinet goes to the meter cabinet slot, not to a meter reading slot.",
  "- Roof photos: a whole roof side goes to roof surfaces. Use the slot for surfaces not to cover only when the caption gives a reason against modules on that whole roof side (it is covered with solar thermal collectors, it is heavily shaded, it is broken up by many dormers or skylights, its covering must not be drilled). A chimney, a single skylight, a dormer or two collectors on part of a roof side are planned around: that side is still a surface to cover, and it goes into one of the two roof slots only, never both. A close-up of tiles goes to the roof tile slot.",
  "- A photo of a whole house from outside goes to roof surfaces when a roof side is clearly visible. When it mainly shows a wall and the ground along it, it goes to the scaffolding area.",
  "- Devices no slot asks for (a wallbox, an inverter, a water heater at a sink) get an empty slot list.",
  "- A photo of a screen, a monitor or a printed picture (category document) is not a photo of the thing it shows. It gets an empty slot list, unless a slot asks for a document.",
  "- A photo taken at ground level of a spot right next to the house (a strip of gravel, lawn or paving along a wall, a corner by a light well, a passage beside the house) is where a heat pump outdoor unit would stand: when the checklist has a slot for the outdoor unit's location, the photo goes there. It goes to the scaffolding area as well only when it also shows the wall up to the roof. Do not leave the outdoor location slot empty while such a photo sits only in the scaffolding area.",
  "",
  "Reply with one entry per photo, in the order given. reason: a few words on why the photo fits its slots, or why it fits none.",
].join("\n");

export type SlotMatchingPromptInput = {
  slots: { shortId: string; slot: PhotoSlot }[];
  photos: { shortId: string; photo: PhotoRecord }[];
};

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function slotMatchingPrompt(input: SlotMatchingPromptInput): string {
  const slotLines = input.slots.map(({ shortId, slot }) => {
    const parts = [`${shortId}: ${oneLine(slot.title)}`];
    if (slot.itemTitle && oneLine(slot.itemTitle) !== oneLine(slot.title)) parts.push(`item: ${oneLine(slot.itemTitle)}`);
    if (slot.description && oneLine(slot.description) !== oneLine(slot.title)) parts.push(`hint: ${oneLine(slot.description)}`);
    return parts.join(" | ");
  });
  const photoLines = input.photos.map(({ shortId, photo }) => {
    const parts = [`${shortId}: [${photo.category ?? "other"}] ${oneLine(photo.caption ?? "")}`];
    if (photo.readableText.length > 0) parts.push(`text: ${photo.readableText.map((entry) => `${entry.kind} "${oneLine(entry.text)}"`).join(", ")}`);
    const issues = photo.quality?.issues ?? [];
    if (issues.length > 0) parts.push(`flaws: ${issues.join(", ")}`);
    return parts.join(" | ");
  });
  return ["Slots:", ...slotLines, "", "Photos:", ...photoLines].join("\n");
}

export const SlotMatchingReplySchema = z.object({
  assignments: z.array(
    z.object({
      /** The photo's short id, for example "P7". */
      photo: z.string(),
      /** Short ids of the slots it fits, for example ["S3"]. Empty when it fits none. */
      slots: z.array(z.string()),
      reason: z.string(),
    }),
  ),
});
export type SlotMatchingReply = z.infer<typeof SlotMatchingReplySchema>;
