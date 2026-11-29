import type { VisitDetail } from "@onsite/shared";
import type { Filter } from "./checklist";

/**
 * Where the installer was in a checklist: the filter, and how far down. The checklist page is taken off the
 * screen while the guided camera is open, so this is kept here and put back when the camera closes, whichever
 * way it closes: a saved photo, the close button, or the phone's back button.
 */
export type ChecklistView = {
  visitId: string;
  filter: Filter;
  scrollY: number;
  /** The first item below the sticky bar and where its top edge was on screen. Survives a banner that changes the page height. */
  anchor: { id: string; top: number } | null;
};

let view: ChecklistView | null = null;
let cameraOpen = false;

/** The checklist calls this whenever the filter or the scroll position changes. */
export function rememberChecklistView(next: ChecklistView): void {
  view = next;
}

/** The camera page calls this when it opens from the checklist of `visitId`. */
export function cameraOpenedFromChecklist(visitId: string): void {
  cameraOpen = view?.visitId === visitId;
}

/** The view to put back, when the checklist of `visitId` opens right after its camera. Otherwise null. */
export function checklistViewToRestore(visitId: string): ChecklistView | null {
  return cameraOpen && view?.visitId === visitId ? view : null;
}

/** The checklist calls this once it is on screen again, so a later visit to the page starts fresh. */
export function checklistViewRestored(): void {
  cameraOpen = false;
}

/** A photo the guided camera has just uploaded for a slot. The server is still looking at it. */
export type CameraPhoto = { itemId: string; partId: string; photoId: string };

/**
 * True once the checklist shows what became of a camera photo, so the page can stop asking the server: the photo
 * sits in its slot, or it was looked at and no run is going any more (the slot did not take it, or the run failed).
 */
export function cameraPhotoSettled(visit: Pick<VisitDetail, "output" | "photos" | "run">, photo: CameraPhoto): boolean {
  const item = visit.output?.items[photo.itemId];
  if (item?.type === "Image" && item.parts[photo.partId]?.photoIds.includes(photo.photoId)) return true;
  const analysed = visit.photos.some((entry) => entry.photoId === photo.photoId && entry.analyzedAt !== null);
  return analysed && visit.run?.status !== "running";
}
