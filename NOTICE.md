# Notice: what the license covers

The code in this repository is under the [MIT License](LICENSE).

Some files were provided by Reonic for the Big Berlin Hack challenge. They are **not** ours and the MIT License does **not** cover them. They are in the repository so that the jury can run the app and the evals. Do not reuse them elsewhere without asking Reonic.

| Files | What they are |
| --- | --- |
| `packages/shared/checklist.types.ts` | Reonic's checklist format, unchanged |
| `packages/shared/fixtures/checklist.example.en.json`, `eval/checklists/example.en.json` | Reonic's example checklist |
| `eval/checklists/conditional.en.json` | The same checklist with show and hide rules added by us |
| `packages/server/assets/sample-visit/transcript.json` | One of Reonic's example transcripts |
| `packages/server/assets/sample-visit/*.jpg`, `eval/authoring/reonic/*.jpg` | Reonic's example photos |
| `eval/visits/*/photos/*.jpg` | Mostly Reonic's example photos, re-encoded. `visit.json` in each visit says where every photo comes from |

Everything else is ours:

- The transcripts in `eval/visits/` were written by hand by the team.
- The photos in `eval/generated/` and `eval/hard-photos/` were generated with AI image models for testing.
- No photo shows a real customer, and every name, phone number, email address and IBAN in the fixtures and tests is made up.

Third-party libraries keep their own licenses. They are listed in [docs/stack.md](docs/stack.md).
