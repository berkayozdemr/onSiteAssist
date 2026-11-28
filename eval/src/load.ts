/** Loads test visits from eval/visits. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Checklist, Expected, TestVisit, Transcript, VisitMeta } from "./types.ts";

export const EVAL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const VISITS_DIR = join(EVAL_DIR, "visits");

export function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

export function loadVisit(visitId: string): TestVisit {
  const dir = join(VISITS_DIR, visitId);
  const meta = readJson<VisitMeta>(join(dir, "visit.json"));
  const expected = readJson<Expected>(join(dir, "expected.json"));
  const checklistPath = resolve(dir, meta.checklist);
  const transcriptPath = resolve(dir, meta.transcript);
  return {
    dir,
    meta,
    expected,
    checklist: readJson<Checklist>(checklistPath),
    checklistPath,
    transcript: readJson<Transcript>(transcriptPath),
    transcriptPath,
    photosDir: resolve(dir, meta.photosDir),
  };
}

export function listVisitIds(): string[] {
  return readdirSync(VISITS_DIR)
    .filter((name) => existsSync(join(VISITS_DIR, name, "expected.json")))
    .sort();
}

export function loadVisits(only?: string[]): TestVisit[] {
  const ids = listVisitIds();
  const unknown = (only ?? []).filter((id) => !ids.includes(id));
  if (unknown.length) throw new Error(`Unknown visit(s): ${unknown.join(", ")}. Available: ${ids.join(", ")}`);
  return (only?.length ? only : ids).map(loadVisit);
}

export function photoFiles(visit: TestVisit): string[] {
  return readdirSync(visit.photosDir)
    .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
    .sort();
}
