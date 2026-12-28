# Stage s18 (0175–0176, deleted accounts read nothing): release order

The database gate refuses every call of an account whose deletion is requested. An app or website that does not know
`account_closed` shows that person errors instead of "Keep my account". So clients first, gate last.

TWO separate commits, because of the update gate (.github/scripts/stage-attestation-check.mjs: an app update is
published only from a commit whose migration files are EXACTLY staging's):
- **R1, the clients**: the website (dev/128 at `0de062b8`, where 0175 is still a draft file), the app's
  pending-deletion screen and the Arabic wording. NO 0175/0176 in supabase/migrations, app requirement stays s17.
  With 0175 in the tree the app update would be refused until staging has the gate: the wrong way round.
- **R2, the gate**: 0175, 0176, their checks, staging-db wiring (dev/128 from `3f6a34fc`), app requirement s18 (Aux).

Each line is a separate GO from Paul and starts only when the one before it is confirmed.

| # | Step | Owner | Confirmed by |
|---|------|-------|--------------|
| 1 | Reviews: Aux of 0175–0176 and the website; Main of the app branches | both | verdicts on #517 with commit ids |
| 2 | R1 on int; staging stays 0174 | Main | all CI green on that commit |
| 3 | R1 website on staging | Main | `/account-pending` opens; nothing else changes for anybody |
| 4 | R1 app update over the air, Android build 7 and iOS build 8 (fingerprints unchanged) | Aux | update ids; both opened on Paul's phones, with one 24-hour request made and kept |
| 5 | R2 on int | Main | all CI green, including the 73 database suites at 0176 |
| 6 | `closed_reads_check` with `BASELINE=1` | Main | every gap shown |
| 7 | Read-only count of accounts in the 24 hours now (0175's preflight shows it); each named to Paul before going on | Main | the number |
| 8 | Verified backup, 0175; verified backup, 0176 | Main | preflight and postcheck rows all OK |
| 9 | `closed_reads_check` | Main | all passed |
| 10 | Stage attestation and record (the next app update needs it, from R2 or later) | Main | attestation run id |
| 11 | Production, only with the public launch, in the same order: website and store versions, then the migrations | both | the public-launch checklist |

A phone that has not taken the step-4 update, for an account in the 24 hours after step 8: its screens fail to load.
Nothing is lost: the website's pending page keeps or deletes the account, and the app updates itself at the next start.

Turning back: before step 8 there is nothing to undo. After it, 0175's undo removes the gate and the rules at once; no
client needs a change for it (with no gate the new screens are simply shown from the account's own status).
