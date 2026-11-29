# Aikido report: 0 open issues

Aikido Security scans this repository on every push to `main`: open-source dependencies, static analysis (SAST),
secrets in the history, infrastructure as code, and its AI code analysis. On 29 November 2026 the repository page
showed **0 open issues**.

![Aikido repository page of onSiteAssist with 0 issues](aikido-0-issues.jpg)

Nothing was closed by ignoring it in this work. Every finding of the AI analysis was fixed in code and then closed by
Aikido's own retest, which reads the code again. What each finding was and how it was fixed is in
[security-scan.md](security-scan.md).

## What Aikido's security audit report says

Taken from the report Aikido generates under Reports, Security audit reports, on the same day.

### Findings of the last three months

| Kind | New | False positives | Handled |
| --- | --- | --- | --- |
| AI code analysis | 56 | 0 | 56 |
| Static analysis (SAST) | 22 | 20 | 2 |
| Open-source dependencies | 1 | 0 | 1 |
| Secrets in the source code history | 0 | 0 | 0 |
| Infrastructure as code | 0 | 0 | 0 |
| Malware in dependencies | 0 | 0 | 0 |
| Licenses | 0 | 0 | 0 |

The 20 false positives among the static analysis findings were marked so by Aikido's own review, not by us. The report
also lists one "access controls" item, which is about the Aikido account itself and not about this repository.

### OWASP Top 10 (2025)

| Code | Risk | Measures Aikido reports as in place |
| --- | --- | --- |
| A01 | Broken access control | Application is properly configured. Prevents unauthorized access to resources. Protected against SSRF. |
| A02 | Security misconfiguration | Application is properly configured. |
| A03 | Software supply chain failures | Lockfiles pin the dependencies. Not affected by malware issues. |
| A04 | Cryptographic failures | Encryption of data at rest. Secure connections. No exposed secret keys. |
| A05 | Injection | Scanned for SQL injection. Prevents remote code execution, CSRF, XSS and command injection. |
| A06 | Insecure design | Monitoring, not fully compliant. |
| A07 | Authentication failures | Prevents bypassing authorization controls and improper certificate validation. |
| A08 | Software or data integrity failures | Lockfiles pin the dependencies. Proper deserialization. |
| A09 | Security logging and alerting failures | Notification integration is enabled. |
| A10 | Mishandling of exceptional conditions | Exceptional conditions are handled properly. |

### What is scanned, and how often

| Kind | Frequency |
| --- | --- |
| Open-source dependencies: 604 JavaScript packages and 3 GitHub Actions | Daily |
| Static analysis of the repository | Daily |
| Infrastructure as code | Daily |
| Secrets in the history of the repository | Daily |
| The deployed domain, for known vulnerabilities | Daily |
| Licenses of 607 packages | Weekly |

## Seeing it yourself

The PDF of this report is made in Aikido under Reports, Security audit reports, Generate Report. The live state is on
the repository page in Aikido.
