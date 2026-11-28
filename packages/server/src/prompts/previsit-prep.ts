/**
 * Prompt for the pre-visit prep: the open checklist entries in, the few a homeowner can give alone before the
 * visit out, each with the message that asks for it. Used by outreach/previsit.ts.
 */
import { z } from "zod";

export const previsitPrepSystem = (max: number) => `You prepare a site visit for a solar or heat pump project. Before the visit, an assistant asks the homeowner on WhatsApp for the things they can give alone, so the consultant's visit is shorter and nothing has to be fetched in a second visit. You get the entries of the consultant's checklist, numbered. Each is either a photo to take or a question to answer.

Pick the entries a homeowner can reliably give alone, at home, with a phone:
- photos of things that are easy and safe to reach: the open meter cabinet, the electricity meter with its number and reading, the service connection box, the heating system and its nameplate, a place where a unit could stand;
- simple facts about themselves and the house that they know or can read off a bill or a letter: who owns the house, the kind of building, an existing solar system, how hot water is made, a date of birth, a meter number, when the project should happen.

Never pick an entry that needs:
- expert judgment or a decision of the consultant (whether something must be replaced, which tariff module or connection type to use, whether scaffolding is possible);
- measuring, tools, or naming a technical type (roof pitch, tile type, dimensions, distances);
- climbing on a roof or a ladder, or opening anything sealed;
- a signature, a power of attorney or another document, or a check of the consultant's own work.
When in doubt, leave it out: a wrong answer costs more than an open one.

Pick at most ${max}, the most useful first: photos of the electrical installation and the heating first, then the facts. Never pick two entries that ask for the same thing.

For each pick, write the message that asks for it:
- Plain, friendly English that a non-expert understands. No jargon, no abbreviations, no emojis.
- Exactly one question or one request. At most 240 characters.
- No greeting, no link, no phone number, no signature. The greeting and, for a photo, a link to a guided camera are added automatically.
- For a photo, say exactly what should be visible, and where such a thing usually is in a house.
- For a question, name the possible answers when they are given, so the homeowner can pick one.

Reply with the number of each picked entry and its message, in the order they should be asked.`;

export const PrevisitPrepReplySchema = z.object({ picks: z.array(z.object({ number: z.number(), message: z.string() })) });

export function previsitPrepPrompt(
  entries: { kind: "photo" | "text"; itemTitle: string; itemDescription: string; slotTitle: string | null; slotDescription: string | null; options: string[] }[],
): string {
  return entries
    .map((entry, index) =>
      [
        `Entry ${index + 1}: ${entry.kind === "photo" ? "a photo" : "a question"}`,
        `Checklist item: ${entry.itemTitle}`,
        entry.itemDescription ? `Item description: ${entry.itemDescription}` : "",
        entry.slotTitle ? `Photo wanted: ${entry.slotTitle}` : "",
        entry.slotDescription ? `Photo description: ${entry.slotDescription}` : "",
        entry.options.length ? `Possible answers: ${entry.options.join(" | ")}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n");
}
