/**
 * The hook between the checklist and the guided camera.
 *
 * Every "fix" button in the checklist links to `cameraPath(visitId, itemId, partId)`, the route that
 * pages/Camera.tsx is mounted on. `itemId` and `partId` name one photo slot (one part of an Image item).
 * When the camera is done it should navigate to `checklistPath(visitId, itemId)`: the checklist then reloads
 * the visit, scrolls to that item and highlights it.
 */
export const cameraPath = (visitId: string, itemId: string, partId: string) =>
  `/visits/${encodeURIComponent(visitId)}/camera/${encodeURIComponent(itemId)}/${encodeURIComponent(partId)}`;

export const checklistPath = (visitId: string, focusItemId?: string) =>
  `/visits/${encodeURIComponent(visitId)}${focusItemId ? `?item=${encodeURIComponent(focusItemId)}` : ""}`;
