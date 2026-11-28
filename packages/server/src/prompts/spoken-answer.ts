/**
 * Prompt that maps what the consultant said about one checklist item to that item's answer: which option of a
 * Radio or Checkbox item, or the text of a Freetext item. Used by voice/spokenAnswer.ts.
 */
import { z } from "zod";

export const spokenAnswerSystem = `An energy consultant on a site visit tapped one checklist item and spoke its answer. You get the item and the words that were heard. Decide what the consultant answered.
Rules:
- The words come from speech recognition: no punctuation, numbers may be spelled out, a word may be slightly misheard. Read them generously.
- For an item with options, return the numbers of the options the consultant chose. A single-choice item gets exactly one number. Choose by meaning, not by exact wording: "yeah they do" picks "Yes", "it's an oil boiler" picks "Oil".
- For a text item, return the answer as one clean sentence or value in "text": fix capitalisation and punctuation, write numbers as digits, drop filler words. Do not add anything that was not said.
- If the words do not answer this item, or you cannot tell which option is meant, set "answered" to false. Never guess.`;

export const SpokenAnswerReplySchema = z.object({
  answered: z.boolean(),
  /** Numbers of the chosen options, starting at 1. Empty for a text item. */
  options: z.array(z.number()),
  /** The answer of a text item. Empty for an item with options. */
  text: z.string(),
});
export type SpokenAnswerReply = z.infer<typeof SpokenAnswerReplySchema>;

export function spokenAnswerPrompt(input: { type: "Radio" | "Checkbox" | "Freetext"; title: string; description: string; options: string[]; heard: string; by?: "consultant" | "homeowner" }): string {
  const kind = input.type === "Radio" ? "single choice" : input.type === "Checkbox" ? "multiple choice" : "text";
  return [
    `Item (${kind}): ${input.title}`,
    input.description ? `Description: ${input.description}` : "",
    input.options.length ? `Options:\n${input.options.map((option, index) => `${index + 1}. ${option}`).join("\n")}` : "",
    input.by === "homeowner" ? "These words were not spoken by the consultant. The homeowner wrote them in reply to a question about this item. Take only what the homeowner clearly states." : "",
    `Heard:\n"""${input.heard}"""`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
