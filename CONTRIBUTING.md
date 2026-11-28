# Contributing

Several people and agents build this in parallel. These few rules keep the work from colliding.

## One branch per module, one pull request per branch

1. Branch from the latest `main`.
2. Stay inside your module's files (table below).
3. Open a pull request to `main` early, as a draft if it is not ready. Keep it small and merge often.
4. Before you push: `pnpm typecheck && pnpm test`.
5. Rebase or merge `main` into your branch whenever another module lands.

| Module | Files it owns |
| --- | --- |
| Photo pipeline | `pipeline/02-photo-vision.ts`, `pipeline/03-slot-matching.ts`, their prompts, `partners/gemini.ts`, photo upload and serve routes |
| Transcript pipeline | `pipeline/04-transcript.ts`, its prompt, the transcript route |
| Fill, cross-check, flags | `pipeline/01-flatten.ts`, `05` to `08`, `run.ts`, `visibility.ts`, `status.ts`, their prompts, the run and export routes |
| Checklist app | `packages/web` pages and components except the camera, the visit, events and edit routes |
| Guided camera | `packages/web/src/camera`, `pages/Camera.tsx`, `server/src/camera`, the camera hint and slot photo routes |
| Partners | `partners/clickhouse.ts`, `storage.ts`, `gradium.ts`, `vonage.ts`, `tavily.ts`, `server/src/outreach`, `pages/HomeownerUpload.tsx`, the outreach and webhook routes |
| Test visits | `eval/`, `pages/EvalDashboard.tsx`, the eval routes |

All paths without a package are under `packages/server/src/`.

## Shared files

Some files are touched by everyone. Handle them with care:

- **`packages/shared`** is the contract. Adding an optional field or a new fact key is fine: do it in your pull request and say so in its description. Renaming or removing a field, a status, a fact key or a rule id breaks other modules, so ask in the project chat first.
- **`packages/server/src/index.ts`** holds every route as a one-line stub. Replace only your own lines, and put the handler code in your module's folder so the diff in `index.ts` stays one line per route.
- **`packages/server/src/config.ts` and `.env.example`**: add new settings to both, in the same pull request.
- **`packages/server/db/schema.sql`**: only add tables or columns. Never change the meaning of an existing column.

## Code rules

- Check every Gemini reply against a Zod schema before using or storing it.
- Take partner clients from the `Partners` object that is passed in. Do not create a client or read `process.env` inside a step, so tests can pass fakes.
- A step that is not built yet throws `NotImplementedError`. Do not return made-up data from a stub.
- Build against the sample visit in `@onsite/shared/fixtures` until the step before yours exists.
- Use the fact keys in `factKeys.ts` only. Model output with an unknown key or a badly written value is dropped.

## Keys

Never commit a key and never paste one into a chat, a pull request or a doc. Keys go into your local `.env`, which is git-ignored, and into the Cloud Run service. If a key leaks, tell the team at once and rotate it.
