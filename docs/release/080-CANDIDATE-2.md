# 0.8.0 candidate 2 (`cand/080-2`): manifest and evidence

**Successor to #314. #314 is unchanged** (`cand/080` 449909b6, tree 775bc737; recoverable at `ref/cand-080-449909b6`).

Nothing here is approved. Each patch is its own commit, and each **OPTIONAL** commit needs Paul's approval and reverts cleanly on its own (checked).

## Base and commits (oldest first)

| # | Commit | Patch | From | Status |
|---|---|---|---|---|
| 0 | 449909b6 | base = #314 | `cand/080` | frozen |
| 1 | 885247a2 | 10.10 integrated evidence (tests only); scenario `sim_near_h` booked under the 1000 h cutoff | #315 (`test/080-integrated` 29489296) | for review |
| 2 | 6fbb3465 | grace experiment `grace.sh` (local only, not CI), now valid with or without P-316 | #315 | for review |
| 3 | 14eb04f8 | **OPTIONAL P-316**: 0123 recovery without the 2-minute grace, plus `confirmations/immediate.sh` (14 scenarios) | #316 (11968db6) | **needs Paul** |
| 4 | a349e201 | P-318: read rules, game notices read only where their content is shown; waiting-list text | #318 (0c8aca1f) | for review |
| 5 | 8f8088f3 | **OPTIONAL P-323**: 0127 a raised cutoff never applies to existing bookings (the more favourable of recorded and current; a reduction is not retained after a later raise), with undo and rehearsal | #323 (8813c8f2) | **needs Paul** |

- **Head:** `8f8088f3039bd8be3534af4cab295efe7b08f22c`
- **Tree:** `229f693cca961c03da88326c0c1ab1f33e3e38df`

**To build without an optional patch:** `git revert <its commit>`. Both reverts were applied together on a scratch branch and checked:
- run.sh SUITE OK;
- c0123 all checks passed;
- m1_0123 all checks passed, and its controls caught;
- m1 all checks passed.

## Migration manifest

| File | sha256 (first 16) | vs #314 |
|---|---|---|
| 0122_notifications_realtime.sql | d8d373c7d3ed9037 | same (already on staging) |
| 0123_booking_confirmations.sql | c2eee0851880eb31 | **changed by P-316** (3 conditions removed; not yet on any remote database) |
| 0124_push_infrastructure.sql | 255ea3798ecfe4df | same |
| 0125_m1_expand.sql | 364c0798c5d3cd9b | same |
| 0126_m1_restrict.sql | fa973f52861563b1 | same |
| 0127_booking_cutoff_snapshot.sql | 679ab920dc00e15a | **new (P-323)**; number provisional |

**Order:** 0123 → 0124 → 0125 → 0126 → 0127. 0127 depends only on 0126 (`club_cancel_booking`).

**Undo files:**
- `rollback/0123_down.sql`, `0124_down.sql`, `0125_down.sql`;
- `0126_forward_fix.md`;
- **new:** `rollback/0127_down.sql`, rehearsed by `cutoff_snapshot_undo.sh` (7/7).

**Not in this candidate (exclusion list):**

| Excluded | Why |
|---|---|
| #325 walk-in request ids (0128) | P1, but outside the 0.8.0 scope. Release it before a real club uses the desk |
| availability API (0129) | Performance, Part B; separate PR |
| #321 roles prototype, #287 club architecture | not a migration; needs approval of the matrix |
| #319 prototype | superseded by #325 |
| reception money, financial dashboard, Whish | separate workstreams |

## Website compatibility

| Change | Old website on the new database | New website on the old database |
|---|---|---|
| P-316 (body of one function) | no interface change | no interface change |
| P-318 (website only) | — | works (reads unchanged) |
| P-323 (0127) | works: old pages show the club's current cutoff, which is never more generous than the rule applied (`least`) | **does not work**: the booking pages select `bookings.cancel_cutoff_hours`. **Deploy 0127 before the website** |

`m1/served_website.sh` passed; it covers the deployed website's calls against the M1 database.

## Native compatibility (Aux's app, `cand/080-app-4` 279d2663, unchanged)

- **Local harness** (`mobile/e2e/db/harness.mjs`, the app's own parsers against PostgREST on this candidate's exact migrations): **28/28 PASS, 0 FAIL, 0 UNAVAILABLE.**
  - Covers: `book_at_desk`, `my_booking`, `my_booking_payment`, `my_bookings_money`, the token lost-answer, `cancel_booking` (M1), counts, `mark_notices_read_v`, and push registration and preferences.
  - Run from a detached copy of #324; Aux's branch was not modified.
- **The app shows the club's current cutoff on booking pages.** Under 0127 that is never more generous than the rule applied.
  - To show the exact recorded rule, the app reads `bookings.cancel_cutoff_hours` and takes the smaller value. That is a **follow-up for Aux**, not a blocker.

## Evidence (local, PostgreSQL 16)

| Check | Result |
|---|---|
| `supabase/tests/run.sh` | 404 checks, 0 failures |
| All suites in `ci-suites.txt` (56, then the corrected one re-run) | 56 green |
| `confirmations/immediate.sh` (P-316) | all checks; `CONTROL=grace` fails I1–I4, I6–I8, I11–I13b (the defect) |
| `payments/cutoff_snapshot.sh` (P-323) | 31/31; `CONTROL=norecord` fails the 13 checks that depend on the record |
| `payments/cutoff_snapshot_undo.sh` | 7/7 |
| vitest (whole website) | 182 files, 2,177 passed, 1 skipped |
| `tsc` | clean |
| `eslint src` | 0 errors, 7 warnings (pre-existing) |

**GitHub CI:** runs on this PR (see the checks); green is necessary, not approval.

## Recovery rehearsal

| Migration | Undo | Rehearsal |
|---|---|---|
| 0123 | `rollback/0123_down.sql` | `c0123_undo.sh` green |
| 0124 | `rollback/0124_down.sql` | `push_undo.sh` green |
| 0125 / 0126 | M1 expand/restrict, `0126_forward_fix.md` | `m1.sh` green |
| 0127 | `rollback/0127_down.sql` | forward → undo → re-apply: `cutoff_snapshot_undo.sh` 7/7 |

## Known blockers (before release; none is code in this candidate)

1. Paul's decisions: P-316 and P-323.
2. Independent review of #315, #316, #318 and #323.
3. Staging authorization for 0123–0127 (staging is at 0122).
4. Device acceptance (Aux's checklist).
5. Firebase projects and push keys, for push (Paul).
6. **Deploy order if P-323 is included:** 0127 before the website.
