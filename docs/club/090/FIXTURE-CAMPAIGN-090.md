# 0.9.0 club fixture campaign (dfx-090-club.1): readiness (WS5, 13 Dec)

**Status: prepared and rehearsed locally. Nothing is loaded.** A load needs all of the following:
- the 0.9.0 migrations on staging (register B4–B6);
- the 0.8.0 device fixtures removed **and verified** (WS6);
- Paul's phrase for each write.

Owners of the parts:
- Main: the fixture, its workflow and its proofs;
- Aux: the device plan (`docs/native/DEVICE-ACCEPTANCE-090.md` on Aux's branch);
- Paul: authorizations and the phones.

## 1. The two fixture lines never coexist (enforced, rehearsed)

| Guard | Where | Proof |
|---|---|---|
| Every 0.9.0 migration's preflight STOPs while any 0.8.0 fixture account (`de00000a…de`) or club (`de0000c1/c2`) exists, so the 0.9.0 stage cannot start on top of 0.8.0 fixtures | `supabase/live/c090_<n>_preflight.sql` | `staging-promotion-090.sh` G1 |
| The 0.9.0 club fixture load refuses, before any sign-in, while any 0.8.0 fixture account or club exists | `.github/scripts/club-fixture-090.sh`, load pre-checks | `staging-club-fixture-090.sh` R7 |
| The 0.8.0 device fixture load refuses once any 0.9.0 migration (0136+) is recorded, or any 0.9.0 fixture sign-in (`df09…`) exists | `.github/scripts/device-fixtures.sh`, load | guard SQL (§4) |
| One live 0.9.0 generation at a time; spent generations are never reused | `club-fixture-090.sh` | rehearsal L4 |

## 2. What the campaign covers (Paul's list → fixture record → device row → server proof)

| Paul's topic | Fixture starting state (`load.sql`, per lane A/I) | Device rows (Aux) | Server proof (local) |
|---|---|---|---|
| Price-change protection | Tripoli and Cedars courts with base prices; a booking keeps the price the player or desk accepted | **K11 (proposed, below)**: a price changed on the website while a booking sheet is open | 0130 price acceptance (`price_changed`, `price_confirmation_needed`); `staging_smoke` S3q–S3u; `finance_examples.sh` |
| Interrupted booking recovery | free court-times on Squash for each lane | K5: airplane mode right after "Book" → one booking after reconnecting | 0128 request ids (`staff_book_req`); `payment_idem.sh`; the c9 recovery qualification (10 Dec) |
| Interrupted collection | B3: $36 owed, nothing collected | F5: airplane mode at "Collect" → no second entry | `money_races.sh` R1a; `payment_idem.sh` |
| Simultaneous reservations | Tripoli's free times are shared by both lanes | **K10 (proposed, below)**: both phones book the same Tripoli court-time at once | the exclusion constraint; `contention.sh` (91 of 91); `matrix_races.sh` |
| Staff workflows | B1 arrival, B5 shorten, B6/B7 move refused, B8 desk cancel, T1 Tripoli | K1–K9, C1–C8 | `desk.sh`, `shorten.sh`, `reschedule.sh`, `late_arrival.sh`, `reception.sh`, `team.sh` |
| Cash handling | D: an open drawer per lane; B4 double charge; B2 part card | F1–F10 (collect, part pay, void, double void refused, blind count close, weekly report, 93-day window) | `conservation.sh`, `reconcile.sh`, `money_window_time.sh`, `decisions.sh` D1 (owner closes an orphaned drawer) |
| Cancellation | B8 (desk), B2 (app player) | K9; the cancellation rules are unchanged since 0.8.0 (Aux's adversarial cancellation suite, 13 of 13) | `cancel_cause.sh`, `staging_cancel` |
| Isolation and privacy | two clubs, two lanes, R2 (Tripoli reception) | C3, C4, C6, C8 | `access_matrix.sh`, `db_enforcement.sh`, `privacy.sh` |

**Proposed for Aux's plan (no fixture change needed):**
- **K10 simultaneous reservation.** P-A and P-I open the same free Tripoli court-time (e.g. Tennis 1, T+240) and tap Reserve within a second.
  - Expected: exactly one booking.
  - The other phone shows the slot taken; nothing is held for it.
- **K11 price-change protection.** P-A opens the booking sheet for a Tripoli time. M (website) changes Tripoli's price for that time. P-A taps Reserve.
  - Expected: refused, with the new price shown.
  - After accepting, booked at the new price.
  - The desk shows the accepted price.

## 3. Sequence on staging (each a separate authorization)

| # | Action (`Staging database`) | Phrase / evidence | What must show |
|---|---|---|---|
| 0 | `fixture_census_090.sql` (read only, SQL editor) → CSV **before** | — | 0 fixture rows; Main keeps the other counts and hashes |
| 1 | `club_fixture_090_check` | — | `generations: none`, `sign-ins: 0` |
| 2 | `club_fixture_090_load` | `load club fixture dfx-090-club.1 on staging`, `g1 <YYYY-MM-DD HH:00>` (session start, club time, 08:00–14:00) | nine sign-ins; `verify` 40 checks passed |
| 3 | device sessions (Aux's rows) | — | per row |
| 4 | (between sessions) `club_fixture_090_revoke` | `revoke club fixture sessions on staging`, `g1` | sessions ended; accounts kept |
| 5 | `club_fixture_090_retire` | `retire club fixture dfx-090-club.1 on staging`, `g1` | "retired (no sign-in, no session, clubs hidden)" |
| 6 | `fixture_census_090.sql` → CSV **after** | — | every table's other rows identical to step 0 (Main compares) |
| — | a load that failed after its sign-ins | `recover club fixture dfx-090-club.1 on staging`, `g1` | the nine unused sign-ins removed |

## 4. Read-only verification and cleanup evidence (prepared before anything is loaded)

- **`supabase/fixtures/dfx-090-club/verify.sql`:** 40 checks covering every role, record, money figure, the drawers, lane isolation, phones and clubs. It runs in a rolled-back transaction (its only write is its own temporary table).
- **`docs/release/device-fixtures/ws5-090/fixture_census_090.sql`:** every public table; fixture rows, other rows and other rows' content hash. Counts only.
  - In the rehearsal: identical before load and after retire, 86 tables (T2b).
  - Control: one real booking changed makes the census differ.
- **The exclusion guard query** (what `device-fixtures.sh` asks before an 0.8.0 load):
  `select (select count(*) from staging_meta.applied where name >= '0136') + (select count(*) from auth.users where id::text ~ '^df09[0-9]{2}00-0000-4000-8000-0000000000[0-9]{2}$')`. It must be 0 for an 0.8.0 load. After 0.9.0 it is never 0.

**Retirement is not removal** (decided 11 Dec):
- The fixture clubs stay, hidden.
- Ledger, drawers and the access log stay, append-only.
- The accounts are closed through the real closure path and their sign-ins deleted.
- The census therefore keeps fixture rows after retirement. What must not change is everything else.

## 5. Rehearsal at this head

`.github/tests/staging-club-fixture-090.sh` ran on a disposable local cluster with a stand-in for Supabase Auth's admin API: **22 of 22**.
- refusals R1–R7, including R7: an 0.8.0 fixture still present;
- load and verify, at 40 checks;
- a second live generation refused;
- revoke;
- retire, with everything outside the fixture identical (T2) and the census identical (T2b);
- recovery and the next generation.

Also: `supabase/tests/club090/dfx090.sh` (29 of 29, WS10 matrix).
