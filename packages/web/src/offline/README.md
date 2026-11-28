# Offline mode

Basements and plant rooms often have no signal. The app keeps working there and sends everything once the
phone is back online.

| File | What it does |
| --- | --- |
| `network.ts` | Whether the server can be reached. Every API call reports how it went, and `/api/health` is asked every 10 seconds while it cannot. |
| `queue.ts` | The outbox logic: order, retries, what counts as "try later" and what as "turned down". No browser needed, see `queue.test.ts`. |
| `outbox.ts` | The app's one outbox: `queue.ts` stored in IndexedDB and sent with the API. `enqueue(job)` and `isOffline(error)` are what pages use. |
| `overlay.ts` | Shows answers given offline on top of the last copy of the visit. |
| `visitCache.ts` | Keeps the visit list and each visit on the phone. The network is asked first, the copy is used only when the server is out of reach. |
| `useOutbox.ts` | React hooks: `useOnline()`, `useOutbox()`, `useVisitJobs(visitId)`. |
| `../components/OfflineBar.tsx` | The strip under the header: offline, sending, sent, or not accepted. |

The service worker (Workbox, set up in `vite.config.ts`) keeps the app itself and every photo that was seen.

## What works offline

- Opening the app, the visit list and any visit that was loaded before. The newest eight visits are fetched in
  the background when the list loads, so they open even if they were never opened on this phone.
- Answering items, removing a photo from a slot, the guided camera (its on-phone checks decide alone),
  bulk photos, the transcript file, voice notes, and "Fill the checklist".
- Not offline: starting a new visit, asking the homeowner, and the live run progress. They need the server.

## Making another call survive a dead spot

```ts
try {
  await editItem(visitId, itemId, edit);
} catch (error) {
  if (!isOffline(error)) throw error;
  await enqueue({ kind: "edit", visitId, itemId, edit });
}
```

A new kind of work is a new member of `Job` in `queue.ts` and a new case in `send` in `outbox.ts`.

## Sending

Oldest first, one at a time: when the connection comes back, when the app comes to the front, and every 15
seconds while something waits. After slot photos and voice notes the server re-checks the item by itself; when
it could not (another re-check was still going) a full run is queued behind them, so nothing captured offline
stays unprocessed.

A job is removed only after the server answered. If the answer is lost on the way, the job is sent again, so a
photo can in rare cases arrive twice. Signing out clears the saved visits and photos, never the outbox.
