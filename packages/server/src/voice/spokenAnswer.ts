/**
 * Turns what the consultant said about one item into that item's answer.
 * Owner: partners thread.
 *
 * The consultant taps "Say it" on an item and speaks instead of tapping an option or typing. That is a human
 * answer given by voice, so it is stored the same way as a tapped one: a new answer version with source
 * "human" (visits/view.ts, applyHumanEdit), which later pipeline runs never overwrite.
 *
 * Why this does not go through facts alone: a fact needs a key from the fixed vocabulary, and many checklist
 * items have no key of their own. Without this step a correctly heard answer for such an item changed nothing.
 * The facts of the note are still stored (outreach/textFacts.ts) and are shown as the answer's evidence.
 *
 * Gemini decides which option was meant. Code checks that the option exists and that a single-choice item gets
 * exactly one. Without Gemini, code still handles the plain cases: the option's own wording, or yes and no.
 *
 * A homeowner's reply to a question about one item (outreach/index.ts) goes the same way, with two differences:
 * it never replaces an answer the consultant gave, and without Gemini a text item is left alone, because a
 * reply like "I'll look tonight" is not an answer.
 */
import { answerKey, type Answer, type ChecklistItem, type HumanEdit } from "@onsite/shared";
import type { Deps } from "../outreach/textFacts";
import { applyHumanEdit } from "../visits/view";
import { spokenAnswerPrompt, spokenAnswerSystem, SpokenAnswerReplySchema } from "../prompts/spoken-answer";

type AnswerableItem = Extract<ChecklistItem, { type: "Radio" | "Checkbox" | "Freetext" }>;

export function isSpeakable(item: ChecklistItem | undefined): item is AnswerableItem {
  return item?.type === "Radio" || item?.type === "Checkbox" || item?.type === "Freetext";
}

/** Lower case, letters and digits only, single spaces. Speech recognition gives no reliable punctuation. */
const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const YES = new Set(["yes", "yeah", "yep", "yup", "correct", "right", "ja"]);
const NO = new Set(["no", "nope", "nein"]);

/**
 * The options named in the words, without a model: an option whose whole wording was spoken, or yes / no for
 * an item that has such an option. An option that is part of a longer spoken option does not count twice
 * ("oil" inside "oil and gas").
 */
export function optionsNamed(optionTexts: string[], heard: string): number[] {
  const spoken = ` ${plain(heard)} `;
  const named = optionTexts
    .map((text, index) => ({ index, text: plain(text) }))
    .filter((option) => option.text && spoken.includes(` ${option.text} `));
  const longestFirst = named.filter((option) => !named.some((other) => other !== option && other.text.includes(option.text) && other.text !== option.text));
  if (longestFirst.length > 0) return longestFirst.map((option) => option.index);

  const words = spoken.trim().split(" ");
  const saysYes = words.some((word) => YES.has(word));
  const saysNo = words.some((word) => NO.has(word));
  if (saysYes === saysNo) return [];
  const wanted = saysYes ? "yes" : "no";
  return optionTexts.flatMap((text, index) => (plain(text) === wanted ? [index] : []));
}

/** The edit the spoken words stand for, or null when they do not clearly answer the item. */
export async function resolveSpokenAnswer(
  deps: Deps,
  input: { visitId: string; item: AnswerableItem; heard: string; by?: "consultant" | "homeowner" },
): Promise<HumanEdit | null> {
  const { item, heard } = input;
  const by = input.by ?? "consultant";
  const options = item.type === "Freetext" ? [] : item.parts;

  let chosen: number[] | null = null;
  let text = "";
  let modelFailed = false;
  try {
    const { data } = await deps.partners.gemini.generateJson({
      tier: "fast",
      system: spokenAnswerSystem,
      prompt: spokenAnswerPrompt({ type: item.type, title: item.title, description: item.description, options: options.map((part) => part.text), heard, by }),
      schema: SpokenAnswerReplySchema,
      visitId: input.visitId,
      step: "transcript",
    });
    if (!data.answered) return null;
    // The model counts from 1. Numbers that are not options of this item are dropped.
    chosen = [...new Set(data.options.map((number) => number - 1))].filter((index) => Number.isInteger(index) && index >= 0 && index < options.length);
    text = data.text.trim();
  } catch (error) {
    modelFailed = true;
    console.warn(`Spoken answer for item ${item.id} is matched without Gemini: ${error instanceof Error ? error.message : error}`);
  }

  if (item.type === "Freetext") {
    // Without the model the words are kept as they were heard. That is still the consultant's answer.
    if (modelFailed && by === "homeowner") return null;
    const answer = text || heard.trim();
    return answer ? { type: "Freetext", text: answer } : null;
  }

  chosen ??= optionsNamed(options.map((part) => part.text), heard);
  const partIds = chosen.flatMap((index) => options[index]?.id ?? []);
  if (item.type === "Radio") return partIds.length === 1 && partIds[0] ? { type: "Radio", partId: partIds[0] } : null;
  return partIds.length > 0 ? { type: "Checkbox", partIds } : null;
}

/** The answer in words, for a confirmation. */
export function answerText(answer: Answer): string {
  if (answer.type === "Radio") return answer.value?.text ?? "";
  if (answer.type === "Checkbox") return answer.value?.texts.join(", ") ?? "";
  if (answer.type === "Freetext") return answer.value?.text ?? "";
  return "";
}

/** How the note of an answer the homeowner gave starts. recordReply in outreach/index.ts writes it. */
export const HOMEOWNER_NOTE = "Answered by the homeowner";

/**
 * Stores the edit as the item's next answer version. The note says who gave it and in which words, and the
 * facts taken from the same words are its evidence. Returns null, and writes nothing, when `keepHuman` is set
 * and a person already answered the item in the app.
 */
export async function writeSpokenAnswer(
  deps: Deps,
  input: { visitId: string; item: AnswerableItem; edit: HumanEdit; note: string; factIds: string[]; keepHuman?: boolean },
): Promise<Answer | null> {
  const { store } = deps.partners;
  const previous = (await store.latestAnswers(input.visitId)).find((answer) => answerKey(answer) === input.item.id);
  // An answer the homeowner gave earlier is theirs to correct. One the consultant set in the app is not.
  const byHomeowner = previous?.note?.startsWith(HOMEOWNER_NOTE) ?? false;
  if (input.keepHuman && previous?.source === "human" && previous.status === "filled" && !byHomeowner) return null;
  const answer = applyHumanEdit({ visitId: input.visitId, item: input.item, edit: input.edit, previous });
  answer.note = input.note;
  answer.evidenceFactIds = [...new Set([...answer.evidenceFactIds, ...input.factIds])];
  await store.insert("answers", [answer]);
  return answer;
}
