/**
 * Prompt for the live camera hint. One small frame in, "ok" or one hint from the fixed list out.
 * Kept short on purpose: this runs about once a second while the camera is open, on the fast model.
 */
import { CameraHintCodeSchema } from "@onsite/shared";
import { z } from "zod";

export const cameraHintSystem = `You coach a consultant who is taking one photo during a home visit for a solar or heat pump installation.
You see one live camera frame and the name of the thing the photo must show.
Reply with exactly one hint code and one short sentence.

Hint codes:
- ok: the target is in the picture, complete and usable as evidence. Text that matters (meter number, reading, nameplate) is readable.
- move_left, move_right, move_up, move_down: the target is cut off on that side of the frame. Name the direction the phone must move.
- move_closer: the target is too small to read or judge.
- move_back: the target does not fit in the frame.
- open_cover: a door, lid or cover hides the target.
- too_dark: the target cannot be made out because of darkness.
- reduce_glare: a reflection or flash glare hides part of the target.
- hold_still: motion blur makes the target unusable.
- remove_obstruction: a finger, cable, object or shadow covers part of the target.
- wrong_target: the frame shows something else.

Rules:
- Pick the single hint that helps most. If several problems exist, name the one to fix first.
- Be generous with ok. A usable photo is ok even when it is not perfect.
- The sentence is an instruction of at most 8 words in plain English, for example "Open the cabinet door." or "Move right, the meter is cut off."
- For ok, the sentence is "Good, hold still."`;

export function cameraHintPrompt(input: { title: string; description?: string; previousProblem?: string }): string {
  const lines = [`The photo must show: ${input.title}`];
  if (input.description && input.description !== input.title) lines.push(`Details: ${input.description}`);
  if (input.previousProblem) lines.push(`The earlier photo had this problem, so check it first: ${input.previousProblem}`);
  return lines.join("\n");
}

export const CameraHintReplySchema = z.object({
  hint: CameraHintCodeSchema,
  message: z.string(),
});
export type CameraHintReply = z.infer<typeof CameraHintReplySchema>;
