# Security Policy

## Supported versions

Security fixes are provided for the latest released version. Older versions may
continue to work, but they are not guaranteed to receive fixes.

| Version | Supported |
| --- | --- |
| 0.5.x | Yes |
| < 0.5 | No |

## Reporting a vulnerability

Please **do not** open a public issue for a security problem.

Use GitHub's private vulnerability reporting:

1. Open <https://github.com/sr9ch/googleflow_patcher/security/advisories/new>.
2. Describe the issue, the affected version, and the steps to reproduce it.
3. If possible, include a minimal proof of concept and the expected impact.

You should receive an acknowledgement within a few days. Please allow time for
a fix and a coordinated release before publishing details.

## Scope

In scope:

- The extension source in this repository.
- The build and signing scripts.
- The published release artifacts.

Out of scope:

- Google Flow itself, its servers, accounts, quotas or content.
- Browser vulnerabilities.
- Issues that require an already-compromised browser profile.
- The fact that the extension intentionally patches a client-side route guard;
  that behavior is the purpose of the project and is documented in the README.

## Secrets

The repository must never contain AMO API keys, JWT secrets, signing keys or
tokens. If a secret is committed accidentally, revoke it in the AMO developer
hub immediately and open a private advisory so the history can be cleaned up.
