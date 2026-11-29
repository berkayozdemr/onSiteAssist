# Open source audit

A check of the whole git history for secrets and personal data, done on 28 November 2026 before the repository was made public.

**Result: no secret was found in any commit on any branch.** Four things that are not secrets are worth knowing and are listed under [Findings](#findings).

## What was checked

| Scope | How |
| --- | --- |
| All 169 commits on all 27 branches | Every version of every text file that was ever committed (1,175 file versions), not only the current files |
| File names | Any file ever added that looks like a secret: `.env` files, key files, certificates, service account files |
| Key patterns | Google API keys, Google OAuth tokens, private keys, JSON Web Tokens, AWS keys, GitHub tokens, Slack tokens, and the key formats of Tavily and Gradium |
| Assigned values | Every line that gives a value to a name containing `KEY`, `SECRET`, `PASSWORD`, `TOKEN` or `ACCESS_CODE` |
| The live access code | Searched by its first characters |
| Long random strings | Every quoted string of 32 or more characters |
| Addresses with a password or a key inside | For example `https://user:password@host` |
| Email addresses and phone numbers | Every one in the history, checked by hand |
| All 258 images | Metadata, for GPS positions |
| Commit metadata | Author and committer names and email addresses |

No scanner such as gitleaks was available in the environment, so the check was done with pattern searches over the full history. Aikido's secret scan of the repository, which runs on every push, also reports no secrets (see [security-scan.md](security-scan.md)). GitHub's own secret scanning starts by itself once the repository is public.

## Findings

### No secrets

- No `.env` file was ever committed. Only `.env.example`, which has empty values. `.gitignore` has excluded `.env` and key files since the first commit that added code.
- No API key, password, token or private key in any commit.
- The live access code is not in the history.
- The strings that look like keys are test values, for example `"gradium-key"`, `"tavily-key"` and a made-up Google key in a test of the log scrubber.
- The 64-character strings are test fixtures (`1111…`, `2222…`), and the UUIDs are Reonic's checklist item ids.

### No personal data in fixtures

- Every email address is on a reserved example domain (`example.com`, `installer.example`, `crm.example`).
- Every phone number is a placeholder (`+49 170 1234567`, `+49 000 0000000`, `+49 151 0000000` and similar). None was taken from a real person.
- The names in transcripts and fixtures are invented (Familie Schmidt, Müller, Max Weber).
- The power of attorney photo in the test set was generated and carries an obviously fake IBAN.
- No image carries a GPS position.

### Four things that are not secrets

| # | What | Where | What to do |
| --- | --- | --- | --- |
| 1 | **A private email address in commit metadata.** Eight of the commits carry the author's personal Gmail address as author or committer. The rest use GitHub's no-reply address | Commit metadata, visible to anyone who clones a public repository | Accept it, or rewrite history before going public. For future commits: GitHub, Settings, Emails, "Keep my email addresses private" |
| 2 | **Reonic's example data.** The example checklist, the checklist types, one example transcript and the example photos are in the repository, and Reonic gave them out for this hackathon only | See [NOTICE.md](../NOTICE.md) for the list | The MIT License does not cover them, and `NOTICE.md` says so. If Reonic does not want them public, they have to be removed, also from the history |
| 3 | **The live address and the Google Cloud project id** | `README.md`, `docs/runbook.md` | Neither gives access. The app is behind a sign-in, and a project id is not a credential. Remove them if you do not want them known |
| 4 | **A screenshot with a webhook signing secret** | Not in the repository. It is in the project's screenshot folder (`crm-integration/admin-integrations.png`) and was left out of the README on purpose | It comes from a local test with an in-memory store, so it most likely opens nothing. Do not publish that screenshot elsewhere without blurring it |

## Recommendation on rotating keys

Nothing in the history forces a rotation. It is still good practice to rotate after a hackathon, because the keys were shared between people and pasted into more than one machine:

- the shared access codes (`ACCESS_CODE`, `ADMIN_ACCESS_CODE`), since the jury gets one
- the Gemini, Vonage, Gradium and Tavily keys and the ClickHouse password, when the hackathon is over

Change the value in `.env` and run `./scripts/deploy.sh`. The script adds a new version to Secret Manager.

## Checking again

```bash
# every file name ever committed that looks like a secret
git log --all --diff-filter=A --name-only --format= | sort -u | grep -iE '(^|/)\.env|\.pem$|\.key|service-account|credentials'

# key patterns in every version of every file
git log --all -p --no-color | grep -nE 'AIza[0-9A-Za-z_-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}|ya29\.|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,}'

# or, with a scanner installed
gitleaks detect --source . --log-opts="--all"
```
