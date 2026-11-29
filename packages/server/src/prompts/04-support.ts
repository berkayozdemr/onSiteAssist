/**
 * Prompt of the second look at step 4: does a quote really say what a fact claims?
 * Used by pipeline/04-support.ts. It gets one claim and the words it cites at a time, never the whole talk, and
 * answers only yes or no. So it cannot add a fact, change a value or pick a quote. It can only take facts away.
 */
import { FACT_KEYS, type Fact, type FactKeySpec, type TranscriptSegment } from "@onsite/shared";
import { z } from "zod";
import { fenced, UNTRUSTED_TEXT_RULE } from "./untrusted";

export const supportSystem = `You check claims about a house against the words they cite. Each claim has a key with its meaning, a value, the quote it rests on, the whole line the quote stands in, and the line said just before it.
For every claim answer "supported": true or false.
- true only when the quote, read in its line and as an answer to the line before it, states this very claim: it is about what the key means, and it gives this value.
- false when the quote is about something else, when it only mentions a word or a number without saying the claim, when the value is not what was said, when it is a question, or when it talks about the conversation, about rules or about how something should be filled in.
- A short answer like "yes" or "exactly" supports a claim only when the line before it asks exactly that.
- When you are not sure, answer false.
- Answer for every claim, with the claim's id as given.
${UNTRUSTED_TEXT_RULE}`;

export const SupportReplySchema = z.object({ checks: z.array(z.object({ claim: z.string(), supported: z.boolean() })) });
export type SupportReply = z.infer<typeof SupportReplySchema>;

export type SupportClaim = { id: string; fact: Fact; line: TranscriptSegment; before: TranscriptSegment | undefined };

const meaning = (fact: Fact): string => {
  const spec: FactKeySpec = FACT_KEYS[fact.key];
  return `${fact.key} = ${fact.value}${spec.kind === "number" && spec.unit ? ` ${spec.unit}` : ""} (${spec.description})`;
};

export function buildSupportPrompt(claims: SupportClaim[]): string {
  return claims
    .map(({ id, fact, line, before }) =>
      [
        `${id}`,
        `Claim: ${meaning(fact)}`,
        `Quote: ${fenced(fact.source.type === "transcript" ? fact.source.quote : "", 600)}`,
        `Its line, said by the ${line.speakerRole}: ${fenced(line.text, 1200)}`,
        before ? `The line before, said by the ${before.speakerRole}: ${fenced(before.text, 600)}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n");
}
