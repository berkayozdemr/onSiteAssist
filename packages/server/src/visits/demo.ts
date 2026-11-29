/**
 * The demo visit, for a deployment in demo mode: one tap makes a real visit from bundled test data and starts a
 * real run on it, so a jury sees a filled checklist without uploading anything.
 *
 * The data is eval visit 02, the old farmhouse: nine photos and the meeting transcript (assets/demo-visit).
 * The photo of the meter cabinet is left out on purpose, so the visit has an open photo slot and the guided
 * camera has something to ask for. Unlike the sample visit, nothing here is played back from fixtures.
 *
 * A run costs money, so a demo visit made a short while ago is handed out again instead of making a new one
 * (config.demoVisitReuseMinutes). The route in visits/routes.ts holds a lock around "look for a recent one, else
 * make one", so two taps at the same instant, on one server copy or on two, make one visit.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { TranscriptSchema, newId } from "@onsite/shared";
import { exampleChecklist } from "@onsite/shared/fixtures";
import transcriptJson from "../../assets/demo-visit/transcript.json";
import type { Partners } from "../partners";
import type { ClickHouseStore, VisitRow } from "../partners/clickhouse";
import { storeUploadedPhoto } from "../photos/routes";
import { meetingSegments } from "../transcript/route";
import { latestRun } from "./repo";

/** Stored as the visit's creator. It is how a demo visit is told from one somebody made by hand. */
export const DEMO_VISIT_CREATOR = "demo_visit";
export const DEMO_VISIT_NAME = "Demo visit: old farmhouse";
export const DEMO_VISIT_LOCK = "demo-visit";

/** IMG_2223, the meter cabinet, is not in the list and not in the folder. */
export const DEMO_PHOTO_FILES = ["IMG_2205.jpg", "IMG_2208.jpg", "IMG_2213.jpg", "IMG_2214.jpg", "IMG_2224.jpg", "IMG_2233.jpg", "IMG_2237.jpg", "IMG_2248.jpg", "IMG_2291.jpg"];

export const isDemoVisit = (visit: Pick<VisitRow, "createdBy">): boolean => visit.createdBy === DEMO_VISIT_CREATOR;

/** Works from src/visits (development) and from dist (the bundled server): both sit two or one level below assets. */
async function readDemoAsset(fileName: string): Promise<Uint8Array> {
  for (const base of ["../../assets/demo-visit/", "../assets/demo-visit/"]) {
    try {
      return new Uint8Array(await readFile(fileURLToPath(new URL(base + fileName, import.meta.url))));
    } catch {
      // try the next place
    }
  }
  throw new Error(`Demo photo ${fileName} was not found.`);
}

/**
 * The newest demo visit that is young enough to hand out again, or null. One whose run failed is passed over,
 * so a failure does not keep everybody on a broken visit until it has aged out.
 */
export async function recentDemoVisit(store: ClickHouseStore, maxAgeMs: number, now: () => number = Date.now): Promise<VisitRow | null> {
  if (maxAgeMs <= 0) return null;
  // listVisits is newest first.
  const young = (await store.listVisits()).filter((visit) => isDemoVisit(visit) && now() - Date.parse(visit.createdAt) < maxAgeMs);
  for (const visit of young) {
    if ((await latestRun(store, visit.visitId))?.status !== "failed") return visit;
  }
  return null;
}

/** Makes the visit with its photos and transcript, like a consultant who has just uploaded. Starts no run. */
export async function seedDemoVisit(partners: Pick<Partners, "store" | "storage">): Promise<VisitRow> {
  const visit: VisitRow = {
    visitId: newId("v"),
    name: DEMO_VISIT_NAME,
    checklistJson: JSON.stringify(exampleChecklist),
    homeownerPhone: null,
    address: null,
    createdAt: new Date().toISOString(),
    createdBy: DEMO_VISIT_CREATOR,
  };
  // Read everything before the first write, so a missing file leaves no half-made visit behind.
  const files = await Promise.all(DEMO_PHOTO_FILES.map(async (fileName) => ({ fileName, data: await readDemoAsset(fileName) })));
  const segments = meetingSegments(visit.visitId, TranscriptSchema.parse(transcriptJson));
  const photos = await Promise.all(files.map((file) => storeUploadedPhoto(partners, { visitId: visit.visitId, data: file.data, mimeType: "image/jpeg", fileName: file.fileName, origin: "upload" })));
  await partners.store.insert("visits", [visit]);
  await partners.store.insert("photos", photos);
  await partners.store.insert("transcript_segments", segments);
  return visit;
}
