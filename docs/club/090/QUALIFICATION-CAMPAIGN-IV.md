# MatchSlot 0.9.0 — Campaign IV qualification (WS7, WS8, WS11, WS12, WS17, WS25, WS29)

All local: disposable databases built from the branch, never staging. The final full matrix at the exact head is in
§6. The numbers in §1–§5 come from the runs named, at the commits named.

## 1. WS7 — concurrency matrix: every pair and where it is proved

"Proved" means two real sessions, with the second session shown waiting on a lock before the first commits
(`lib/lockstep.mjs`), in the order(s) shown.

| Pair | Order(s) | Suite | Outcome |
|---|---|---|---|
| reserve vs reserve | N = 2, 5, 10 | contention.sh C1 | one wins, the rest `slot_taken`; no overlap |
| reserve vs walk-in | both | matrix_races X9a/b; contention C2 | second `slot_taken` |
| reserve vs block | both | matrix_races X8a/b | second refused; no booking in a blocked slot |
| reserve vs hours change | both | hours_races H-A/H-B | closure refused (`bookings_outside_new_hours`) or write refused (`outside_opening_hours`) |
| cancel vs collect | both | matrix_races X4a/b | cancel first → payment refused (`payment_changed_elsewhere`); pay first → cancel, all owed back |
| cancel vs check-in | both | matrix_races X5a/b | cancel first → `not_confirmed`; check-in first → the cancellation applies (recorded: allowed today, see open item E-3) |
| cancel vs reschedule acceptance | both | matrix_races X6a/b | acceptance first → the moved booking is cancelled; cancel first → the acceptance fails `not_confirmed` |
| shorten vs reserve | — | contention C6 | the freed hour is bookable only after the shortening commits |
| move vs reserve | both | matrix_races X7a/b | second refused; one booking in the slot |
| reschedule acceptance vs another reservation | both | reschedule.sh R10, R10b, R11 | second `slot_taken`; no overlap |
| collect vs collect | — | matrix_races X1 (`CONTROL=nolock` collects twice) | second `payment_changed_elsewhere`; paid once |
| collect vs void | both | matrix_races X2a/b | consistent amount owed either way |
| collect vs drawer close | both | money_races R2a/R2b/R2c | counted, or refused `no_open_session` |
| void vs refund | both | matrix_races X3a/b | void first → refund `more_than_refund_due`; refund first → void `refunded_ask_owner` |
| void vs void | — | matrix_races X11 | second `already_voided` |
| open drawer vs open drawer | — | matrix_races X12 | second `session_already_open` |
| demotion vs financial write | both | perm_races P-A/P-B | write kept then role changes, or write refused `forbidden` |
| closure vs booking change | both | hours_races (desk move) | the move into a closed day is refused |
| unpublication vs confirmation | both | matrix_races X10a/b | after unpublication commits, nothing gets through (`club_not_found`); before it, the booking stands |
| removal vs demotion, revocation, transfer, note, payment, correction, cancellation, move, repeated request | both | privacy_races W1–W11 | see PRIVACY-CAMPAIGN-IV.md |

**Deadlocks: none** in any pair, nor in any sustained run (§2).

## 2. WS8 — sustained runs

Each run is a fresh copy of club090. Workers are real sessions. The invariants (conservation I1–I7) are checked every
60 s. A worker's choices are fixed by `SEED`; the interleaving is the database's.

| Profile | Seed | Duration | Operations | Per s | Unexpected | Deadlocks | Invariant failures | p50 / p95 / p99 / max ms |
|---|---|---|---|---|---|---|---|---|
| mixed | 101 | 3,631 s | 100,989 (82,747 succeeded) | 27.8 | 0 | 0 | 0 of 54 checks | 5 / 20 / 34 / 1,283 |
| booking (high contention: 3 courts × 3 days × 10:00–14:00, 12 players + desk) | 202 | 924 s | 370,749 (185,271) | 401.3 | 0 | 0 | 0 of 17 | 7 / 31 / 46 / 114 |
| financial (12 owed walk-ins, every member on them) | 303 | 929 s | 20,930 (15,689) | 22.5 | 0 | 0 | 0 of 17 | 3 / 9 / 11 / 40 |
| roles (a receptionist removed every 0.5–2 s while working) | 404 | 938 s | 52,015 (37,800) | 55.4 | 0 | 0 | 0 of 17 | 4 / 11 / 15 / 42 |
| config (hours narrowed and restored, club hidden and republished) | 505 | 954 s | 110,238 (67,946) | 115.5 | 0 | 0 | 0 of 17 | 5 / 311 / 516 / 2,612 |

The profiles ran at code `a85c40ba`; the drafts, website and app code are byte-identical at the final head.

Per profile:
- **booking:** `slot_taken` 183,129 against 1,049 reservations and 60 walk-ins: contention by design.
- **roles:** 4,261 writes refused `forbidden` during the removals; 547 removals. No write was half done (the invariants hold).
- **config:** 207 narrowings, 118 refused (`bookings_outside_new_hours`); 203 unpublications and 203 republications;
  10,563 reservations refused while hidden (`club_not_found`). The p95 of 311 ms is reservations waiting for a schedule
  change: `club_set_hours` locks the club row. The last minutes overlapped the start of the final matrix.
- **financial:** the owner's waivers and adjustments settle balances quickly, so desk collection here is light (56
  payments). Collect against collect is proved deterministically instead (matrix_races X1).

Notes on the mixed run:
- Business refusals: `too_many_upcoming` 11,220; `slot_taken` 6,204; `session_closed_ask_owner` 772;
  `payment_changed_elsewhere` 31; `not_confirmed` 10; `more_than_owed` 5.
- The machine also ran other suites during parts of the hour, which shows in the latency maximum.
- Metrics JSON: `sustained_<profile>.json` in the evidence folder.
- No failing seed was recorded (`failing_seeds.txt` is empty).

## 3. WS11 and WS12 — permissions, RLS and cross-club isolation (hardened s8, club090 with 0144)

| Check | Result |
|---|---|
| Public tables with a client grant and RLS off | **none**; no public table has RLS off |
| SECURITY DEFINER functions without a fixed search_path | **none** |
| Views clients can read that bypass RLS | `occupancy`, `public_occupancy`: times only, no names, only active clubs and courts; retired fixtures and unpublished clubs excluded (checked) |
| Anon-executable functions | 241, of which 224 are extension functions (btree_gist, pgcrypto). The 17 of MatchSlot's own are all public reads, plus `forget_push_device` (token possession, by design). Scan with null arguments: none answers with private data |
| An unpublished club through every anon read | hours, slots, quotes → `club_not_found`; summaries, discovery, occupancy, the clubs and courts tables → nothing |
| Client roles' functions = reviewed list | 0144's closing check (265); `helper_grants.sh`, `helper_grants_strict.sh` PASS |
| Sequences | `authenticated` holds UPDATE on the 0.9.0 sequences (Supabase's default grant). Not reachable through the API (no SQL surface). **Recommendation R-S1:** revoke in a later migration (hygiene) |
| Extensions in `public` | Their functions are callable through `/rpc` (pure compute). **Recommendation R-S2:** move them to an `extensions` schema after 0.9.0 |
| Cross-club | access_matrix.sh (all roles × clubs × reads and writes); privacy I9 (another club's booking among the ticked: whole request refused); privacy X4 (another club's ledger row or drawer under one's own club: `not_found`, untouched); dfx090 R5–R8 (retired fixture in no read) |
| Alternative paths | Direct table writes: the client grants on `bookings`, `blocks`, `club_staff`, `clubs`, `courts` and `price_rules` are each governed by policies (admin changes gated by `admin_club_changes_allowed`, off). The ledger, drawers, notes and removal requests have **no** client grant |

## 4. WS17 — performance at scale

`perf_scale.sh`, DAYS = 730: 85,347 bookings, 83,702 ledger rows, 11,212 guest names at Cedars, 2,190 drawers.

| Read or write | Before Campaign IV | After |
|---|---|---|
| 93-day report | 2,348–2,404 ms (first version) | 1,168 ms in the final matrix (rows identical: 6 R-checks); dominated by `booking_money` per booking |
| 93-day totals | — | 1,209 ms |
| Day's money | 214 ms | 23 ms (index-bounded day) |
| Overview | 52 ms | 30 ms |
| Customer search by phone | 286 ms | 279 ms: **R-P1**, near its 300 ms budget at 2 years of 75 % occupancy |
| Walk-in write | 12 ms | 12 ms |
| desk_bookings | — | 10 ms |

**R-P1, what to do if a club grows that large:** a stored normalized phone column, or a trigram index. Pilot clubs are
far below this size.

Two defects were fixed:
- the report scanned every booking once per day and column (set-based rewrite);
- day reads used range containment, which the index cannot bound (bounds written out).

Plans of every nested statement are kept (`perf_scale/plans/`).

## 5. WS25 — installed 0.8.0 app (candidate 9 build commit `b4a7498d`) at every 0.9.0 stage

`mobile-stage-compat` with `STAGE_PLAN=stage_plan.txt`, stages s2, s3, s4a, s4c, s4e, s5, s6, s7, s8 against 0135:
- 116 calls (25 table, 91 rpc) at each stage;
- **MISSING 0, REGRESSION 0, refused 0** at every stage.

The legacy door is unaffected:
- no draft redefines or regrants `book_at_desk`, `hold_slot`, `legacy_booking_allowed` or `legacy_booking_setting_guard`;
- 0144 keeps the two client functions as they are;
- the door's state is a setting that no draft writes.

## 6. WS29 — final qualification at the exact head

Head `2c3d1866` (code identical to `a85c40ba`), club090 built with 0144 (stage s8).
- **Suites:** 48 of 48 club090 suites passed.
- **Core:** core `run.sh` with the 14 drafts in the reviewed order: 407 checks, 0 failures.
- **Privileges:** `helper_grants` 4/4, `helper_grants_strict` 5/5, inventory PASS.

Controls at the same head (each must fail exactly where named):

| Control | Fails |
|---|---|
| privacy `noflag` | F1–F4, G2, G4–G6, G8, I1–I6, I8, L2, X1 |
| privacy `wide` | L2 |
| privacy `byname` | G8, I1, I8, I10 |
| privacy_races `nolock` | W1a, W1b, W2a, W2b, W3a, W3b |
| matrix_races `nolock` | X1, X2b, X4a |
| reconcile `swap` | R1, R2, R8 |
| reconcile `waive` | R3, R5, R7 |
| dfx090 `nogate` | R5 |
| dfx090 `nopolicy` | R6, R8 |
| money_window_time `utc` | 20 of 60: the after-midnight and DST instants |
| migration_interrupt `commit` | M146a |
| deployed_accept_cleanup `nocheck` (#438) | D1 |

The per-suite table is on #439.
