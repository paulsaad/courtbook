# Dependencies, workflows and deployment safety (4 Dec)

## Website dependencies (`npm audit`, 4 Dec, on `cand/4dec-integration`)

| Scope | Result | Action |
|---|---|---|
| **Runtime** (`--omit=dev`: what ships to Vercel and browsers) | **0** known vulnerabilities | none |
| Dev/CI: typescript-eslint → minimatch (moderate), cross-spawn (critical; Windows command injection, not reachable on Linux CI) | in-range lockfile fix | **#216** (draft): lockfile only, no `--force`; eslint, tsc and vitest pass |
| Dev/test: vitest, @vitest/mocker, tinypool (critical) | only fixed by a **major** vitest upgrade | after the release, separately. Reachable only by running the test runner on untrusted input, which we don't do. Not in the staging candidate |
| App (`mobile/`) | Aux's report "npm audit and Node engine warnings at 558291ec" | Aux |

## Workflows: who can deploy what

| Workflow | Trigger | Can it change anything outside GitHub? |
|---|---|---|
| web-checks, workflow-checks, database-checks | push or PR (any branch) | no. Read-only checks, `contents: read`, no secrets |
| mobile-checks | push or PR | no secrets. **Should-fix (minor):** no top-level `permissions:`. Add `permissions: {contents: read}` |
| web-layout | push to `phase-i-*` only | reads the staging URL and public anon key; no write |
| db-backup | push to `db-backup-staging` only, or manual | backup only, behind an environment |
| staging-db, live-db | manual only | behind the `staging-db` / `live-db` environments (Paul's approval); live only from `main` |
| mobile-build (EAS), mobile-update (OTA) | **manual only** | behind the `eas` / `eas-live` environments (named branches, Paul's approval). The iOS staging OTA freeze stays in force |

**No-deploy candidates** (`cand/*`, `db/*`, `ops/*`, `fix/*`, `docs/*`):
- **Never** reach staging-web or production. `courtbook-staging` builds only `staging-web`, and production is `main`.
- **Never** start an EAS build or OTA update. Those are manual and environment-gated.

**One automatic effect remains:** the main Vercel project `courtbook` builds a **preview** of every pushed branch.
- These previews are behind Vercel Authentication, wired to the staging database, with no cron.
- They are not deployments of staging or live, but they are deployments.
- **Proposed (Paul, later):** an Ignored Build Step in `courtbook` that builds only `main`. The candidate branches then produce no preview at all.

**Secrets**
- Service-role key, Apple key, token-encryption key and cron secret are read only in server files. No `"use client"` file reads a non-public variable. Every library holding a secret imports `server-only` (checked 4 Dec).
- Monitoring scrubs events to fixed messages and allowlisted tags.
- Workflow logs print counts and statuses, never values (`credential-environments.py`, 14 workflows).
