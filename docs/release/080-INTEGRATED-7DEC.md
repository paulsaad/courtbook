# Integrated verification (7 Dec, §9)

All runs below were executed on the integrated tree. Each used a clean local PostgreSQL 16 database (`run.sh` rebuilds `courtbook_test` from 0001), a local PostgREST and Chrome. Nothing touched staging or live.

Isolated green PR checks are not counted here. Every number below comes from the integrated tree.

## 1. The full matrix (`supabase/tests/run_all_local.sh`, 163 suites)

**First run, at 36099a40:** 131 of 163 passed. All 32 failures were classified as follows. "Pre-existing" means the suite fails in exactly the same way, at the same first failing check, on **cand/080-2 (#326) cba52661**. That was established by running those suites on that tree.

| Class | Suites | What was done |
|---|---|---|
| **Caused by this campaign, fixed, re-run green** | `confirmations/c0123`, `integration/m1_0123` | My C16 tests left an owed confirmation that P-316 (no grace) recovered at C4. After M1, staff cancel through `club_cancel_booking`. Test fixes on #352 (cb10a3e7) |
| | `web vitest` (2 of 2230) | `failedReads` still expected `club_day_summary`. `club_day_order` now fails closed on two rows (#339 592a3ab2) |
| **Stale check, fixed, re-run green** | `audit/authz_fuzz` | The allowlist lacked three self-write functions that change only the caller's own row (`others' rows changed=[]`). It fails identically on cand/080-2 |
| **Environment, re-run green** | `availability/web_measure` | The first run had `node_modules` as a symlink, which Turbopack refuses. Re-run on a real copy |
| | `ops/backup_restore` | R12 saw one health warning on the first run. On the re-run on the final tree: 0 failing, 0 warnings. **Not reproduced; recorded** |
| **Pre-existing on cand/080-2, identical first failure (25)** | `candidate/release_set` (pinned to the 4 Dec set), `candidate/run` (historical 0.5.0, says so in its header; stopped), `chat_privacy/notice` (C7), `chat_privacy/volume` (usage), `club_setup` (S17), `fixes/run_fixes` (D1f), `m7/demo_hidden` (D9), `m80/age` (E9), `m86/deletion86`, `m86/ported_deletion_races` (RD2), `photo/pre0117`, `races/court_deactivation_race`, `staff_moves/activation`, `staff_moves/compat`, `staff_ops` (O6, O8), `web_e2e/visual_snap` (fixture lacks `match_messages.seq`), `audit/run_audit HEAD` (BOOK1), `api/journey` (A8, B1), `api/ledger` (L3, L8), workflow `live-db-interrupt`, `live-db-rehearsal`, `release-tree-evidence`, `staging-050-steps`, `staging-migration-adversarial` | **Not changed here.** Most predate M1: staff now read and cancel through the 0125 desk functions, while these suites still use the old calls. Others are pinned to older release sets. Listed for review: they should be updated or retired before release A |
| **Not this checkout** | `app tsc`, `app jest` | Aux's app suites (mobile dependencies are not installed here). The app is checked against this database by mobile stage-compat (§5) |

**Re-run on the final tree** (`/tmp/int7-rerun`). Every suite is green except `candidate/release_set`, which is historical:
- `run.sh` 404/404
- `c0123`
- `m1_0123`
- `authz_fuzz`
- `backup_restore`
- `web_measure`
- `migrations/sequence` 41/41
- `price` 54/54
- `walkin_requests`
- `push` 104/104
- `availability/integration`
- payment simulator (83)
- web vitest 2227 passed

## 2. What each requested area rests on (all from the integrated run)

| Area (§9) | Suites (result) |
|---|---|
| full regression | the matrix above |
| booking concurrency | `races/*` (booking_races, booking_races_fee, idempotency_limits, closed_account_booking, game_court_cancel_race, photo_races; all ok); `price` Q7, Q9, Q11c, Q16 |
| financial transitions | `payments/*` (fee_online, fee_whole_cents, fees_callbacks, reconciliation, refund_backlog, court_price_never_online; all ok) |
| simulator | `payments/simulator/sim` 83 (S01–S29), `controls` (planted faults caught) |
| reconciliation | `finance/finance_check` ok; the simulator audits after every scenario |
| M1 | `m1/*` (m1, no_reopen, served_website, m1_controls; all ok); `integration/m1_0123` |
| push security | `push/push` 104/104 (R12–R12h token claims), `push_controls` (4/4 caught), `push_undo` |
| confirmation recovery | `confirmations/c0123`, `grace`, `immediate` (P-316) |
| walk-in | `desk/walkin_requests` (S1–S2, D1–D4, M1–M2); browser `walkin_ids` 21/21 |
| price acceptance | `price/price` 54/54, `price_controls`, `price_undo`; browser `price_acceptance` 11/11 |
| availability | `availability/availability`, `integration` (B1–B15, B4f–B4k), `perf`, `web_measure`; browser `courts_list` 5/5 |
| browser journeys | staff_calendar 19, walkin_ids 21, player_booking 29, courts_list 5, games 20, read_rules 12, admin_layout 3, price_acceptance 11, route_access 265, a11y_responsive 135, club_onboarding 11 (§4 for controls) |
| route authorization | `route_access` 265/265 (every page route as six kinds of person) |
| accessibility | `a11y_responsive` 135/135 (15 pages × 3 widths, axe-core) |
| migration rehearsals | `migrations/sequence` 41/41 (§3) |
| native contract | mobile stage-compat (§5) |
| synthetic data | the generator feeds `sequence.sh` (114 bookings, 4 payments, 50 profiles, games, messages); `synth/synth` ok |

## 3. Migration sequence

`supabase/tests/migrations/sequence.sh`: 41/41. It covers 0123–0130 with interruption at the end, termination mid-run, apply, undo and re-apply at every boundary, plus the workflow guard. Details are in `080-RELEASE-7DEC.md` §8. It found the defect in `0125_down.sql`, now fixed.

## 4. Browser journeys with controls (`web_e2e/run.sh`, `WITH_CONTROL=1`)

Run on the final tree. Every journey passed:

| journey | checks |
|---|---|
| staff_calendar | 19 |
| walkin_ids | 21 |
| player_booking | 29 |
| courts_list | 5 |
| games | 20 |
| read_rules | 12 |
| admin_layout | 3 |
| price_acceptance | 11 |
| route_access | 265 |
| a11y_responsive | 135 |
| club_onboarding | 11 |

**All 7 controls were caught.** Each one removes a single safeguard from the scratch database, and the journey must then fail at the named step:

| control | what is removed | fails at |
|---|---|---|
| route_access | another player is made an admin | `/admin as other` |
| staff_calendar | `staff_book_req` | S2a |
| walkin_ids | `desk_request_outcome` | J2b |
| player_booking | `reserve_quoted` | P4a |
| games | `join_match` | G2 |
| read_rules | `mark_notices_read_v` | R2 |
| price_acceptance | the server's price comparison | Q2a |

`BROWSER JOURNEYS: PASS`.

## 5. Native contract

Aux's latest draft, #354 (`app/080-p0c` 76f7565b), checked against this database at 0130 with 0126 as the reference:
- every Supabase call: 0 missing, 0 regressions, 0 refused;
- the calls that cannot be extracted are covered by Aux's reviewed `manual.json`.

It books through `reserve_quoted`:
- it sends the quote object unchanged;
- it reads `price_changed` and `ended` strictly;
- it has no unquoted path.

An earlier draft (#351, 602e7795) did not yet do this and was superseded.

Website stage-compat on this tree at 0130 (reference 0126):
- 383 calls extracted;
- 0 missing, 0 regressions, 0 refused;
- every call that cannot be extracted is covered by the reviewed `manual.json`;
- the controls were caught.

The 33 "other verdict changes" are the new functions of 0127–0130, which do not exist at 0126. **That is why the B website must follow 0127–0130.**

## 6. Tree

Integrated head 62ed6a1a (tree 79974e0cd3cc). The documents commit changes no code or test. The migration file hashes are in `080-RELEASE-7DEC.md`.
