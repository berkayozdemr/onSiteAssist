import { describe, expect, it } from "vitest";
import { cameraPhotoSettled, cameraOpenedFromChecklist, checklistViewRestored, checklistViewToRestore, rememberChecklistView, type ChecklistView } from "./checklistView";

const view: ChecklistView = { visitId: "v1", filter: "missing", scrollY: 1840, anchor: { id: "item-roof", top: 212 } };

describe("checklist view kept across the camera", () => {
  it("gives the view back after the camera of the same visit", () => {
    rememberChecklistView(view);
    cameraOpenedFromChecklist("v1");
    expect(checklistViewToRestore("v1")).toEqual(view);
  });

  it("gives nothing back once the checklist has used it", () => {
    rememberChecklistView(view);
    cameraOpenedFromChecklist("v1");
    checklistViewRestored();
    expect(checklistViewToRestore("v1")).toBeNull();
  });

  it("gives nothing back when the camera was not opened", () => {
    checklistViewRestored();
    rememberChecklistView(view);
    expect(checklistViewToRestore("v1")).toBeNull();
  });

  it("does not carry a view over to another visit", () => {
    rememberChecklistView(view);
    cameraOpenedFromChecklist("v2");
    expect(checklistViewToRestore("v2")).toBeNull();
    expect(checklistViewToRestore("v1")).toBeNull();
  });
});

describe("a photo the camera has just uploaded", () => {
  const photo = { itemId: "cabinet", partId: "open", photoId: "p_new" };
  const slot = (photoIds: string[]) => ({ items: { cabinet: { type: "Image", parts: { open: { photoIds } } } } });
  const visit = (output: unknown, analyzedAt: string | null, run: string) => ({ output, photos: [{ photoId: "p_new", analyzedAt }], run: { runId: "r1", status: run } }) as never;

  it("is still being checked while the run is going and the slot has not got it", () => {
    expect(cameraPhotoSettled(visit(slot([]), null, "running"), photo)).toBe(false);
    expect(cameraPhotoSettled(visit(slot([]), "2026-01-01T00:00:00Z", "running"), photo)).toBe(false);
    // The run of this photo has not written its first event yet, so the last run still reads as completed.
    expect(cameraPhotoSettled(visit(slot(["p_old"]), null, "completed"), photo)).toBe(false);
  });

  it("is settled once the slot holds it, or the run ended without it", () => {
    expect(cameraPhotoSettled(visit(slot(["p_new", "p_old"]), "2026-01-01T00:00:00Z", "running"), photo)).toBe(true);
    expect(cameraPhotoSettled(visit(slot([]), "2026-01-01T00:00:00Z", "failed"), photo)).toBe(true);
  });
});
