/**
 * Where the eval runner gets a pipeline output from.
 *
 *   oracle   built from expected.json (self-test of the harness, scores 100 %)
 *   empty    nothing filled (the floor)
 *   outputs  JSON files already on disk: <dir>/<visitId>.json, in the Output format
 *   api      a running server: creates a visit, uploads photos and transcript, starts a run, fetches the export.
 *            This is the same path the app uses, so the eval tests the real thing.
 *   module   a local function: --module ./path.ts exporting `runVisit(input): Promise<Output>`
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { ActualOutput, TestVisit } from "./types.ts";
import { emptyOutput, oracleOutput } from "./oracle.ts";
import { photoFiles, readJson } from "./load.ts";

export type SourceOptions = {
  source: "oracle" | "empty" | "outputs" | "api" | "module";
  outputsDir?: string;
  apiBase?: string;
  modulePath?: string;
  /** How long to wait for one visit's run to finish, in milliseconds. */
  timeoutMs: number;
};

/** What a `--module` function receives. */
export type ModuleInput = {
  testVisit: string;
  checklist: unknown;
  transcript: unknown;
  photos: { fileName: string; path: string }[];
};

const MIME: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(base: string, path: string, init?: RequestInit): Promise<{ status: number; body: any }> {
  // A deployed server asks for the shared access code. ACCESS_CODE comes from the same .env the server uses.
  const code = process.env.ACCESS_CODE;
  const headers = { ...(init?.headers as Record<string, string> | undefined), ...(code ? { "X-Access-Code": code } : {}) };
  const res = await fetch(new URL(path, base), { ...init, headers });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* keep text */
  }
  return { status: res.status, body };
}

function must(step: string, res: { status: number; body: any }) {
  if (res.status >= 200 && res.status < 300) return res.body;
  const message = typeof res.body === "object" && res.body?.message ? res.body.message : String(res.body).slice(0, 200);
  throw new Error(`${step} failed with HTTP ${res.status}: ${message}`);
}

/**
 * Drives the HTTP API from architecture section 9: create a visit, upload, start a run, then poll.
 * This function is the only place the eval runner talks to the server.
 * A run that fails on the server (a run_failed event) is reported at once, not after the timeout.
 */
export async function runThroughApi(visit: TestVisit, base: string, timeoutMs: number, firstWaitMs = 2000): Promise<ActualOutput> {
  const created = must(
    "create visit",
    await call(base, "/api/visits", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ checklist: visit.checklist, name: `eval ${visit.expected.visitId}` }),
    }),
  );
  const visitId: string = created.visitId ?? created.id;
  if (!visitId) throw new Error("create visit returned no visitId");

  const form = new FormData();
  for (const file of photoFiles(visit)) {
    const ext = file.split(".").pop()?.toLowerCase() ?? "jpg";
    form.append("photos", new Blob([readFileSync(join(visit.photosDir, file))], { type: MIME[ext] ?? "application/octet-stream" }), file);
  }
  must("upload photos", await call(base, `/api/visits/${visitId}/photos`, { method: "POST", body: form }));
  must(
    "attach transcript",
    await call(base, `/api/visits/${visitId}/transcript`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(visit.transcript),
    }),
  );
  const started = must("start run", await call(base, `/api/visits/${visitId}/run`, { method: "POST" }));
  const runId: string | undefined = started?.runId;

  // The run returns at once. Poll the export until it carries this run's answers.
  const deadline = Date.now() + timeoutMs;
  let wait = firstWaitMs;
  while (Date.now() < deadline) {
    await sleep(wait);
    wait = Math.min(wait * 1.5, 10000);
    // A failed run never reaches the export, so ask for the run state first and stop at once when it failed.
    const state = await call(base, `/api/visits/${visitId}`);
    const run = state.status === 200 ? state.body?.run : null;
    if (run?.status === "failed" && (!runId || !run.runId || run.runId === runId)) {
      throw new Error(`run failed on the server: ${run.error ?? "no error message"}`);
    }
    const res = await call(base, `/api/visits/${visitId}/export`);
    if (res.status === 200 && res.body?.items && (!runId || res.body.runId === runId)) return res.body as ActualOutput;
    if (res.status >= 500 && res.status !== 503) must("fetch export", res);
  }
  throw new Error(`run did not finish within ${Math.round(timeoutMs / 1000)} s`);
}

export async function getOutput(visit: TestVisit, options: SourceOptions): Promise<ActualOutput> {
  const files = photoFiles(visit);
  switch (options.source) {
    case "oracle":
      return oracleOutput(visit, files);
    case "empty":
      return emptyOutput(visit, files);
    case "outputs": {
      const path = join(resolve(options.outputsDir ?? "."), `${visit.expected.visitId}.json`);
      if (!existsSync(path)) throw new Error(`no output file at ${path}`);
      return readJson<ActualOutput>(path);
    }
    case "api":
      if (!options.apiBase) throw new Error("--api needs a base URL, for example --api http://localhost:8787");
      return runThroughApi(visit, options.apiBase, options.timeoutMs);
    case "module": {
      if (!options.modulePath) throw new Error("--module needs a path");
      const mod = (await import(pathToFileURL(resolve(options.modulePath)).href)) as { runVisit?: (input: ModuleInput) => Promise<ActualOutput> };
      if (typeof mod.runVisit !== "function") throw new Error(`${basename(options.modulePath)} must export runVisit(input)`);
      return mod.runVisit({
        testVisit: visit.expected.visitId,
        checklist: visit.checklist,
        transcript: visit.transcript,
        photos: files.map((fileName) => ({ fileName, path: join(visit.photosDir, fileName) })),
      });
    }
  }
}
