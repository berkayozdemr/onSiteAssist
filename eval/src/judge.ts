/**
 * Optional second opinion for free-text answers (--judge).
 *
 * Free text is first scored by code: every key fact must appear in the answer. That is strict, so a good
 * answer worded differently ("backup supply during outages" for "emergency power") can fail. With --judge,
 * all free-text misses of a run are sent to Gemini in ONE request, and a miss the judge accepts is turned
 * into a pass, marked "(accepted by judge)". Passes are never re-judged, so the judge can only add leniency.
 */
import type { Check } from "./types.ts";

type Verdict = { index: number; containsAllFacts: boolean };

export async function judgeFreetextMisses(checks: Check[], apiKey: string, model = process.env.GEMINI_MODEL_FAST ?? "gemini-2.5-flash"): Promise<number> {
  const misses = checks.filter((c) => c.itemType === "Freetext" && c.metric === "value" && !c.correct && c.errorType === "missing_fact");
  if (!misses.length) return 0;
  const cases = misses.map((c, index) => ({ index, question: c.title, requiredFacts: c.expected.replace(/^contains: /, ""), answer: c.actual }));
  const prompt =
    "You grade answers on a site-visit checklist. For each case decide whether the answer states every required fact. " +
    'Facts are separated by ";" and "|" separates accepted wordings of one fact. A paraphrase or a unit conversion counts. ' +
    "A fact that is absent or contradicted does not. Reply with JSON only.\n\n" +
    JSON.stringify(cases, null, 1);
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
        responseSchema: {
          type: "ARRAY",
          items: { type: "OBJECT", properties: { index: { type: "INTEGER" }, containsAllFacts: { type: "BOOLEAN" } }, required: ["index", "containsAllFacts"] },
        },
      },
    }),
  });
  const body = (await res.json()) as { error?: { message: string }; candidates?: { content?: { parts?: { text?: string }[] } }[] };
  if (!res.ok || body.error) throw new Error(`Gemini judge ${res.status}: ${body.error?.message ?? "unknown error"}`);
  const verdicts = JSON.parse(body.candidates?.[0]?.content?.parts?.[0]?.text ?? "[]") as Verdict[];
  let accepted = 0;
  for (const v of verdicts) {
    const check = misses[v.index];
    if (!check || !v.containsAllFacts) continue;
    check.correct = true;
    check.errorType = null;
    check.actual = `${check.actual} (accepted by judge)`;
    accepted += 1;
  }
  return accepted;
}
