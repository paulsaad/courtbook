# One screenshot: repository-level Actions secrets (names and dates only)

**Read only. Changes nothing.** No value is ever shown by GitHub on this page, so nothing secret is captured.

## Why

A secret stored at **repository level** is handed to any workflow, on any branch, that names it. The three environment
screenshots (13 Dec) cannot show these. A session working through your GitHub access can push a modified workflow to an
unprotected branch (it has done so for reviewed work: `staging-db.yml` on `prep/090-final`, commit `c48cc2c0`), so a
staging database password or service key left at repository level would be readable that way. This page is the only
place that tells.

## Steps (desktop browser)

1. Open https://github.com/paulsaad/courtbook and sign in as `paulsaad`.
2. Click **Settings** (top bar of the repository, gear icon; if hidden, open the `…` menu at the right of the tabs).
3. In the left column, under **Security**, click **Secrets and variables**, then **Actions**.
4. Stay on the **Secrets** tab (not Variables). The page shows two lists:
   - **Environment secrets** — a link/summary per environment (already covered by your 13 Dec screenshots);
   - **Repository secrets** — a table with **Name** and **Last updated**.
5. Scroll so the whole **Repository secrets** table is visible (zoom the browser out if needed).
6. Take **one** screenshot of that table. If it does not fit, two screenshots, overlapping by one row.
7. Optional, same page: click the **Variables** tab and screenshot the **Repository variables** table (names and values
   are shown there; variables hold no secrets in this project — expected `DAILY_STAGING_BACKUP` absent or `off`).

Do **not** click any secret name (the edit page offers *Update* / *Remove*; nothing is needed there).

## What I compare it with

| Name at repository level | Verdict |
|---|---|
| `STAGING_ANON_KEY`, `STAGING_SUPABASE_URL` | acceptable (public client values; `web-layout.yml` uses them without an environment) |
| `EXPO_TOKEN`, `SENTRY_*` | acceptable for now (build and error reporting; listed for the record) |
| `STAGING_DB_URL`, `STAGING_SERVICE_ROLE_KEY`, `STAGING_TESTER_PASSWORD` | **must move** to the environments that use them (step 7 of `BACKUP-READINESS-FINAL-13DEC.md`), one at a time, each after my static check |
| any `LIVE_*`, `BACKUP_PASSPHRASE` | **must not be there** — tell me at once; nothing else is done until it is resolved |
| anything else | I list it and say which workflow uses it |

## What you will see if all is as expected

A short table with only public or build names, each with a date. Send the screenshot here; I record the names (never a
value) in the backup readiness document.
