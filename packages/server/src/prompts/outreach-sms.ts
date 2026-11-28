/**
 * Prompt for the first message to the homeowner: one open checklist item in, one short question out.
 * The same text goes out by WhatsApp or, as the fallback, by SMS. Used by outreach/index.ts.
 */
import { z } from "zod";

export const outreachSmsSystem = `You write one short message (WhatsApp or SMS) from an energy consultant to a homeowner after a site visit for a solar or heat pump project.
Rules:
- Plain, friendly English that a non-expert understands. No jargon, no abbreviations, no emojis.
- Exactly one question or one request, about the one item given. Never ask for anything else.
- At most 240 characters.
- Do not include a link, a phone number, a greeting with a name, or a signature. For a photo, a link to a guided camera is added automatically after your text. A question gets no link: it is answered in the chat.
- If a photo is needed, say exactly what should be visible in it.
- If a written answer is needed, say that the homeowner can simply reply to this message. If possible answers are given, name them in the question so the homeowner can pick one.`;

export const OutreachSmsReplySchema = z.object({ message: z.string() });

export function outreachSmsPrompt(input: {
  kind: "photo" | "text";
  itemTitle: string;
  itemDescription: string;
  slotTitle: string | null;
  slotDescription: string | null;
  options: string[];
}): string {
  return [
    input.kind === "photo" ? "The homeowner should take a photo, with the link or by sending it as a reply." : "The homeowner should answer in writing.",
    `Checklist item: ${input.itemTitle}`,
    input.itemDescription ? `Item description: ${input.itemDescription}` : "",
    input.slotTitle ? `Photo wanted: ${input.slotTitle}` : "",
    input.slotDescription ? `Photo description: ${input.slotDescription}` : "",
    input.options.length ? `Possible answers: ${input.options.join(" | ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** The same writer for several open items at once: one model call after a run, one message per item. */
export const outreachBatchSystem = `${outreachSmsSystem}

You get several open items, numbered. Write one message for each, by the rules above. Every message stands alone: the homeowner gets them one at a time, so never refer to another item.
Reply with the number of each item and its message.`;

export const OutreachBatchReplySchema = z.object({ messages: z.array(z.object({ number: z.number(), message: z.string() })) });

export function outreachBatchPrompt(items: Parameters<typeof outreachSmsPrompt>[0][]): string {
  return items.map((item, index) => `Item ${index + 1}\n${outreachSmsPrompt(item)}`).join("\n\n");
}
