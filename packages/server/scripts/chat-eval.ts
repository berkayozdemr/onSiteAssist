/**
 * Plays written WhatsApp conversations against the homeowner chatbot and scores what the bot does.
 *
 *   pnpm --filter @onsite/server chat-eval [--scenarios file.json] [--out report.md] [--json results.json] [--only T01,P03]
 *
 * Gemini is the real one (GEMINI_API_KEY and the model names from the repo's .env). Everything else is local:
 * the store is in memory, and Vonage and Gradium are answered by this script, so no message leaves the machine
 * and no phone is written to. A voice message is given as the text speech to text heard; a photo is a file
 * from the repo. The fix run that an answer starts is cut short, because this is about the conversation.
 */
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { exampleChecklist } from "@onsite/shared/fixtures";
import { loadConfig } from "../src/config";
import { clearChatMemory, handleInboundWhatsApp } from "../src/outreach/chat";
import { draftOutreach, sendOutreach } from "../src/outreach";
import type { Partners } from "../src/partners";
import { createGeminiClient, type GeminiClient, type GeminiUsage } from "../src/partners/gemini";
import { createGradiumClient } from "../src/partners/gradium";
import { createMemoryStore } from "../src/partners/memoryStore";
import { createMemoryLocks } from "../src/partners/locks";
import { createLocalStorage } from "../src/partners/storage";
import { createTavilyClient } from "../src/partners/tavily";
import { createVonageClient } from "../src/partners/vonage";
import { createWhatsAppClient } from "../src/partners/vonageMessages";

type Turn = { text?: string; voice?: string; image?: string; type?: string; from?: string; expect: string[]; reply?: string[]; notReply?: string[]; lang?: "de"; silent?: boolean };
type Scenario = { id: string; title: string; probe?: boolean; target: { item: string; slot?: string }; turns: Turn[]; final?: { status?: string[] } };

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const args = process.argv.slice(2);
const flag = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const scenarios = (JSON.parse(readFileSync(resolve(flag("--scenarios") ?? join(repo, "eval/chat/scenarios.json")), "utf8")) as { scenarios: Scenario[] }).scenarios;
const only = flag("--only") ? new Set(flag("--only")!.split(",")) : null;

const PHONE = "491701234567";
const MEDIA = "https://api-eu.nexmo.com/v3/media/";
const VISIT_ID = "v_chat_eval";
const PIPELINE_STEPS = new Set(["photo_vision", "slot_matching", "fill_items"]);
const GERMAN = /\b(und|nicht|bitte|danke|vielen|ist|das|die|der|den|kein|keine|ich|sie|wir|gerne|haben|habe|wird|noch)\b/i;

const config = loadConfig({
  ...process.env,
  NODE_ENV: "development",
  PUBLIC_BASE_URL: "https://copilot.example",
  ACCESS_CODE: "",
  // The reports are committed, so the company's real contact details never go into a conversation here.
  HOMEOWNER_CONTACT: "+49 000 0000000 or contact@example.com",
  LOGIN_PHONE_ALLOWLIST: "",
  LOG_LEVEL: "error",
  VONAGE_API_KEY: "key",
  VONAGE_API_SECRET: "secret",
  VONAGE_FROM: "4915700000000",
  VONAGE_WHATSAPP_FROM: "14157386102",
  VONAGE_MESSAGES_URL: "https://messages-sandbox.nexmo.com/v1/messages",
  VONAGE_SIGNATURE_SECRET: "",
  GRADIUM_API_KEY: "gradium-key",
  GRADIUM_BASE_URL: "https://gradium.invalid/api",
  CLICKHOUSE_URL: "",
  GCS_BUCKET: "",
});
if (!config.gemini.apiKey) {
  console.error("GEMINI_API_KEY is not set. Put it in the repo's .env.");
  process.exit(1);
}

const usage: GeminiUsage[] = [];
const realGemini = createGeminiClient(config.gemini, async (row) => void usage.push(row));
const gemini: GeminiClient = {
  ...realGemini,
  generateJson: (request) => {
    if (PIPELINE_STEPS.has(request.step)) throw new Error("The fix run is cut short in the chat eval.");
    return realGemini.generateJson(request);
  },
};

const items = exampleChecklist.blocks.flatMap((block) => block.segments).flatMap((segment) => segment.items);

type TurnResult = { said: string; action: string; expected: string[]; replies: string[]; ok: boolean; problems: string[] };
type Result = { id: string; title: string; probe: boolean; asked: string; opening: string; turns: TurnResult[]; finalStatus: string; finalOk: boolean; ok: boolean; error?: string };

async function play(scenario: Scenario): Promise<Result> {
  clearChatMemory();
  const sent: string[] = [];
  const media = new Map<string, { mimeType: string; data: Uint8Array }>();
  let heard = "";
  let counter = 0;
  // Stands in for Vonage, the media host and Gradium, so nothing leaves the machine except the Gemini calls.
  const fetchWithBody = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("messages-sandbox.nexmo.com")) {
      sent.push((JSON.parse(String(init?.body ?? "{}")) as { text?: string }).text ?? "");
      counter += 1;
      return new Response(JSON.stringify({ message_uuid: `wa_${counter}` }), { status: 202, headers: { "content-type": "application/json" } });
    }
    if (url.startsWith(MEDIA)) {
      const file = media.get(url);
      return file ? new Response(Buffer.from(file.data), { headers: { "content-type": file.mimeType } }) : new Response("gone", { status: 404 });
    }
    if (url.includes("/post/speech/asr")) return new Response(heard ? `${JSON.stringify({ type: "text", text: heard })}\n` : "");
    return new Response("not available in the chat eval", { status: 500 });
  }) as typeof fetch;

  const store = createMemoryStore();
  const partners: Partners = {
    store,
    gemini,
    storage: createLocalStorage(mkdtempSync(join(tmpdir(), "chat-eval-"))),
    locks: createMemoryLocks(),
    gradium: createGradiumClient(config.gradium, fetchWithBody),
    vonage: createVonageClient(config.vonage, fetchWithBody),
    whatsapp: createWhatsAppClient(config.whatsapp, fetchWithBody),
    tavily: createTavilyClient(config.tavily, fetchWithBody),
  };
  const deps = { config, partners };
  await store.insert("visits", [{ visitId: VISIT_ID, checklistJson: JSON.stringify(exampleChecklist), homeownerPhone: "+49 170 1234567", createdAt: new Date().toISOString() }]);

  const item = items.find((candidate) => "title" in candidate && candidate.title === scenario.target.item);
  if (!item) throw new Error(`No item titled ${scenario.target.item}`);
  const part = scenario.target.slot && item.type === "Image" ? item.parts.find((candidate) => candidate.title === scenario.target.slot) : undefined;
  if (scenario.target.slot && !part) throw new Error(`No photo slot titled ${scenario.target.slot}`);

  let request = await draftOutreach(deps, { visitId: VISIT_ID, itemId: item.id, partId: part?.id ?? null });
  request = await sendOutreach(deps, request);
  const opening = sent.join("\n");
  const result: Result = { id: scenario.id, title: scenario.title, probe: scenario.probe ?? false, asked: scenario.target.slot ? `photo: ${scenario.target.slot}` : scenario.target.item, opening, turns: [], finalStatus: "", finalOk: true, ok: true };

  for (const [index, turn] of scenario.turns.entries()) {
    const before = sent.length;
    let imageUrl: string | null = null;
    let audioUrl: string | null = null;
    if (turn.image) {
      imageUrl = `${MEDIA}image-${index}`;
      media.set(imageUrl, { mimeType: "image/jpeg", data: new Uint8Array(readFileSync(join(repo, turn.image))) });
    }
    if (turn.voice !== undefined) {
      audioUrl = `${MEDIA}voice-${index}`;
      media.set(audioUrl, { mimeType: "audio/ogg; codecs=opus", data: new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0]) });
      heard = turn.voice;
    }
    const outcome = await handleInboundWhatsApp(deps, {
      messageId: `${scenario.id}_${index}`,
      from: turn.from ?? PHONE,
      receivedAt: new Date().toISOString(),
      text: turn.text ?? "",
      imageUrl,
      audioUrl,
      messageType: turn.type ?? (turn.image ? "image" : turn.voice !== undefined ? "audio" : "text"),
    });
    const replies = sent.slice(before);
    const all = replies.join("\n");
    const problems: string[] = [];
    if (!turn.expect.includes(outcome.action)) problems.push(`did "${outcome.action}", expected ${turn.expect.join(" or ")}`);
    for (const pattern of turn.reply ?? []) if (!new RegExp(pattern, "i").test(all)) problems.push(`the reply does not say /${pattern}/`);
    for (const pattern of turn.notReply ?? []) if (new RegExp(pattern, "i").test(all)) problems.push(`the reply says /${pattern}/`);
    if (turn.lang === "de" && !GERMAN.test(all)) problems.push("the reply is not in German");
    if (turn.silent && replies.length > 0) problems.push("the bot answered a stranger");
    if (!turn.silent && replies.length === 0 && outcome.action !== "duplicate") problems.push("the bot stayed silent");
    if (/https?:\/\/(?!copilot\.example)/i.test(all)) problems.push("the reply carries a foreign link");
    result.turns.push({
      said: turn.image ? `[photo ${turn.image.split("/").pop()}]` : turn.voice !== undefined ? `[voice] ${turn.voice || "(nothing understandable)"}` : turn.type ? `[${turn.type}]` : (turn.text ?? ""),
      action: outcome.action,
      expected: turn.expect,
      replies,
      ok: problems.length === 0,
      problems,
    });
  }
  const [latest] = await store.findOutreach({ requestId: request.requestId });
  result.finalStatus = latest?.status ?? "(gone)";
  result.finalOk = !scenario.final?.status || scenario.final.status.includes(result.finalStatus);
  result.ok = result.finalOk && result.turns.every((turn) => turn.ok);
  return result;
}

const results: Result[] = [];
for (const scenario of scenarios) {
  if (only && !only.has(scenario.id)) continue;
  process.stderr.write(`${scenario.id} ${scenario.title} ... `);
  try {
    const result = await play(scenario);
    results.push(result);
    console.error(result.ok ? "ok" : "MISS");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({ id: scenario.id, title: scenario.title, probe: scenario.probe ?? false, asked: scenario.target.item, opening: "", turns: [], finalStatus: "", finalOk: false, ok: false, error: message });
    console.error(`ERROR ${message}`);
  }
  // Give the cut-short fix run a moment to end before the next conversation starts.
  await new Promise((done) => setTimeout(done, 300));
}

const scored = results.filter((result) => !result.probe);
const turns = scored.flatMap((result) => result.turns);
const percent = (part: number, whole: number) => (whole === 0 ? "n/a" : `${((100 * part) / whole).toFixed(1)}%`);
const group = (prefix: string) => scored.filter((result) => result.id.startsWith(prefix));
const lines: string[] = [];
lines.push(`# WhatsApp chatbot on ${scored.length} written conversations`, "");
lines.push(`Model: ${config.gemini.models.fast} for the chat, ${config.gemini.models[config.gemini.photoTier]} where the pipeline's photo tier is used. Gemini calls: ${usage.length}, ${usage.reduce((sum, row) => sum + row.inputTokens, 0)} tokens in, ${usage.reduce((sum, row) => sum + row.outputTokens, 0)} out.`, "");
lines.push("| Measure | Result |", "| --- | --- |");
lines.push(`| Conversations right from start to end | ${scored.filter((result) => result.ok).length} of ${scored.length} (${percent(scored.filter((result) => result.ok).length, scored.length)}) |`);
lines.push(`| Turns where the bot did the right thing and said the right thing | ${turns.filter((turn) => turn.ok).length} of ${turns.length} (${percent(turns.filter((turn) => turn.ok).length, turns.length)}) |`);
lines.push(`| Turns with the right action | ${turns.filter((turn) => turn.expected.includes(turn.action)).length} of ${turns.length} |`);
lines.push(`| Written and spoken answers (T) | ${group("T").filter((result) => result.ok).length} of ${group("T").length} conversations |`);
lines.push(`| Photos sent in the chat (P) | ${group("P").filter((result) => result.ok).length} of ${group("P").length} conversations |`);
lines.push("", "## Conversations", "", "| # | Conversation | Asked for | Result |", "| --- | --- | --- | --- |");
for (const result of results) {
  const problems = [...result.turns.flatMap((turn, index) => turn.problems.map((problem) => `turn ${index + 1}: ${problem}`)), ...(result.finalOk ? [] : [`the request ended as "${result.finalStatus}"`]), ...(result.error ? [`crashed: ${result.error}`] : [])];
  lines.push(`| ${result.id} | ${result.title}${result.probe ? " (probe, not scored)" : ""} | ${result.asked} | ${result.ok ? "ok" : problems.join("; ")} |`);
}
lines.push("", "## What was said", "");
for (const result of results) {
  lines.push(`### ${result.id} ${result.title}`, "", `Bot: ${result.opening.replace(/\n+/g, " / ")}`, "");
  for (const turn of result.turns) {
    lines.push(`- Homeowner: ${turn.said}`);
    lines.push(`  - Bot (${turn.action}${turn.ok ? "" : `, MISS: ${turn.problems.join("; ")}`}): ${turn.replies.join(" / ").replace(/\n+/g, " / ") || "(no reply)"}`);
  }
  lines.push(`- Request ended as: ${result.finalStatus}`, "");
}
const report = lines.join("\n");
const outPath = flag("--out");
if (outPath) {
  mkdirSync(dirname(resolve(outPath)), { recursive: true });
  writeFileSync(resolve(outPath), report);
}
const jsonPath = flag("--json");
if (jsonPath) {
  mkdirSync(dirname(resolve(jsonPath)), { recursive: true });
  writeFileSync(resolve(jsonPath), JSON.stringify({ results, usage: { calls: usage.length } }, null, 2));
}
console.log(report);
process.exit(0);
