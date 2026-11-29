/**
 * Step 5: fill items in checklist order. One Gemini text call per segment (strong model).
 * Before each segment, evaluate the show/hide rules against the answers so far and skip hidden items.
 * For each item the reply holds a part id (Radio), part ids (Checkbox) or text (Freetext), plus the ids of
 * the facts it used and a confidence. Code rejects any part id or fact id that does not exist.
 * This step only reads facts. It never sees a raw photo or raw transcript text.
 *
 * Order and speed: a show/hide rule can only point at an earlier item, so a segment waits for the segments
 * its rules point at and every other segment runs at the same time. A checklist without rules, like Reonic's
 * example, fills all segments in parallel.
 */
import type { Answer, Fact, FlatChecklist, FlatItem, FlatSegment } from "@onsite/shared";
import { buildFillPrompt, FILL_SYSTEM, FillReplySchema, type FillReply, type PromptItem } from "../prompts/05-fill-items";
import { UNVERIFIED_MAX_CONFIDENCE } from "../prompts/untrusted";
import { currentFacts, unique } from "./evidence";
import type { DraftAlternative, DraftAnswer, RunContext, SlotMatching } from "./types";
import { hiddenItemIdsFrom, ruleAllows, type PartFilledLookup } from "./visibility";

type FillType = "Radio" | "Checkbox" | "Freetext";
const isFillType = (type: string): type is FillType => type === "Radio" || type === "Checkbox" || type === "Freetext";

export async function fillItems(
  ctx: RunContext,
  input: {
    flat: FlatChecklist;
    /** Current facts only: facts superseded by a later one are already removed. */
    facts: Fact[];
    matching: SlotMatching;
    /** Latest answers so far. Human answers are kept as they are and count for show/hide. */
    existingAnswers: Answer[];
    /** Limit a partial run to these segments. Absent means all. */
    segmentKeys?: string[];
    /**
     * The items the homeowner was asked about in a message that went out. What the homeowner wrote back may
     * count as evidence for these items only (see `checkedValue`). Absent means none.
     */
    homeownerAskedItemIds?: ReadonlySet<string>;
  },
): Promise<DraftAnswer[]> {
  const { flat } = input;
  const asked = input.homeownerAskedItemIds ?? new Set<string>();
  const facts = currentFacts(input.facts);
  const factsById = new Map(facts.map((fact) => [fact.factId, fact]));
  const itemsById = new Map(flat.items.map((item) => [item.itemId, item]));
  const targets = flat.segments.filter((segment) => !input.segmentKeys || input.segmentKeys.includes(segment.segmentKey));
  const targetKeys = new Set(targets.map((segment) => segment.segmentKey));

  const humanAnswered = new Set(input.existingAnswers.filter((answer) => answer.source === "human" && answer.type !== "Image").map((answer) => answer.itemId));
  /** Items this run asks the model about: Radio, Checkbox and Freetext in the target segments without a human answer. */
  const willFill = (item: FlatItem) => targetKeys.has(item.segmentKey) && isFillType(item.type) && !humanAnswered.has(item.itemId);

  // --- which parts are filled right now. Starts from what is already known and grows as segments finish.
  const filledParts = new Set<string>();
  for (const answer of input.existingAnswers) {
    const item = itemsById.get(answer.itemId);
    if (!item || willFill(item)) continue;
    if (answer.type === "Radio" && answer.value) filledParts.add(`${answer.itemId}:${answer.value.partId}`);
    if (answer.type === "Checkbox" && answer.value) for (const partId of answer.value.partIds) filledParts.add(`${answer.itemId}:${partId}`);
  }
  for (const assignment of input.matching.assignments) if (assignment.photoIds.length > 0) filledParts.add(assignment.slotId);
  const rawIsFilled: PartFilledLookup = (itemId, partId) => filledParts.has(`${itemId}:${partId}`);

  /** Titles of what other segments ask, so a free text item does not collect facts that belong there. */
  const elsewhere = (segment: FlatSegment) => unique(flat.items.filter((item) => item.segmentKey !== segment.segmentKey && isFillType(item.type)).map((item) => item.title.trim()));

  const drafts: DraftAnswer[] = [];
  let done = 0;
  const failures: unknown[] = [];
  let calls = 0;

  const fillSegment = async (segment: FlatSegment): Promise<void> => {
    const items = segment.itemIds.flatMap((id) => itemsById.get(id) ?? []);
    const pending = items.filter(willFill);
    const pendingIds = new Set(pending.map((item) => item.itemId));
    const askedElsewhere = elsewhere(segment);

    // An item is skipped only when a rule that is already decided hides it. A rule that points at an item of
    // this same call is not decided yet, so the item is asked and step 6 hides it afterwards if needed.
    const hidden = hiddenItemIdsFrom(flat, rawIsFilled);
    const isFilled: PartFilledLookup = (itemId, partId) => !hidden.has(itemId) && rawIsFilled(itemId, partId);
    const ask: PromptItem[] = pending
      .filter((item) => !item.conditions.some((rule) => !pendingIds.has(rule.condition.itemId) && !ruleAllows(rule, isFilled)))
      .map((item, index) => ({ alias: `I${index + 1}`, item }));

    if (ask.length > 0) {
      calls++;
      try {
        const reply = await ctx.partners.gemini.generateJson({
          tier: ctx.config.gemini.fillTier,
          system: FILL_SYSTEM,
          prompt: buildFillPrompt({ segment, items, ask, facts, askedElsewhere }),
          schema: FillReplySchema,
          visitId: ctx.visitId,
          step: "fill_items",
          // The facts are already extracted, so picking options needs little thinking. Measured on the sample
          // visit: far fewer output tokens and a much shorter wait, with the same answers.
          thinkingLevel: "low",
        });
        for (const draft of draftsFromReply(reply.data, ask, factsById, asked)) {
          drafts.push(draft);
          if (draft.type === "Radio" && draft.value) filledParts.add(`${draft.itemId}:${draft.value.partId}`);
          if (draft.type === "Checkbox" && draft.value) for (const partId of draft.value.partIds) filledParts.add(`${draft.itemId}:${partId}`);
        }
      } catch (error) {
        // One failed segment must not lose the other eight. Its items come out as missing and can be re-run.
        failures.push(error);
        for (const { item } of ask) drafts.push(emptyDraft(item));
        await ctx.emit({ type: "step_progress", step: "fill_items", done, total: targets.length, message: `Could not fill "${segment.segmentName}": ${errorText(error)}` });
      }
    }
    done++;
    await ctx.emit({ type: "step_progress", step: "fill_items", done, total: targets.length, message: segment.segmentName });
  };

  // --- run each segment after the segments its show/hide rules point at.
  const segmentOfItem = new Map(flat.items.map((item) => [item.itemId, item.segmentKey]));
  const indexOfSegment = new Map(flat.segments.map((segment, index) => [segment.segmentKey, index]));
  const started = new Map<string, Promise<void>>();
  for (const segment of targets) {
    const myIndex = indexOfSegment.get(segment.segmentKey)!;
    const waitFor = unique(
      segment.itemIds
        .flatMap((id) => itemsById.get(id)?.conditions ?? [])
        .flatMap((rule) => segmentOfItem.get(rule.condition.itemId) ?? [])
        .filter((key) => key !== segment.segmentKey && (indexOfSegment.get(key) ?? Infinity) < myIndex),
    ).flatMap((key) => started.get(key) ?? []);
    started.set(
      segment.segmentKey,
      Promise.all(waitFor).then(() => fillSegment(segment)),
    );
  }
  await Promise.all(started.values());

  // When every call failed, the model is down or misconfigured. Say so instead of reporting an empty checklist.
  if (calls > 0 && failures.length === calls) throw failures[0];

  const order = new Map(flat.items.map((item) => [item.itemId, item.order]));
  return drafts.sort((a, b) => (order.get(a.itemId) ?? 0) - (order.get(b.itemId) ?? 0));
}

function emptyDraft(item: FlatItem): DraftAnswer {
  return { itemId: item.itemId, type: item.type as FillType, value: null, evidenceFactIds: [], confidence: 0 };
}

/** A fact from a text the homeowner sent after or before the visit. */
const isRemoteMessage = (fact: Fact) => fact.source.type === "transcript" && fact.source.origin === "sms";

type Choice = { option: number | null; options: number[] | null; text: string | null; factIds: string[] };

/**
 * Turns one proposed value into a checked value, or null when it does not hold up.
 *
 * Which fact may stand behind which item is decided here, in code, and not by what the model cites:
 *
 *   - A web fact can confirm but never fill an item on its own.
 *   - A message the homeowner sent from outside the visit (SMS, WhatsApp, the upload page) is not checked by
 *     anybody on site. Such a fact may be evidence only for an item the homeowner was asked about, or when a
 *     fact from the visit itself says the very same thing (same key, same value). For every other item it is
 *     taken out of the evidence, whatever the model made of the words. An answer that rested on it alone is
 *     then no answer.
 *   - Where a homeowner's message is allowed, it still only suggests. As long as one of the facts behind the
 *     answer is such a message that nothing from the visit confirms, the answer stays unsure, and an unsure
 *     answer is never "filled" (pipeline/status.ts). Citing a fact from the visit next to it does not change that.
 */
function checkedValue(
  item: FlatItem,
  choice: Choice,
  factsById: Map<string, Fact>,
  asked: ReadonlySet<string>,
): { value: NonNullable<DraftAnswer["value"]>; factIds: string[]; maxFactConfidence: number } | null {
  const all = unique(choice.factIds).flatMap((id) => factsById.get(id) ?? []);
  const onSite = all.filter((fact) => fact.source.type !== "web" && !isRemoteMessage(fact));
  const confirmed = (remote: Fact) => onSite.some((fact) => fact.key === remote.key && fact.value === remote.value);
  const cited = all.filter((fact) => !isRemoteMessage(fact) || asked.has(item.itemId) || confirmed(fact));
  // No evidence, no answer.
  const grounded = cited.filter((fact) => fact.source.type !== "web");
  if (grounded.length === 0) return null;
  const unconfirmed = grounded.some((fact) => isRemoteMessage(fact) && !confirmed(fact));
  const best = Math.max(...(unconfirmed ? grounded : onSite).map((fact) => fact.confidence));
  const result = { factIds: cited.map((fact) => fact.factId), maxFactConfidence: unconfirmed ? Math.min(best, UNVERIFIED_MAX_CONFIDENCE) : best };

  if (item.type === "Radio") {
    const option = choice.option === null ? undefined : item.options[choice.option - 1];
    return option ? { ...result, value: { partId: option.partId, text: option.text } } : null;
  }
  if (item.type === "Checkbox") {
    const options = unique(choice.options ?? []).flatMap((number) => item.options[number - 1] ?? []);
    return options.length > 0 ? { ...result, value: { partIds: options.map((option) => option.partId), texts: options.map((option) => option.text) } } : null;
  }
  const text = choice.text?.trim();
  return text ? { ...result, value: { text } } : null;
}

/** Maps the reply back to real ids and drops every option number, fact id and item the model made up. */
export function draftsFromReply(reply: FillReply, ask: PromptItem[], factsById: Map<string, Fact>, asked: ReadonlySet<string> = new Set()): DraftAnswer[] {
  return ask.map(({ alias, item }) => {
    const proposed = reply.items.find((entry) => entry.item.trim().toUpperCase() === alias);
    const main = proposed ? checkedValue(item, proposed, factsById, asked) : null;
    if (!proposed || !main) return emptyDraft(item);

    const alternatives = proposed.alternatives.flatMap((alternative) => {
      const checked = checkedValue(item, alternative, factsById, asked);
      return checked && JSON.stringify(checked.value) !== JSON.stringify(main.value) ? [{ value: checked.value, evidenceFactIds: checked.factIds }] : [];
    });
    // The model cannot be more certain than its best piece of evidence.
    const confidence = Math.min(clamp01(proposed.confidence), main.maxFactConfidence);
    return {
      itemId: item.itemId,
      type: item.type,
      value: main.value,
      evidenceFactIds: main.factIds,
      confidence,
      ...(alternatives.length > 0 ? { alternatives: alternatives as DraftAlternative<never>[] } : {}),
    } as DraftAnswer;
  });
}

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
