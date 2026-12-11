# Review packages: #393 and #419 (prepared 11 Dec; neither is merged; merging each needs Paul's separate approval)

Both target `int/pilot-26nov-staging`, currently `27951a1359a0010de7713a875ca3b34c4ba3684f` (tree `9bfcbf011514698baf51f7e4421298152e68f870`).
They do not depend on each other, and they touch disjoint files. Either order gives the same result.

---

## #393 — F-TW1: staging smoke and cancel checks independent of the wall clock (test harness only)

| | |
|---|---|
| Head | `8f145d160669c9eff88ab0d5cf0cb93969dbcb30` (branch `test/080-time-independent-checks`, 4 commits) |
| PR base when opened | `dd4b627c69b05e94a3fdc48f8ef3b886c27b6fa2`; int has moved 9 commits since, none touching these files |
| Expected merge tree | **`b7e1d409956d18622dc91793efde75128ca0c85d`** (`git merge-tree --write-tree 27951a13 8f145d16`; no conflict) |
| Merge result vs int | exactly the 8 files below, nothing else |

**Changed files** (+334 / −53):

| File | Change |
|---|---|
| `supabase/tests/lib/temp_club.sh` | new: each script creates its own temporary demo club in the fixed-offset zone where "now" is near local noon |
| `supabase/tests/staging_smoke.sh` | uses that club; local times in its zone; S4 window checked positively; clean-up at start, end and on failure; new U1 fingerprint of every real row |
| `supabase/tests/staging_cancel.sh` | the same for the cancellation checks (L) |
| `supabase/tests/m1/m1_0126_verify_cases.sh` | K6/K7 setup: blocks start on the club-local day instead of the UTC day (the night-time `SETUP FAILED`) |
| `supabase/tests/staff_moves/activation.sh` | smoke strict: "S4 not run" no longer tolerated |
| `supabase/tests/clock/clock_matrix.sh` | new, LOCAL ONLY: both scripts under libfaketime at chosen instants, plus mutants |
| `supabase/tests/clock/synced_sweep.sh` | new, LOCAL ONLY: server and clients on one synchronized clock |
| `supabase/tests/clock/zone_choice.sh` | new, LOCAL ONLY: the zone choice for every minute of 7 critical days |

**Scope.** Test harness only. No migration, no application code, no workflow file, no secret.

**Original defects:**
- `staging_smoke.sh` S4 and `staging_cancel.sh` L depend on the Beirut wall clock: they report "not run" or fail outside roughly 11:00–19:00 Beirut. This happened in runs #341/#342.
- At 21:31, S4g fails for the wrong reason: its window reaches past the demo club's 23:00 close.
- `m1_0126_verify_cases.sh` fails at night with `SETUP FAILED`. This is the database-regression failure on #397 and #419 at 00:05 UTC.

**Reproduction (11 Dec, local, int `27951a13` scripts, same harness):**

| Instant (Beirut) | Result |
|---|---|
| 00:01 | **FAIL** (S4, L) |
| 13:00 | smoke 58/58, cancel 30/30 |
| 21:31 | **FAIL** (S4g, L) |

CI shows the same: #419's database-regression **failed** at 2026-12-11 00:05 UTC (02:05 Beirut) on `m1/m1_0126_verify_cases.sh` `SETUP FAILED`.

**Fix evidence, on the exact expected merge tree** `b7e1d409` (a local commit with int as first parent; courtbook_test built from it, `run.sh` 404/404):

| Run | Result |
|---|---|
| `clock_matrix` default instants | **18/18**, smoke 59/59 and cancel 31/31 each: 00:01, 03:00, 07:30, 11:00, 13:00, 18:59, 20:01, 21:31, 23:59; year end both sides; Jan and Feb month end; before and after the DST start (2027-03-28, 00:00–01:00 skipped); both 23:30s of the DST end (2027-10-31); summer month end |
| Whole-day sweeps, every hour at :30 | **95/95** across a winter day (2027-01-14), a summer day (2027-07-15), the DST-start day (23 hours) and the DST-end day (25 hours). Two instants first failed because my own interruption test killed their processes; both were re-run and passed. |
| Runner and database time zone | smoke and cancel pass with `TZ`, `PGTZ` and the database default zone set to America/Los_Angeles, Pacific/Kiritimati (UTC+14), UTC, Asia/Beirut and Pacific/Pago_Pago (UTC−11) |
| Interruption | SIGTERM mid-run: the trap cleans up, no temporary club left (smoke and cancel). SIGKILL: the club is left; the next run removes it at start and passes; the fingerprint of every real row is unchanged (`c8edc724…` before and after) |
| Isolation | U1 fingerprints every club, court, price rule, block, staff row, booking, payment and account outside the fixtures, before and after, and must match. The demo club is no longer read or modified. The live-project refusal is unchanged |
| Assertions not weakened | mechanical comparison of every check id and its expected value, int vs #393: smoke 34 ids, cancel 23 ids, **none removed, none added, none with a changed expected value**. In `m1_0126_verify_cases.sh` only the K6/K7 probe *setup* changed (club-local day); both still require the probes to pass |
| Earlier evidence | mutants all caught, `zone_choice`, synchronized sweep 72/72 (PR body) |

**CI:**
- #393's own head: database-regression **success**, run during Beirut 05:33–05:54 (10 Dec 03:33–03:54 UTC); browser-journeys, stage-compat and web success.
- CI on the exact merge result: scratch branch `ci/393-merge-preview`, commit `661730b7696f6be790876413c60df5a67cb1208d` (tree `b7e1d409`, parents int `27951a13` and #393 `8f145d16`, `[no-deploy]`, never to be merged).
  - Database checks were dispatched manually; website and workflow checks ran on the push.
  - Results: **database-regression success** (72 suites, `m1/m1_0126_verify_cases.sh` PASS), browser-journeys, stage-compat, web and credentials success.
  - Both Vercel projects: "Canceled by Ignored Build Step".
  - That run was during the day (11:07–11:31 UTC). The night hours are covered by #393's own CI (05:33 Beirut) and the local matrix.

**Deployment implications:**
- Merging triggers only the ordinary CI on int (database, website and workflow checks; local runners, no secrets).
- Vercel cancels both projects through the Ignored Build Step when the merge title starts with `[no-deploy]`.
- **No staging workflow runs on merge**: `staging-db.yml` is manual only.
- After the merge, the next manual staging `verify` uses the new scripts. They create and remove their own temporary club (`zz-smoke-club`, `zz-cancel-club`) instead of reading and changing the demo club.

**Application behaviour:** none changes.

---

## #419 — record: staging database at 0135

| | |
|---|---|
| Head | `f0adde843ef1f3c0fd21b2036755663ad8a031a9` (branch `ops/080-stage-record-0135`, 1 commit on `27951a13`) |
| Expected merge tree | **`bcd83530ce5d7e71988f7b0b973bf14fd06f72e3`** (no conflict) |
| Changed files | `.github/tests/website-stage-compat/deployed-stages.txt`: one line, `staging=0122` → `staging=0135`. Nothing else |

**Four stages, not to be confused:**

| | Value | Source |
|---|---|---|
| **Actual database stage** (last independently verified) | **0135** | run #345 (`48518120996`, 10 Dec 09:47 UTC, `workflow_dispatch` on int `dd4b627c`, read only) read `staging_meta.applied` from the database itself: `migrations applied: 127 0001_init.sql … 0135_push_token_possession.sql`, and the plan printed `(none: every migration on this branch is applied; highest applied 0135)` |
| **Branch-declared stage** | int: `0122`; `build/080-c9`: `0135`; `cand/080-app-9`: `0122` | `deployed-stages.txt` on each branch |
| **Required stage of the application** | 0.8.0 website and app: at least 0127, by the reviewed stage-compat. 0.9.0: 0140–0143 | stage-compat runs (#397 notes) |
| **Workflow history** | runs #326–#341 applied 0123–0135 on 9 Dec. #341 (`48401733029`) applied 0135 and later failed on a time-dependent smoke section; its log is no longer retrievable (404). | GitHub run list; **not used as proof** |

**Why `build/080-c9` records 0135 while int records 0122.**
- `deployed-stages.txt` is updated by a reviewed commit, not by the workflow that applies migrations.
- The last such commit on int is `383caea0` (6 Dec, 0122).
- The application of 0123–0135 on 9 Dec was recorded in the register (rows 1–14), but no commit updated this file on int.
- On 10 Dec the build guard refused the candidate-9 build because the file said 0122. So the build branch got its own record commit, `9a9dc854` (`staging=0135`), on top of candidate 9. #419 brings int to the same, verified, value.

**Since the verification.** No staging-database workflow has run since #345. Runs since then are mobile builds #19–#23, which never write to the database, and one scheduled mail monitor (skipped). A manual change through the Supabase dashboard cannot be ruled out from GitHub. #412 (stage attestation) is the change that removes this gap.

**CI on #419 (`f0adde84`):**
- stage-compat ×3, browser-journeys, web, layout, checks, credentials: success;
- database-regression: failure, only `m1/m1_0126_verify_cases.sh` `SETUP FAILED` at 00:05 UTC. That is the night fault #393 fixes, unrelated to this file.

**Deployment implications:**
- Only CI on int and Vercel (ignored for `[no-deploy]`).
- It changes what website stage-compat checks int against: 0135 instead of 0122.

**Application behaviour:** none changes.
