/** For previsit.test.ts: a Gemini that picks prep questions by their wording and answers the bot's other prompts. */
import type { GenerateJsonRequest } from "../partners/gemini";

type Gemini = (request: GenerateJsonRequest<unknown>) => unknown;

/**
 * `titles` are the photo slots or questions to pick, by the wording on the checklist, in the order to ask them.
 * The entry numbers are read from the prompt, as the real model would.
 */
export function prepare(titles: string[], replies: { check?: () => unknown; chat?: () => unknown } = {}): { gemini: Gemini } {
  const gemini: Gemini = (request) => {
    if (request.images?.length) return (replies.check ?? (() => ({ usable: true, problem: "", guidance: "" })))();
    if (request.system?.includes("You prepare a site visit")) {
      const entries = request.prompt.split("\n\n");
      return {
        picks: titles.map((title) => {
          const index = entries.findIndex((entry) => entry.split("\n").some((line) => line === `Photo wanted: ${title}` || (line === `Checklist item: ${title}` && entry.includes(": a question"))));
          if (index < 0) throw new Error(`"${title}" is not among the entries offered to the model.`);
          return { number: index + 1, message: `Please tell us about: ${title}` };
        }),
      };
    }
    if (request.system?.includes("WhatsApp assistant")) return (replies.chat ?? (() => ({ intent: "answer", reply: "Thank you." })))();
    // The spoken answer prompt: a text item takes the words as they are, an item with options is matched by code.
    if (request.system?.includes("spoke its answer")) {
      if (request.prompt.includes("15 March 1962")) return { answered: true, options: [], text: "15.03.1962" };
      throw new Error("no model for this answer");
    }
    return { facts: [] };
  };
  return { gemini };
}
