/** Fakes and small builders for the pipeline unit tests. Not used by the server itself. */
import { createMemoryLocks } from "../partners/locks";
import type { Answer, Checklist, ChecklistItem, ConditionalAction, Fact, FactKey, PhotoRecord } from "@onsite/shared";
import { loadConfig, type Config } from "../config";
import type { Partners } from "../partners";
import type { ClickHouseStore, Tables } from "../partners/clickhouse";
import { createMemoryStore } from "../partners/memoryStore";
import type { GenerateJsonRequest } from "../partners/gemini";
import type { FillReply } from "../prompts/05-fill-items";
import type { RunContext } from "./types";

const AT = "2026-11-28T16:00:00.000Z";
let counter = 0;

export function photoFact(key: FactKey, value: string, photoId = "p_1", extra: Partial<Fact> = {}): Fact {
  return { factId: `f_${++counter}`, visitId: "v_test", key, value, confidence: 0.9, source: { type: "photo", photoId }, supersedes: null, createdAt: AT, ...extra };
}

export function saidFact(
  key: FactKey,
  value: string,
  how: { role?: "consultant" | "homeowner"; certainty?: "measured" | "stated" | "guessed"; segment?: number; origin?: "meeting" | "voice_note" | "sms" } = {},
  extra: Partial<Fact> = {},
): Fact {
  return {
    factId: `f_${++counter}`,
    visitId: "v_test",
    key,
    value,
    confidence: 0.9,
    source: { type: "transcript", segmentIndex: how.segment ?? 1, quote: `${key} ${value}`, speakerRole: how.role ?? "homeowner", certainty: how.certainty ?? "stated", origin: how.origin ?? "meeting" },
    supersedes: null,
    createdAt: AT,
    ...extra,
  };
}

export function webFact(key: FactKey, value: string): Fact {
  return { factId: `f_${++counter}`, visitId: "v_test", key, value, confidence: 0.9, source: { type: "web", url: "https://example.com/sheet" }, supersedes: null, createdAt: AT };
}

export function photo(photoId: string, usable = true, note?: string): PhotoRecord {
  return {
    photoId,
    visitId: "v_test",
    filePath: `/tmp/${photoId}.jpg`,
    fileHash: photoId,
    mimeType: "image/jpeg",
    origin: "upload",
    uploadedAt: AT,
    fileName: `${photoId}.jpg`,
    category: "other",
    caption: "A photo.",
    quality: { blur: !usable, glare: false, dark: false, obstruction: false, usable, score: usable ? 0.9 : 0.2, ...(note ? { note } : {}) },
    readableText: [],
    duplicateOfPhotoId: null,
    model: "test",
    analyzedAt: AT,
  };
}

const rule = (action: "show" | "hide", itemId: string, partId: string, filled = true): ConditionalAction => ({ action, condition: { type: "partFilled", filled, itemId, partId } });
const radio = (id: string, title: string, options: string[], conditionalAction?: ConditionalAction): ChecklistItem => ({
  id,
  type: "Radio",
  title,
  description: "",
  required: true,
  isDropdown: false,
  parts: options.map((text) => ({ id: `${id}.${text.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`, text })),
  ...(conditionalAction ? { conditionalAction } : {}),
});
const freetext = (id: string, title: string, conditionalAction?: ConditionalAction): ChecklistItem => ({ id, type: "Freetext", title, description: "", required: false, rows: 2, isSingleLine: true, ...(conditionalAction ? { conditionalAction } : {}) });
const image = (id: string, title: string, slots: string[]): ChecklistItem => ({
  id,
  type: "Image",
  title,
  description: "",
  parts: slots.map((slot) => ({ id: `${id}.${slot}`, title: slot, description: "", required: true, maxAttachments: 2, allowedAttachmentType: "Image" })),
});

/**
 * A small checklist that uses every kind of show/hide rule, which Reonic's example does not:
 *   block "Basics"       wants_hp (Radio), tile (Radio), roof photos (Image), hot water (Checkbox)
 *   block "Heat pump"    shown only when wants_hp = Yes
 *     segment "Outdoor"    distance (Radio), has_garden (Radio), garden_note (Freetext, shown when has_garden = Yes), signature
 *     segment "Indoor"     hidden while has_garden = No; passage (Freetext), nameplate photo (Image)
 */
export const testChecklist: Checklist = {
  type: "h360Request",
  blocks: [
    {
      name: "Basics",
      textColor: "#000",
      backgroundColor: "#fff",
      segments: [
        {
          name: "Basics",
          textColor: "#000",
          backgroundColor: "#fff",
          items: [
            { id: "title", type: "Title", title: "About the house" },
            radio("wants_hp", "Does the customer want a heat pump?", ["Yes", "No"]),
            radio("tile", "Tile type", ["Beaver tail", "Flat tile", "Pantile", "Frankfurt pan tile", "Other"]),
            image("roof", "Roof photos", ["surface", "tile"]),
            {
              id: "hot_water",
              type: "Checkbox",
              title: "How is hot water supplied?",
              description: "",
              parts: [
                { id: "hot_water.tank", text: "Hot water storage tank", required: false },
                { id: "hot_water.instant", text: "Instantaneous water heater", required: false },
              ],
            },
          ],
        },
      ],
    },
    {
      name: "Heat pump",
      textColor: "#000",
      backgroundColor: "#fff",
      conditionalAction: rule("show", "wants_hp", "wants_hp.yes"),
      segments: [
        {
          name: "Outdoor",
          textColor: "#000",
          backgroundColor: "#fff",
          items: [
            radio("distance", "How far is the heat pump's location from neighbouring buildings?", ["Detached (> 50 m)", "20-50 m", "10-20 m", "5-10 m", "< 5 m"]),
            radio("has_garden", "Is there a garden?", ["Yes", "No"]),
            freetext("garden_note", "Notes about the garden", rule("show", "has_garden", "has_garden.yes")),
            { id: "sign", type: "Signature", title: "Signature", description: "", required: true, locksSegment: true, signingPersonType: "User" },
          ],
        },
        {
          name: "Indoor",
          textColor: "#000",
          backgroundColor: "#fff",
          conditionalAction: rule("hide", "has_garden", "has_garden.no"),
          items: [freetext("passage", "Narrowest passage"), image("heating", "Heating photos", ["nameplate"])],
        },
      ],
    },
  ],
};

export function testConfig(env: Record<string, string> = {}): Config {
  return loadConfig({ ...env });
}

/** What the fake model answers per item, looked up by a piece of the item's title. */
export type Script = Record<string, { option?: number; options?: number[]; text?: string; factIds: string[]; confidence?: number; alternatives?: { option?: number; options?: number[]; text?: string; factIds: string[] }[] }>;

/** A fake Gemini for step 5. It reads the item list out of the prompt and answers from the script. */
export function fakeGemini(script: Script) {
  const prompts: string[] = [];
  const client: Partners["gemini"] = {
    generateJson: async <T,>(request: GenerateJsonRequest<T>) => {
      prompts.push(request.prompt);
      const full = (choice: { option?: number; options?: number[]; text?: string; factIds: string[] }) => ({ option: choice.option ?? null, options: choice.options ?? null, text: choice.text ?? null, factIds: choice.factIds });
      const items: FillReply["items"] = [];
      for (const line of request.prompt.split("\n")) {
        const found = /^(I\d+) \[\w+\] (.*)$/.exec(line);
        if (!found) continue;
        const entry = Object.entries(script).find(([title]) => found[2]!.includes(title))?.[1];
        items.push(entry ? { item: found[1]!, ...full(entry), confidence: entry.confidence ?? 0.9, alternatives: (entry.alternatives ?? []).map(full) } : { item: found[1]!, ...full({ factIds: [] }), confidence: 0, alternatives: [] });
      }
      const data = request.schema.parse({ items });
      return { data, usage: { visitId: request.visitId, step: request.step, model: "fake", inputTokens: 0, outputTokens: 0, durationMs: 0 } };
    },
    generateImage: async () => {
      throw new Error("not used");
    },
  };
  return { client, prompts };
}

/** The in-memory store, seeded with one visit "v_test". */
export function fakeStore(seed: { checklist?: Checklist; photos?: PhotoRecord[]; facts?: Fact[]; answers?: Answer[]; segments?: Tables["transcript_segments"][] } = {}) {
  const store = createMemoryStore();
  if (seed.checklist) store.tables.visits.push({ visitId: "v_test", checklistJson: JSON.stringify(seed.checklist), homeownerPhone: null, createdAt: AT });
  store.tables.photos.push(...(seed.photos ?? []));
  store.tables.transcript_segments.push(...(seed.segments ?? []));
  store.tables.facts.push(...(seed.facts ?? []));
  store.tables.answers.push(...(seed.answers ?? []));
  return { store: store as ClickHouseStore, tables: store.tables };
}

export function testContext(overrides: { gemini?: Partners["gemini"]; store?: ClickHouseStore; config?: Config } = {}): RunContext & { events: unknown[] } {
  const events: unknown[] = [];
  const partners = { gemini: overrides.gemini ?? fakeGemini({}).client, store: overrides.store ?? fakeStore().store, locks: createMemoryLocks() } as Partners;
  return { visitId: "v_test", runId: "r_test", scope: "full", config: overrides.config ?? testConfig(), partners, emit: async (event) => void events.push(event), events };
}
