# Security scan

Aikido scanned `berkayozdemr/onSiteAssist` on 28 Nov 2026 (code, dependencies, secrets and the GitHub workflow). It
reported 6 grouped findings with 17 places in the code. No secrets were found in the repository. This page says what each
finding is, whether it is real, and what was done.

| # | Finding | Aikido severity | Verdict | What was done |
|---|---|---|---|---|
| 1 | Third-party GitHub Actions should be pinned (`ci.yml`) | High | Real | Fixed. All three actions are pinned to a commit. |
| 2 | `actions/checkout` keeps Git credentials (`ci.yml`) | Low | Real | Fixed. `persist-credentials: false`. |
| 3 | Possible SQL injection by string concatenation (3 places) | High | Not real | Nothing to change. Aikido's own review also marks all three as false positives. |
| 4 | Possible file inclusion by reading a file, TypeScript (10 places) | High | Not real | Nothing to change. Aikido's own review also marks all ten as false positives. |
| 5 | Possible file inclusion by reading a file, Python (`eval/authoring/build_visits.py`) | Medium | Not real | Nothing to change. |
| 6 | `react-router` 7.18.7, uncaught exception (AIKIDO-2026-887720) | Low | Does not reach us | Left open. See below. |

## The two that were real

**1. Actions pinned to a tag.** `uses: pnpm/action-setup@v4` runs whatever the `v4` tag points to today. If that
repository were taken over, the tag could be moved to code that reads our build. The workflow now names the exact commit
of each action, with the release in a comment. Our CI has no secrets and a read-only token, so the risk was small, but the
fix is free. To update an action later, change the commit and the comment together.

**2. Checkout keeps the token.** By default `actions/checkout` leaves the workflow's token in `.git/config`, where every
later step can read it. Our steps never push, so the token is no longer kept.

## Why the others are not real

**3. SQL injection.** The scanner flags any query built with a template string.
- `eval/src/clickhouse.ts` lines 79 and 80 put `config.database` into an `INSERT`. That value comes from our own
  environment, not from a request. The rows themselves go in the request body as JSON, not into the SQL text.
- `packages/server/src/partners/clickhouse.ts` line 222 puts a column name into a `WHERE`. The name is picked in code
  from a fixed list. The value a caller sends is passed as a bound parameter (`{value:String}`).

**4. File reads in TypeScript.** The scanner flags every `readFile` and `writeFile` whose path is a variable.
- `packages/server/src/partners/storage.ts` is the only one a request can reach. When writing, the path is built from our
  own ids with everything except letters, digits, `_` and `-` replaced. When reading, the resolved path must lie inside
  the photo folder or the call is refused. In production photos are in a bucket and this code does not run.
- `packages/server/src/visits/sample.ts` reads sample photos whose names are a fixed list in the code.
- The other seven are in `eval/` and `packages/server/scripts/`. These are tools a developer runs by hand on their own
  files. They are not part of the server.

**5. File reads in Python.** `eval/authoring/build_visits.py` builds the eval fixtures. A developer runs it by hand and
it reads files from the repository. It is not deployed.

## Left open

**6. react-router.** The flaw is in `createRequestHandler`, the part of react-router that answers requests on a server.
A badly encoded address makes it throw. We use react-router only in the browser, to switch pages; our server is Hono and
never loads it. So nothing an attacker sends can reach that code. The fix is in 8.5.1 only, and there is no fixed 7.x
release, so closing the finding means a major upgrade of the router. That is worth doing as normal maintenance, in its
own change with a full click-through of the app, not as a security fix.

## Also checked

`pnpm audit --prod` reports no known vulnerabilities in what the server and the web app ship. The full audit reports two
moderate ones in build-only tooling (`vite-plugin-pwa` > `workbox-build` > `glob` > `minimatch`), which never run in
production.

## Scanning again

Aikido rescans on every push to `main`. After this change, findings 1 and 2 should close on their own. Findings 3 to 5
are already ignored by Aikido's own review. Finding 6 can be set to "ignore" in Aikido with the reason above, or left
until the router is upgraded.
