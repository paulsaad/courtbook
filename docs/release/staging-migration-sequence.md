# Staging migration sequence for the 0.6.0 release: exact runs (4 Dec)

**Status:** prepared for the release approval. Nothing here is authorized. Every run needs Paul's approval of the `staging-db` environment in GitHub, and the steps marked MG also need that migration's typed phrase. Main never approves an environment.

**Target:** staging project `pwznauyioqykdwodwpvx` only. The workflow refuses the live project.

**Where staging is now:** the last read, staging-db runs #274 and #275 (2 Dec), showed `migrations applied: 97 0001_init.sql … 0102_chat_notices_without_text.sql`. No staging-db run has happened since. Step S2 reads it again.

## Before S1 (prerequisites, each already its own approval)

1. **Accepted final candidate.** Aux's `app/cand-060-staging` head, as posted on #199 with its tree, includes #219, #212 and #207, and #229 if it is accepted.
2. **Merged.** The candidate is merged into `int/pilot-26nov-staging` (the branch the `staging-db` environment allows), and `git diff <final head> int/pilot-26nov-staging` is empty. Every run below is started **from `int/pilot-26nov-staging`**.
3. **The website is not deployed yet.** `staging-web` stays at `3d17d7a` until D1, which comes after S15.
   - Checked 4 Dec: the deployed website 3d17d7a and the iOS test build 558291ec were run through `website-stage-compat` and `mobile-stage-compat` at every stage from 0103 to 0114, with 0102 as the reference. Result: 0 missing, 0 regressions, 0 refusals and 0 changes at all 11 stages for both.
   - So the site and app already installed keep working while S3–S14 run.
   - Any other installed staging app build needs the same check, by its commit.
4. **Time window for S14.** S14 runs the full checks. `smoke` S4 needs 11:00–21:30 Beirut, and `cancel` L needs 08:00–20:00 Beirut. Start S14 between **11:00 and 19:00 Beirut (09:00–17:00 UTC)**.

## How to start each run

GitHub → **Actions** → **Staging database** → **Run workflow**. Set:
- **Use workflow from:** `int/pilot-26nov-staging`;
- **action**, **migrations**, **confirm_ref** and **authorize** as in the table. Leave every other field empty.

Then press **Run workflow**. When the run asks, choose **Review deployments → staging-db → Approve and deploy**.

Run one at a time, and wait for each run to finish before starting the next. The workflow allows only one staging run at a time; a newer run that is queued replaces the waiting one.

| # | action | migrations | confirm_ref | authorize (typed exactly) | Expected | Stop if |
|---|---|---|---|---|---|---|
| S1 | *(workflow "Database backup (verified)", source `staging`)* | — | — | — | success, with a verified line and a sha256. Record both | not verified |
| S2 | `check` | — | — | — | target `pwznauyioqykdwodwpvx`; `migrations applied: 97 0001_init.sql … 0102_chat_notices_without_text.sql`; not yet applied: **exactly** 0103, 0104, 0105, 0106, 0107, 0108, 0109, 0110, 0111, 0112, 0114 (11 files) | any other count, number or "out of order" |
| S3 | `apply` | `0103` | `pwznauyioqykdwodwpvx` | *(empty)* | preflight every row ok (mode all); `applied 1 migration(s)`; postcheck ok; demo seed applied; with #229, the notice "10 migration(s) on this branch are still pending" | any `::error` |
| S4 | `apply` | `0104` | same | *(empty)* | the same; 9 pending | any `::error` |
| S5 | `apply` | `0105` | same | `apply 0105 payments on staging` | preflight part 1 ok (it also proves real payments are off); applied; postcheck ok; 8 pending | any `::error` |
| S6 | `apply` | `0106` | same | `apply 0106 payments on staging` | the same; 7 pending | " |
| S7 | `apply` | `0107` | same | `apply 0107 payments on staging` | 6 pending | " |
| S8 | `apply` | `0108` | same | `apply 0108 payments on staging` | 5 pending | " |
| S9 | `apply` | `0109` | same | `apply 0109 payments on staging` | 4 pending | " |
| S10 | `apply` | `0110` | same | `apply 0110 payments on staging` | 3 pending | " |
| S11 | **Hold** (not a workflow): Supabase → project `pwznauyioqykdwodwpvx` → **SQL Editor** → paste all of `supabase/recovery/0111_pause_photo_uploads.sql` → **Run** | — | — | — | one row: `photo_uploads_paused | on` | anything else |
| S12 | `apply` | `0111` | same | `apply 0111 photo pre-approval on staging` | F6 ok (held); F5 is information only; applied; postcheck ok with **P9 still held**; 2 pending | F6 not held, or any `::error` |
| S13 | `apply` | `0112` | same | `apply 0112 apple token storage on staging` | applied; postcheck ok (P7 "0 overdue"); dormant; 1 pending | any `::error` |
| S14 | `apply` | `0114` | same | `apply 0114 payments on staging` | applied; postcheck ok; "nothing on this branch is pending"; then **in the same run**, the web-app build, `api`, `smoke` and `cancel` all pass | any `::error` or FAIL |
| S15 | `check` | — | — | — | `migrations applied: 108 0001_init.sql … 0114_m12_platform_fault_and_owed_back.sql`; not yet applied: none | anything pending |
| S16 | Main: reviewed PR setting `staging=0114` in `deployed-stages.txt` (website and app) | — | — | — | CI stage-compat runs against 0114 | — |

**Without #229**, S3 and S4 would also run the branch's `api` check, and its P section would fail at those two stages: P8 and the later P checks, because `/api/pay/simulate` reads `payments.kind`, which only 0105 adds. The migration itself would still be applied and recorded. S5–S13 would run the full checks too. #229 removes that noise; it changes no migration.

## What the workflow enforces (so a wrong input changes nothing)
- **One number per run** for 0099 to 0114.
- **The order:** `0099 0100 0101 0102 0103 0104 0105 0106 0107 0108 0109 0110 0111 0112 0114`. A number whose predecessors are not all recorded, or one with a later number already recorded, is refused before its preflight.
- **Typed phrases:**
  - 0105–0110 and 0114 need `apply <n> payments on staging`;
  - 0111 and 0112 need their own phrase;
  - a phrase for one number never applies another.
- **Retired numbers** 0094–0098 are refused by file, by name and by record. 0113 has no step and is refused.
- **Each migration** runs in one transaction with its record, after its preflight; its postcheck runs right after.

## If a run stops
| Message | Meaning | What to do |
|---|---|---|
| "preflight failed: nothing was applied" | the database is not in the expected state | stop; send the log to Main |
| "needs … first", "cannot be applied yet", "is out of order" | order refused, nothing applied | stop; run `check`; send it to Main |
| "needs its own authorization" | wrong or missing phrase, nothing applied | retype the phrase exactly and run again |
| "IS APPLIED … but its postcheck failed" | committed and recorded | **do not re-run**; stop; send the log |
| "IS APPLIED (committed and recorded …) although this job did not receive the confirmation" | committed and recorded | **do not re-run**; stop; send the log |
| "failed; it was rolled back" | the database reported the transaction aborted | stop; send the log |
| "the outcome could not be determined" | unknown (#212: never assumed rolled back) | **do not re-run**; run `check`; send both logs |
| "ARE applied … a check after it failed" (S14) | migration fine; a check failed | stop; send the log; nothing is undone automatically |

**Recovery is forward only:**
- 0105–0110 and 0114 stay dormant while every club stays at the desk and real payments are off.
- 0111 stays held; uploads stay paused until #222 is accepted.
- 0112 stores nothing until capture is configured; capture can be paused with `0112_pause_capture.sql`.
- An undo is always a separate approval:
  - 0103: the `undo_0099_0101` action, with migrations = `0103`;
  - the others: their reviewed `supabase/rollback/<n>_down.sql`, never run by this workflow; 0109 has none.

## Evidence for this sequence (local; never staging)
On the final-candidate trial (3e862be7 + #219 + #212 + #207, tree cc76f595; with #229 also applied for the second item):
- `release_set.sh` PASS.
- `staging-release-sequence.sh` PASS: the whole sequence from 0102 with the workflow's own apply step, then the result is compared with a straight build.
- M12, 0111/0112, adversarial, apply-outcome and 0.5.0 rehearsals: PASS.
- `staging-postapply-gate.sh` PASS.
- Stage compatibility of the already-installed site and app: 0 differences at all 11 stages.

Aux reruns release_set and these rehearsals on the exact final head.
