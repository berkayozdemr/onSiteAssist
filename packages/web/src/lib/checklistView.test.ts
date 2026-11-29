import { describe, expect, it } from "vitest";
import { cameraOpenedFromChecklist, checklistViewRestored, checklistViewToRestore, rememberChecklistView, type ChecklistView } from "./checklistView";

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
