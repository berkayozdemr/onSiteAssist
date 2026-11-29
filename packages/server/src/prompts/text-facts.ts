/**
 * Prompt that turns one short piece of text into facts: a homeowner's SMS reply or a consultant's voice note.
 * Used by outreach/textFacts.ts. It is the small sibling of the step 4 transcript prompt: same vocabulary,
 * same rule that every fact carries an exact quote.
 */
import { factVocabularyForPrompt } from "@onsite/shared";
import { fenced, UNTRUSTED_TEXT_RULE } from "./untrusted";
import { z } from "zod";

export const textFactsSystem = `You extract facts about a house from one short message. The message is either a homeowner's SMS reply to a question, or a voice note spoken by an energy consultant on site.
Rules:
- Only use the fact keys listed. If nothing in the message fits a key, return an empty list.
- Write values exactly as the key demands: yes or no, one of the listed values, a plain number in the key's unit, or short English text.
- Convert units when needed (71 cm stays 71, 1.85 m as a height in cm is 185).
- "quote" must be copied character by character from the message. It is the shortest part of the message that supports the fact. For a one-word reply the quote is the whole reply.
- Use the question or checklist item, when given, only to understand what the message is about. Never take a fact from the question itself.
- certainty: "measured" when the speaker measured or read the value off a device, "stated" when they say it as a fact, "guessed" when they are unsure ("about", "I think", "maybe").
- confidence: 0 to 1, how sure you are that the fact is what the message says.
- Never invent a fact that the message does not state.
${UNTRUSTED_TEXT_RULE}`;

export const TextFactsReplySchema = z.object({
  facts: z.array(
    z.object({
      key: z.string(),
      value: z.string(),
      quote: z.string(),
      certainty: z.enum(["measured", "stated", "guessed"]),
      confidence: z.number(),
    }),
  ),
});
export type TextFactsReply = z.infer<typeof TextFactsReplySchema>;

export type TextFactsContext = { question?: string; itemTitle?: string; itemDescription?: string; options?: string[] };

export function textFactsPrompt(input: { text: string; speaker: "homeowner" | "consultant"; context?: TextFactsContext }): string {
  const context = input.context ?? {};
  return [
    `Fact keys:\n${factVocabularyForPrompt()}`,
    context.question ? `Question that was asked: ${context.question}` : "",
    context.itemTitle ? `Checklist item it belongs to: ${context.itemTitle}` : "",
    context.itemDescription ? `Item description: ${context.itemDescription}` : "",
    context.options?.length ? `Possible answers of the item: ${context.options.join(" | ")}` : "",
    `Message from the ${input.speaker}:\n${fenced(input.text)}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
