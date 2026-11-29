# Documentation

Everything a reviewer needs to judge Site Visit Copilot. Start with the [README](../README.md) for what the app does and how to run it.

## Suggested reading order for the jury

| Time | Read | To learn |
| --- | --- | --- |
| 5 minutes | [README](../README.md) | The problem, the feature tour, the architecture diagram |
| 10 minutes | [pipeline.md](pipeline.md) | How photos and a transcript become a filled checklist, and why the result can be trusted |
| 10 minutes | [evaluation.md](evaluation.md) | How we measured it, the results, and where it still fails |
| 5 minutes | [stack.md](stack.md) | Which partner does what |
| 5 minutes | [scalability.md](scalability.md) | Why it serves many visits at once, and how far it is from production |
| 5 minutes | [limitations.md](limitations.md) | What is not done |

## All documents

| Document | What is in it |
| --- | --- |
| [architecture.md](architecture.md) | The full design, written before the build and kept as the reference: system, pipeline, guided camera, homeowner loop, data model, cost per visit |
| [scalability.md](scalability.md) | Why it scales, what is in place for production, what is built but not switched on, and the path to a real rollout |
| [pipeline.md](pipeline.md) | The eight steps one by one, every prompt, and how model replies are checked |
| [stack.md](stack.md) | Every partner API, framework, library and tool, with where it is used in the code |
| [api.md](api.md) | The internal REST API, the inbound webhooks, sign-in, roles and limits |
| [integration-api.md](integration-api.md) | The API for a CRM: pushing appointments in, signed webhooks out, OpenAPI file |
| [data-model.md](data-model.md) | The contracts (`Fact`, `Answer`, `Flag`, `Output`) and the ClickHouse tables |
| [evaluation.md](evaluation.md) | Eval method, results and known failures |
| [security-scan.md](security-scan.md) | The Aikido scan, finding by finding |
| [open-source-audit.md](open-source-audit.md) | The check of the git history for secrets and personal data before the repo went public |
| [runbook.md](runbook.md) | Monitoring: where to look, how to read the logs, what each alert means |
| [limitations.md](limitations.md) | Known limitations and what a real rollout still needs |

Elsewhere in the repo:

| Document | What is in it |
| --- | --- |
| [../eval/README.md](../eval/README.md) | The test visits, the answer key format, the scorer |
| [../eval/EDGE_CASES.md](../eval/EDGE_CASES.md) | Every planted case, by kind |
| [../eval/reports/](../eval/reports/) | The raw reports of every eval run |
| [../CONTRIBUTING.md](../CONTRIBUTING.md) | How the work was split into modules, and the code rules |
| [../NOTICE.md](../NOTICE.md) | Which files come from Reonic and are not under the MIT License |
