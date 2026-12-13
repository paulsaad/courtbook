# WS1 — 0.8.0 fixture census discrepancy (push_events 17 → 0, deletion_worker fingerprint)

Main, 13 Dec night. Read-only analysis, local reproduction, corrected census. No staging access, no staging write.

## Verdict

**Explained, not fully proven.** The 17 real `push_events` rows were, on every piece of evidence available, **test-run
push marks removed by the 1-day retention** (hypothesis 2), not real data deleted by the fixture removal (hypothesis 4).
`deletion_worker` changed because its heartbeat columns change on every scheduled run (expected). One link cannot be
proven after the fact: the timestamps of the 17 rows (they are gone, and the census stored only a count and a hash).
Two read-only checks in the morning close most of the remaining gap (below). Until then the register states
"unrelated-data preservation: **passed for the remove transaction (proven); the between-census change explained by
retention (strong, not proven)**".

## Evidence, measured

| # | Fact | Source |
|---|---|---|
| E1 | The remove (#358, 22:01 UTC) ran in **one transaction** that locked every public table, snapshotted every non-fixture row of every public table (incl. `push_events`, `deletion_worker`) *inside* the transaction, deleted, re-snapshotted and compared row-hash multisets (`fx_same`). It committed: no real row changed **during the remove**. | `.github/scripts/device-fixtures/{begin,remove-data,end-remove}.sql`, `closure.sql` (`fx_snap`, `fx_same`) at deployed `e7209cba`; run 49031795295 log ("done … after 0 0 0 0") |
| E2 | Only three code paths delete `push_events`: `push_prepare` (sender; consumes all marks; only reachable through `/api/internal/push/send`, which is inert without `PUSH_ENABLED=1`, has no schedule, push verified off), `push_maintenance` (deletes marks with `at < now() − 1 day`, "never consumed (sender off)"), and the fixture remove (fixture marks only, E1). No trigger on `push_events`, no foreign key to or from it. | `pg_proc` scan, `pg_trigger`, `pg_constraint` on a staging-like build of `e7209cba`; 0135:407 |
| E3 | `push_maintenance` runs on staging every 15 min whether or not push is on: the deletion-retry route (`courtbook-staging`, Vercel schedule `7,22,37,52 * * * *`) calls it, then records the heartbeat `record_deletion_worker_run` (`deletion_worker.last_run_at = now()`, `last_counts`). | `staging-web` `vercel.json`, `src/app/api/internal/deletions/retry/route.ts` lines 165–182; 0086:120 |
| E4 | `deletion_worker` had 1 real row before and after; only its hash changed. That is exactly what a heartbeat does; it also proves the schedule ran between the two censuses (hence `push_maintenance` ran). | census CSVs (count 1 → 1) |
| E5 | Timing. For a real mark to be present at census 1 (#354, 12 Dec 18:11 UTC) and pruned by census 2 (#359, 22:04 UTC), its `at` must lie between ≈ 11 Dec 17:56 and ≈ 21:52 UTC. Staging verify run **#350 ran 11 Dec 18:58–19:07 UTC** (staging_api, staging_smoke, staging_cancel; throwaway accounts created and deleted). Its marks were 23 h 04–23 h 13 old at census 1 and expired at ≈ 19:07 Dec 12, i.e. before retire (20:43) and remove (22:01). No other workflow run touched staging in that window (all others were CI on branches). Use of the staging app or website by a person in that window is not visible here; marks it left would expire the same way. | all workflow runs 11 Dec 17:30–22:30 UTC (API) |
| E6 | Locally, staging_smoke + staging_cancel on a staging-like database leave **14–15 marks**, all naming only their deleted throwaway accounts (orphans); staging_api (not runnable without Supabase's API) adds more. Staging showed 17. Consistent, not exact. | `.github/tests/fixture-census-v2.sh` S0 |
| E7 | Reproduction: with those marks aged 23 h 59 min 40 s at census 1, the schedule's `push_maintenance` + heartbeat + a fixture removal reproduce **exactly** the staging pattern under the census Paul ran (v1): `push_events` real rows N → 0 (young real marks kept), `deletion_worker` hash changed, the other 70 tables unchanged. | S1–S3 |

## The four hypotheses

1. **Fixture-derived but not recognised** — no: the marks named throwaway verify accounts, not fixtures. But the v1
   census *is* weak in one way: a real-looking row naming a fixture-owned row without naming a fixture id (e.g. a report
   of a fixture message) is counted as real. Fixed in v2 (transitive ownership, test V4).
2. **Expired events removed by maintenance** — yes, on all available evidence (E2–E7).
3. **Trigger / FK cascade** — excluded: no trigger, no FK on `push_events`; the remove's cascades are inside E1's check.
4. **Unrelated rows deleted** — excluded *for the remove transaction* (E1, proven). For the 4 h between the censuses,
   excluded for every code path (E2); only an out-of-band manual delete (SQL editor) could not be excluded by code
   review — nobody reported one.

## Corrected census (v2) and the comparison

- `fixture_census_v2_080.sql`, `fixture_census_v2_090.sql` — one read-only SELECT each (no temp objects, no writes; a
  test greps for write verbs). Same body; only the seed differs.
  - **Transitive ownership**: a row naming a seed id, or naming the id of any row already fixture-owned, is
    fixture-owned (recursive; follows every uuid reference with or without a foreign key: marks, conversation heads,
    reports, notices). FKs to non-uuid keys exist only to reference data (sports, geography) — not fixture-owned.
  - **Schedule-aware**: `deletion_worker` hashed without `last_run_at`, `last_counts`; the seven retention tables of the
    deployed schema (`push_events` 1 d, `push_token_challenges` 1 d, `push_challenge_ledger` 2 d, `push_outbox` 7 d,
    `notice_read_audit` 30 d, `push_devices` 90 d, `notice_failures` 90 d) listed row by row as hash + timestamp
    (no content).
- `compare_census_v2.py before.csv after.csv [--expect-no-fixtures]` — PASS only if every real-row difference is
  explained: fixture rows going away; a retention row gone **only if** its time + retention ≤ the AFTER census time.
  Anything else is UNEXPLAINED (FAIL).
- `.github/tests/fixture-census-v2.sh` — **19 of 19** (S0–S5 reproduction; K1–K9 deliberate breakage, each caught:
  young real mark deleted, real notification deleted, real message deleted, heartbeat row deleted, real game edited,
  real player removed from a game, fixture rows left behind, censuses in the wrong order, 23-h-old marks gone 1 s later;
  V1–V4). `.github/tests/staging-club-fixture-090.sh` T2c: v2 PASS across 0.9.0 load → retire (23 of 23).

Limitation stated: v2 cannot tell, inside an expired retention row, whether it was pruned or deleted by someone else;
it only proves nothing real went that the rules did not allow. Rows of `player_photo_uploads` (deleted by the user's own
next upload) and the deletion worker's account processing are real-activity changes: v2 reports them as UNEXPLAINED,
correctly, because they are real changes.

## Safe next diagnostics (read only; Paul, morning)

1. Supabase SQL editor on **staging**, read only:
   `select last_run_at, last_counts -> 'pushRetention' as retention from deletion_worker;`
   Expected: `last_run_at` within the last ~30 min; `retention` a map with `events` (0 or a small number). Proves the
   schedule and the prune are live now.
2. Same editor: `select count(*) filter (where at < now() - interval '1 day 30 minutes') as overdue, count(*) as total from push_events;`
   Expected `overdue = 0`.
3. Optional, time-limited (Supabase keeps API logs about 1 day on the free plan — before ≈ 19:00 UTC 13 Dec):
   Supabase → Logs → API gateway, search `push_maintenance`, 12 Dec 18:30–20:00 UTC. Expected one POST about every
   15 min (19:07, 19:22 … with Vercel's delay). The log does not show how many rows were pruned.
4. For every future fixture campaign: run census v2 **immediately** before and after, and compare with the script;
   the remove's in-transaction check (E1) stays the primary proof.

No staging write, no repeat of retirement or removal, no instruction to sign into removed fixture accounts.

## Reconciliation, 13 Dec (successor proposal) — two separate claims, two separate strengths

| Claim | Evidence | Strength |
|---|---|---|
| **T. The fixture removal deleted or changed no real row.** | #358 ran in one transaction that locked every public table, hashed every non-fixture row of every public table (incl. `push_events` and `deletion_worker`) inside that transaction before and after the deletes, and committed only because both multisets were equal (`fx_same`). Retire (#355) deletes only fixture accounts' Auth sessions and refresh tokens (no public table). The checks #354/#356/#359 are read-only. | **Proven** (direct, in-transaction) |
| **S. The 17 `push_events` rows that disappeared between the census before (18:11 UTC) and after (22:04 UTC) were removed by the scheduled 1-day retention.** | Only three code paths delete `push_events` (sender, retention, fixture remove); the sender cannot run (push off, no schedule); the remove is excluded by T; the 15-minute schedule ran in that window (`deletion_worker` heartbeat changed); the only staging run whose marks fit the window by age is #350 (11 Dec 18:58–19:07 UTC); a local reproduction gives exactly the observed pattern. | **Plausible, consistent with every piece of evidence, not proven.** The rows' timestamps are gone and the census recorded only a count and a hash. A manual delete in the SQL editor in that window cannot be excluded by code review. |

What the pending read-only staging queries can and cannot show:

| Query | If the answer is… | It shows | It does not show |
|---|---|---|---|
| `select last_run_at, last_counts -> 'pushRetention' from deletion_worker;` | `last_run_at` within ~30 min | the schedule and the retention step are running now | that they removed these 17 rows |
| `select count(*) filter (where at < now() - interval '1 day 30 minutes') as overdue, count(*) as total from push_events;` | `overdue` = 0 | marks older than a day are being removed now | which rows were removed on 12 Dec |
| either | `last_run_at` stale, or `overdue` > 0 | **the retention is NOT running**: then S loses its mechanism and the 17 rows are **unexplained** | — |

Supabase's API log (kept about one day: until ≈ 19:00 UTC 13 Dec for the 19:00–19:40 UTC 12 Dec calls) can show
`push_maintenance` calls in that window — again the mechanism, not the rows.

**Register wording (proposed):** "Unrelated-data preservation by the fixture operations: **PASS (proven in-transaction)**.
Change between the two censuses: 17 `push_events` rows (internal notification marks: a kind code, an account or game id and a timestamp, no message content;
push is off, so no alert was lost) and the worker heartbeat; **explained as scheduled retention, not proven**; closed as
accepted only if the two queries show the retention running." For future campaigns, census v2 immediately before and
after each operation, and `compare_census_v2.py`, separate the two claims by construction.

## Closure, 13 Dec (the two read-only queries are done; not to be repeated)

Results reported by Paul on 13 Dec (the original CSV can be re-supplied as exact evidence if wanted):

| Query | Result | Reading |
|---|---|---|
| `deletion_worker` | last run **13 Dec 10:37:36 Stockholm**; latest `pushRetention` count **0** | the 15-minute schedule and its retention step are running |
| overdue `push_events` (older than 1 day + 30 min) | **0** | marks older than a day are being removed |

Neither result contradicts S. Both confirm the mechanism S depends on. Neither can prove that this mechanism removed those
17 rows: their timestamps are gone, and the census kept only a count and a hash.

**Can the release gate close with the uncertainty documented? Yes, in my view.** For this gate, what must be shown is
that the **fixture operations** preserved real data. T proves that directly and completely, inside the removal's own
transaction. The open question concerns an **internal, contentless, short-lived table** (push is off; `push_events` holds
a kind code, an id and a timestamp, kept one day by design). Its rows would be gone by now in any case. No user-visible
data, money or booking is involved. Proposed register line: "Fixture operations preserved unrelated data: PASS
(proven in-transaction). 17 `push_events` rows removed between the two censuses: attributed to the 1-day retention
(mechanism confirmed running, 13 Dec); attribution not proven; accepted; no further action." Paul decides.

**Future fixture audits (proportionate):**
1. Census v2 **immediately before and immediately after** each fixture operation, inside the operation's run (already
   the rule since v2). Then any scheduled job between the two censuses is a matter of minutes, not hours.
2. The census records, for retention-managed tables (`push_events`, `staff_book_requests`, notices), the **count by
   age bucket** (< 1 h, < 1 day, ≥ 1 day) and the **oldest timestamp**, not only count + hash. A drop confined to
   the ≥ 1 day bucket is then retention, by construction.
3. `deletion_worker.last_counts` (already kept) is copied into the census, so the retention's own count for the window
   sits beside the drop.
4. Not proposed: an audit trigger on `push_events`. It would cost writes on every notification to settle a question
   that items 1–3 already settle.
