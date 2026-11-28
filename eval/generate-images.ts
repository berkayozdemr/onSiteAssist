/**
 * Generates the handful of test photos that the 48 provided Reonic photos do not cover.
 *
 * The hackathon Google account warns that unusual request volume can get a team disqualified,
 * so this script is deliberately small and careful:
 *   - every image is listed by hand below (no loops over visits, no variations),
 *   - an image that already exists on disk is never generated again,
 *   - a hard cap stops the run after MAX_REQUESTS calls.
 *
 * Usage:  GEMINI_API_KEY=... node eval/generate-images.ts [--only <name>] [--dry-run]
 * Output: eval/generated/<name>.jpg  (build step copies them into the visits)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, "generated");
const MODEL = process.env.GEMINI_IMAGE_MODEL ?? "gemini-3-pro-image";
const MAX_REQUESTS = 6;

type Job = {
  name: string;
  usedIn: string;
  prompt: string;
  /** Optional reference photo (path relative to eval/) that the model edits instead of starting from nothing. */
  reference?: string;
};

const STYLE =
  "Realistic, slightly imperfect smartphone photo taken by a technician during a home site visit in Germany. " +
  "Natural indoor light, no studio look, no watermark, no borders, landscape format.";

export const JOBS: Job[] = [
  {
    name: "nameplate-gas-boiler",
    usedIn: "visit-01 (slot: Nameplate of the current heating system)",
    prompt:
      `${STYLE} Close-up of the nameplate sticker on the white casing of a wall-hung gas condensing boiler in a cellar. ` +
      "The silver label fills most of the frame and every line is sharp and readable. Printed text on the label, exactly: " +
      '"THERMOWERK", "Gas-Brennwertkessel", "Typ GB 24-2", "Baujahr 2004", "Nennwaermeleistung 24 kW", "Erdgas E/LL", "Serien-Nr. 0412-77315". ' +
      "A copper pipe and a bit of grey cellar wall are visible at the edge.",
  },
  {
    name: "nameplate-oil-boiler",
    usedIn: "visit-02 (blurred locally before use: the planted bad photo)",
    prompt:
      `${STYLE} Close-up of an old, slightly rusty metal nameplate riveted to a beige floor-standing oil boiler from the 1990s, ` +
      "partly behind a dusty pipe. Stamped and printed text on the plate, exactly: " +
      '"HEIZBAU", "Oel-Heizkessel", "Typ OK 27", "Baujahr 1994", "Nennleistung 27 kW", "Heizoel EL". Dim cellar light.',
  },
  {
    name: "meter-2-8-0",
    usedIn: "visit-04 (slot: Meter 2.8.0, feed-in reading of the existing PV system)",
    reference: "visits/visit-04/photos/IMG_4410.jpg",
    prompt:
      "Edit this photo of a digital electricity meter display. Keep the meter, framing, lighting and style exactly the same. " +
      'Change only the LCD content so that the register code reads "2.8.0" and the value reads "21740.3 kWh".',
  },
  {
    name: "power-of-attorney",
    usedIn: "visit-01 (slot: Power of attorney)",
    prompt:
      `${STYLE} A single printed A4 form lying on a wooden kitchen table next to a coffee cup, photographed from above at a slight angle. ` +
      'The form is titled "Power of attorney - grid operator registration". It is filled in by hand with blue pen and the text is readable: ' +
      '"Account holder: Markus Brandt", "Bank: Musterbank", "IBAN: DE00 0000 0000 0000 0000 00", "BIC: TESTDEFFXXX", ' +
      "and a handwritten signature at the bottom with the date 28.11.2026. Clearly a fictional sample document.",
  },
];

type Part = { text?: string; inlineData?: { mimeType: string; data: string } };

async function generate(job: Job, apiKey: string): Promise<Buffer> {
  const parts: Part[] = [];
  if (job.reference) {
    const bytes = readFileSync(join(HERE, job.reference));
    parts.push({ inlineData: { mimeType: "image/jpeg", data: bytes.toString("base64") } });
  }
  parts.push({ text: job.prompt });
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "16:9" } },
    }),
  });
  const body = (await res.json()) as {
    error?: { message: string };
    candidates?: { content?: { parts?: Part[] } }[];
  };
  if (!res.ok || body.error) throw new Error(`Gemini ${res.status}: ${body.error?.message ?? "unknown error"}`);
  const image = body.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
  if (!image) throw new Error("Gemini returned no image");
  return Buffer.from(image.data, "base64");
}

async function main() {
  const args = process.argv.slice(2);
  const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : undefined;
  const dryRun = args.includes("--dry-run");
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey && !dryRun) throw new Error("Set GEMINI_API_KEY (never commit it).");
  mkdirSync(OUT_DIR, { recursive: true });

  let requests = 0;
  for (const job of JOBS) {
    if (only && job.name !== only) continue;
    const out = join(OUT_DIR, `${job.name}.jpg`);
    if (existsSync(out)) {
      console.log(`skip  ${job.name} (already generated)`);
      continue;
    }
    if (dryRun) {
      console.log(`would generate ${job.name} for ${job.usedIn}`);
      continue;
    }
    if (requests >= MAX_REQUESTS) throw new Error(`Request cap of ${MAX_REQUESTS} reached, stopping.`);
    requests += 1;
    console.log(`gen   ${job.name} with ${MODEL} ...`);
    writeFileSync(out, await generate(job, apiKey!));
    console.log(`saved ${out}`);
  }
  console.log(`done, ${requests} Gemini request(s) sent`);
}

main().catch((err) => {
  console.error(String(err.message ?? err));
  process.exit(1);
});
