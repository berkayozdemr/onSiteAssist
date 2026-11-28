# Guided camera

The camera for one photo slot. It coaches the consultant until the photo is good, uploads it to the slot and
lets the server re-run the pipeline for that item. See architecture section 4.

## Opening it

```ts
import { cameraLink } from "../camera/link";

<Link to={cameraLink({ visitId, itemId, partId, title: slot.title, description: slot.description, problem: answer.reason })}>Retake</Link>
```

The address is `/visits/:visitId/camera/:itemId/:partId` with these query parameters:

| Parameter | Meaning |
| --- | --- |
| `title` | The slot title. Shown on screen and sent to Gemini as the target. |
| `description` | Optional slot description. |
| `problem` | Optional. What was wrong before, for example "Flash glare hides the meter number." |
| `shape` | Optional. Forces an outline (`OverlayShape`). Left out, it is guessed from the title. |
| `auto=1` | Takes the photo by itself once everything has been fine for about a second. Always on for the homeowner. |
| `debug=1` | Shows the live brightness, sharpness and motion numbers, for tuning on a real phone. |
| `minBrightness`, `minSharpness`, `maxMotion` | Override a threshold for this one opening, for tuning. |

After a photo is saved the camera goes back to `/visits/:visitId` with router state
`{ camera: { itemId, partId, photoId, runId } }` (`CameraResult` in `link.ts`). `runId` is null when the photo
was stored but the re-run could not start.

## Two users

`GuidedCamera.tsx` is the camera itself. `pages/Camera.tsx` opens it for the consultant from the address above.
`pages/HomeownerUpload.tsx` opens it for the homeowner behind the link `/h/:token`, with auto-capture on, hints
from `POST /api/h/:token/hint` and the photo sent to `POST /api/h/:token/photo`. The server checks that photo
against the slot; one that is not good comes back with advice and the camera opens again.

## Pieces

| File | What it does |
| --- | --- |
| `frame.ts`, `brightness.ts`, `blur.ts`, `checks.ts` | The on-phone checks: average brightness, variance of the Laplacian, and motion between frames. Five times a second, no network. |
| `shape.ts`, `overlay.tsx` | Picks and draws the outline for the target. |
| `torch.ts` | The flash button. Chrome on Android only; elsewhere the hint says to find more light. |
| `hintClient.ts` | Decides when a frame goes to `POST /api/camera/hint`: checks pass, picture changed, one at a time, at most one every 1.5 seconds, 150 per opening. |
| `speech.ts` | Spoken hints. Plays `audioDataUrl` from the server (Gradium) when present, the browser voice otherwise. `setHintSpeaker` swaps it out. |
| `capture.ts`, `useCameraStream.ts` | Camera stream, frame copies, the full photo and its upload. |

The shutter turns green when brightness, sharpness and the last Gemini reply are all fine. Holding it for
about half a second always takes the photo. When Gemini cannot be reached, the on-phone checks alone decide.
