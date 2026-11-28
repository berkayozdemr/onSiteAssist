# Checklist app

The consultant-facing pages: `pages/VisitList.tsx` and `pages/Checklist.tsx`. They talk to the routes in
`packages/server/src/visits` and check every reply against the schemas in `@onsite/shared` (`api.ts`).

| File | What it shows |
| --- | --- |
| `UploadPanel` | Bulk photo upload (shrunk on the phone first, six per request), the transcript file and the run button. |
| `RunProgress` | Live progress of a run, one line per pipeline step. Fed by `hooks/useRun.ts` over Server-Sent Events. |
| `FlagList` | The risk flags, most serious first, each with its evidence. |
| `ItemCard` | One checklist item: value, status badge, confidence, an evidence preview, the conflict sides next to each other, inline editing, and the fix actions. |
| `EvidenceList` | The evidence drawer's content: photos with caption and quality note, quotes with timestamp and the lines around them, web links. |
| `MeasureSheet` | The sheet behind the options next to a measurement field (Take photo, Type, Measure by location). `ItemCard` shows the options on items that `measureKeysForItem` recognises. |
| `MeasureTool` | One photo, full screen, with two draggable lines: the known length (amber) and the distance (green). Shows the value, its tolerance and the confidence live. |
| `AskHomeowner` | Drafts the SMS for one open item, lets the consultant edit it, and sends it on a tap. |
| `VoiceNoteButton` | Records a spoken fix for one item and sends it. |
| `OfflineBar` | The strip under the header that says whether work is kept on the phone, on its way, or was not accepted. See `../offline/README.md`. |
| `Sheet`, `Lightbox`, `Thumb`, `StatusBadge`, `Ring`, `Icon` | Building blocks. `StatusBadge.tsx` is the one place for status labels and colours. `Ring.tsx` draws progress as a ring: `StatusRing` split by status, `ProgressRing` for one value. |

## Fixing an item

- A photo slot links to the guided camera with `cameraLink` from `../camera/link`. The camera comes back to
  `/visits/:visitId` with `{ camera: { itemId, partId, photoId, runId } }` in the router state. The checklist
  then follows that run, scrolls to the item and highlights it.
- A flagged Radio, Checkbox or Freetext item offers "Photo" (the photo slots of its segment that could settle
  it), "Say it" (voice note) and "Ask homeowner" (SMS).
- Tapping an option or saving a text is a human edit: `PATCH /api/visits/:id/items/:itemId`. Picking one side
  of a conflict keeps that side's evidence.

## The sample visit

"Load the sample visit" creates `v_sample` from eight of Reonic's photos and transcript 1
(`packages/server/assets/sample-visit`). With a Gemini key it runs through the real pipeline. Without one,
`visits/sample.ts` plays the progress of a run and writes the fixture results, so the app can be shown offline.
