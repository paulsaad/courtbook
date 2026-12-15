# 0.9.0 promotion and application sequence (WS1, 13 Dec)

> **Current values (WS19, 14 Dec):** the authoritative list is `docs/club/090/backend-manifest-090.json` (unchanged since
> `prep/090-final-3` `2e6900b9`; byte-checked against `supabase/drafts` at `prep/090-final-4` `b23ca75e`: 14 of 14 sha256
> equal). Schema fingerprint **`ae0d9b0491245be5e59a8613edd449c6`**. The table below now carries those values; three
> rows (0138, 0148, 0149) were stale until this correction. The backend heads named in the next paragraph (#458
> `983b821b`, `393d0c55…`) are history: the current backend is the one in `PROMOTION-REGISTER-090.md`.

**Status: prepared and rehearsed locally. Nothing is promoted, applied or authorized by this document.**

**Successor (13 Dec, after the independent review of #458): the proposed final backend is `club/090-c6` at `983b821b`** (supersedes `a9ce934d`/`ee395cb8`; F-A1 phone search and keys, desk calendar masking, no `or is_admin()` around read gates: `SECURITY-REVIEW-458-CORRECTIONS.md`). Before it: (#441 `6c1b7da5` + the security
correction F-R1/R-2/F-A1 in drafts 0140, 0151, 0153 + the canonical price journey). `backend-manifest-090.json`
`local_build` now **`393d0c55294e71d6892f262c9f33d789`** (0136 `02815d76…`, 0146 `a6620ccc…`; was `12183c94…`). Earlier: three hashes change (0136, 0146, 0148, below); the order, the
numbers and the eleven other files are unchanged. The values `27630f6a…`, `da3156a5…`, `be6ded94…` and
`bf891d4d…` are #441's and are kept in the history below only where marked. N1: 0136–0149 are these files; the
parked legacy restrict stays in `supabase/staged/`, outside every promotion set.

## 1. Files, order, fingerprints, dependencies

Base: staging at `0135` (recorded), live at `0093` (recorded; §7). Each file is one transaction with its record.

| # | Migration | Draft | sha256 (first 16) | Needs | Changes data? | Redefines 0.8.0 functions |
|---|---|---|---|---|---|---|
| 0136 | `club_roles` | `0140_club_roles` | **`02815d7638d60532`** (13 Dec; before: `dfadd9e1…`, `27630f6a…`) | 0135, S1 done, 0.8.0 fixtures removed | **yes:** `club_staff` `staff`→`manager`; setting `club090.admin_club_changes=refused` | `assert_club_editor(_as)` |
| 0137 | `club_money` | `0141_club_money` | `4832cba1c7265f6a` | 0136 | **yes:** `bookings.cancelled_cause` backfill (platform, club) | — |
| 0138 | `club_portal_reads` | `0142_club_portal_reads` | **`e669c8b32eb8f23a`** (14 Dec correction; was `35aed70f…`) | 0136, 0137 | no (functions) | — |
| 0139 | `club_desk` | `0143_club_desk` | `94ec49c1bea5a293` | 0136–0138 | setting `club090.no_show_undo_hours` only | `assert_valid_block`, `assert_valid_court_slot`, `bookings_validate_slot`, `mark_no_show` |
| 0140 | `first_owner` | `0150_first_owner` | `341b88c2f42b5679` | 0136 | no | — |
| 0141 | `booking_notes` | `0145_booking_notes` | `f83a1fb9762ea30a` | 0136, 0137 | **yes:** `bookings.customer_removed_at` on former players' guest bookings | — |
| 0142 | `late_arrival` | `0146_late_arrival` | `213f1795b0efa98d` | 0139 | no | — |
| 0143 | `staff_close` | `0147_staff_close` | `f072ba514603265c` | 0139 | no | — |
| 0144 | `shorten_booking` | `0148_shorten_booking` | `ea2453cb5dd8a97e` | 0139 | setting `club090.shorten_overpaid=refuse` only | — |
| 0145 | `reschedule_proposals` | `0149_reschedule_proposals` | `2849b392b7d3ac68` | 0139 | no | — |
| 0146 | `club_customers` | `0151_club_customers` | **`a6620ccc544dfb96`** (13 Dec; before: `5c71969c…`, `da3156a5…`) | 0141, 0137 | no | — |
| 0147 | `desk_history` | `0152_desk_history` | `6b5305202b3e99df` | 0142 | no | — |
| 0148 | `club_onboarding` | `0153_club_onboarding` | **`fa80714706c8fa11`** (14 Dec correction; earlier `45392c8e…`, `be6ded94…`) | 0140, 0146 | **yes:** every existing club approved and marked `in_service_before_090`; `first_published_at` | `assert_club_editor(_as)`, `club_id_readable_by_me`, `clubs_publish_guard` (14 policies) |
| 0149 | `internal_helper_grants` | `0144_internal_helper_grants` | **`6fdf089f1b0ddb3b`** (14 Dec correction; was `1be5a2ea…`) | **every file above** | no (grants only; strict) | — |

**Numbering (verified by `promote_090.sh verify`):**
- after 0135: exactly 0136–0149, contiguous; no number used twice;
- 0149 is the internal helper grants;
- no file has its own BEGIN or COMMIT.

**N1 — a number to decide (Paul).** The 0.8.0 legacy restrict is staged as `supabase/staged/0136_legacy_booking_restrict.sql`. It was renumbered from 0134 on 9 Dec; it is not in the folder and has never been applied. 0.9.0's club roles takes 0136.
- **Recommended:** keep 0.9.0 at 0136–0149, because every piece of evidence uses those names: the manifest, Aux's numbered guards, the stage-compat runs, the live sequence and the register.
- The restrict takes the next free number (0150 or later) in its own PR, when its R2 observation is complete.
- It is order-independent of 0.9.0. It revokes nothing a 0.9.0 file needs, and 0149's list does not contain `legacy_booking_allowed` (already server-only since 0133).
- After it lands, the 0.8.0 device-fixture guard refuses (it requires the setting row it deletes). That is acceptable: no 0.8.0 fixture is loaded again.
- The c090 checks read a missing setting as closed.

## 2. Promotion (register A5; needs A4, the scope freeze)

1. On a branch from the frozen head **integrated with int** (`prep/090-readiness-int`, I-1 in §6), run `bash supabase/tools/promotion/promote_090.sh promote`. It refuses unless:
   - the tree is clean;
   - the last migration is the manifest's base (0135);
   - every draft's sha256 equals the manifest's.

   It then:
   - moves the 14 drafts with `git mv` (never edits them);
   - updates the release-set guard: the folder is now 0132–0149, the legacy restrict stays staged, and the 28 c090 checks and the promotion verify are required.
2. Run `bash supabase/tools/promotion/promote_090.sh verify` → `PROMOTION 090: VERIFIED`. Then `bash supabase/tests/candidate/release_set.sh` → `RELEASE SET: PASS`.
3. Commit, open the PR and get CI.
   - `stage-compat` turns green only at the 0.9.0 stage, which the CI database reaches once the files are in the folder.
   - `.github/scripts/rel080-preflight.sh` (the 0.8.0 pre-apply check) already reports R3 FAIL, since staging reached 0135. It is retired and not changed here.
4. Aux A6: `numbered: true` with these names.

## 3. Applying on staging (register B4–B6), one file per run

Workflow **Staging database**, branch `int/pilot-26nov-staging` after A5 is merged. Inputs for each file:
- `action` = `apply`;
- `migrations` = the one number;
- `authorize` = `apply <number> <name with spaces> on staging`, e.g. `apply 0136 club roles on staging`, `apply 0149 internal helper grants on staging`;
- `confirm_ref` = the staging project ref.

The step (prepared in `staging-db.yml`, never run) refuses before anything is written when:
- more than one number is given;
- the phrase is wrong;
- the previous number is not recorded;
- the agreed order is broken;
- the file is not byte for byte the manifest's.

It then runs the read-only preflight `supabase/live/c090_<n>_preflight.sql`, which STOPs on:
- the previous file not applied, or this one already applied;
- anything later recorded;
- push on, or push sent in the last day;
- a non-demo club taking money online, or a real online payment in the last day;
- the legacy doors open;
- **any 0.8.0 device fixture account or club**;
- a transaction open for over 60 s;
- a lock waiter.

After the preflight, the step:
1. applies the file and its record in one transaction;
2. runs the postcheck `c090_<n>_postcheck.sql`: the record; every function the file defines; every table it creates has row security and no client write grant; `reserve_quoted` still callable; doors closed; push off; plus the per-file items of PROPOSAL §4;
3. runs the seed (idempotent).

The 28 check files are generated from the manifest (`gen_c090_checks.py --check` proves they are current).

**What Paul sees per run:**
- the plan line;
- `<n>: authorized, byte for byte the manifest's`;
- `c090_<n>_preflight.sql: every required check ok`;
- `applied 1 migration(s)`;
- `c090_<n>_postcheck.sql: every required check ok`;
- `demo seed applied`.

After 0149 (nothing pending), the workflow's post-apply checks run with the branch's code (§6, F-W1).

**Stop rules:**
- Stop at the first red line and do not re-run a red step unread.
- A STOP in a preflight means nothing was applied.
- A postcheck failure means the file IS applied: stop and report (§5).

## 4. Interruptions, resumption and partial sequences (rehearsed)

`.github/tests/staging-promotion-090.sh`: staging's own apply step, read from the YAML of a promoted scratch tree. It runs on a database built like staging today: 0135 recorded, seed, S1 closed, push off, a `staff` member, bookings, a former player's guest booking. It uses a disposable cluster at 15:00 Beirut (libfaketime), so the clock-dependent checks run.

**43 of 43 ok** with #430's post-S1 verify suites: smoke 58 and cancel 30 at every stage. **43 of 43** again with #431's suites: smoke 59 and cancel 31. **43 of 43 on the integration tree with int's own suites (#433): smoke 62 and cancel 34 at every stage.**

| Case | Result |
|---|---|
| P0 promoted tree verifies; release set passes | ok |
| G1 0136 while an 0.8.0 fixture account exists | preflight STOP, nothing applied |
| G2 two numbers / G3 a skipped number / G4 a wrong phrase / G5 one extra byte in the file | each refused, nothing applied |
| A0136–A0149 one run each | preflight ok, applied, postcheck ok, recorded |
| C0135–C0149 0.8.0 checks after every stage | smoke and cancel in full, S4 included |
| I1 0139 connection cut mid-transaction | "rolled back", not recorded, schema unchanged; re-run applies |
| I2 0146 answer lost after COMMIT | "IS APPLIED", recorded; a re-run is refused (already applied) and changes nothing; its postcheck run separately: OK |
| I3 0149 against an unreviewed client function | the file refuses as a whole and names it; stage stays 0148; applies once removed |
| Z1 end schema | `393d0c55294e71d6892f262c9f33d789` (983b821b; before: `12183c94…`, #441 `bf891d4d…`) = a straight build = the manifest's `local_build` |
| Z2 data already on staging | bookings and payments unchanged; only the documented backfills (0141: exactly the former player's booking; 0136: `staff`→`manager`, no owner) |

Also at this head:
- `supabase/tests/club090/migration_interrupt.sh`: each of the 14 files is killed after its last statement and before COMMIT, so the database is exactly as before; it is then applied (WS10 matrix; re-run in §8).
- `supabase/tests/live/live_interrupt_090.sh`: the same for every step of the production path (§7).

**Resumption rule:**
1. Read `check` (`staging_meta.applied`).
2. The next file is the first number after the highest recorded.
3. A run whose outcome is "undetermined" is settled by `check` before anything else, never by re-running it.
4. Pausing between any two files is safe for 0.8.0 clients: the C lines and §6 show this at every stage.

## 5. Forward recovery, per file

There is no undo file for any 0.9.0 migration, and none is run. If a defect appears after file *k*:
1. stop the sequence;
2. the stage stays consistent and 0.8.0 clients keep working (§4, §6);
3. fix forward with a new reviewed file numbered after the last reserved one (0150 or later). If the remaining files must change, the manifest is regenerated, re-reviewed and re-attested by Aux.

The verified backup taken before B4 (register B1) is the source for any lost value. It is restored to a scratch project and compared; it is never restored over staging.

| File | If its postcheck fails or a defect is found after it |
|---|---|
| 0136 | Data: roles collapsed to `manager`. The old `staff`/`manager` split is in the B1 backup. A fix file can reassign roles (owner assignment is MatchSlot's, via 0140, never automatic). `admin_club_changes` stays `refused`. |
| 0137 | Data: `cancelled_cause` backfill. Values before are in the backup. The ledger and drawers are append-only (immutable triggers): never edit a ledger row; correct with a new entry. |
| 0138, 0142, 0143, 0145, 0147 | Functions only. A fix file redefines the function. Older definitions are in git (the drafts' history). |
| 0139 | Redefines four 0.8.0 slot and block validators. A fix file restores the 0135 bodies (in `supabase/migrations/` and the rollback files of their origin) if a 0.8.0 flow breaks. Hours tables are empty until a club sets hours. |
| 0140 | Owner assignment. Self-assignment is refused. A wrong owner is corrected through the same function (MatchSlot only). |
| 0141 | Data: `customer_removed_at` backfill; note purge on closure. Erasures are irreversible by design; the backup holds the values before. |
| 0144 | Setting `shorten_overpaid=refuse`. Shortening is a staff action and can be refused by a fix file. |
| 0146 | Guest-detail removals are erasures (irreversible by design). Search is functions only. |
| 0148 | Data: every existing club approved and marked in service; 14 policies; publication guards. A fix file can correct marks. The marks cannot be set by a signed-in user (guard trigger). |
| 0149 | Grants only. If it refuses (strict), nothing is applied: stop and compare the named functions with the repository; never widen the list on staging. A wrongly revoked helper is re-granted by a fix file (the earlier grants are listed in `docs/security/INTERNAL-HELPERS.md`). |

**Never:**
- edit or re-run an applied file;
- reopen the legacy doors;
- restore over staging;
- change a ledger or access-log row.

## 6. Installed 0.8.0 clients throughout the transition

**Behavioural (§4 C-lines).** At 0135 and after each of the 14 files, the workflow's own post-S1 verify suites pass in full on the rehearsal database, clock-dependent S4 included:
- staging smoke: bookings through `booking_quote`/`reserve_quoted`, replay tokens, holds, moves, staff walk-ins, past times;
- staging cancel: cancellations and refunds.

**Static (stage-compat, one stage per file, `supabase/tests/promotion/stage_plan_per_file.txt`), reference 0135:**

| Client | Commit | Stages | MISSING / REGRESSION / refused / manual |
|---|---|---|---|
| website on int (deployed staging line) | `e7209cba` | p0136–p0149 | 0 / 0 / 0 / 0 at every stage |
| 0.8.0 release website (candidate 9) | `56e79127` | p0136–p0149 | 0 / 0 / 0 / 0 at every stage |
| 0.8.0 app (Android #21 build) | `b4a7498d` | p0136–p0149 | 0 / 0 / 0 / 0 at every stage |
| 0.8.0 app with Aux's date-rollover OTA (#448) | `31002d48` | p0136–p0149 | 0 / 0 / 0 / 0 at every stage |
| 0.9.0 app (Aux p7, #449) | `e79a6256` | p0149 | 0 / 0 / 0 / 0 (with p7's own reviewed `manual.json`; 104 newly allowed calls, expected) |

**F-W1 (corrected 13 Dec).** My first draft said the verify suites on int still booked through the closed doors. That was
**wrong**:
- #433 (merged into int on 11 Dec, `568006c0`) made `verify`, `smoke` and `cancel` book through `booking_quote` → `reserve_quoted`, with their own temporary club (clock-independent).
- Only the #441 line lacked them. #441 is 15 commits behind int, which is why the integration (I-1, below) is needed.
- On the integration tree the rehearsal ran with int's own suites: **43/43, smoke 62 and cancel 34 at every stage, S4 included**.

**I-1 (integration).** The promotion PR is cut from `prep/090-readiness-int` (#441 + this branch + int `e7209cba`), not from #441 alone. Two conflicts were resolved:
- `staging-db.yml` options: int's `device_fixtures_retire` plus the 0.9.0 club fixture actions;
- `m1_0126_verify_cases.sh`: int's club-local 10:00.

The drafts are byte for byte unchanged and no numbered migration changed. The full matrix there: RELEASE-REGISTER-090.md §3.

## 7. Production from 0093 (live; register D; none authorized)

- `supabase/tests/live/live_sequence_090.sh` at this head: 0093 → 34 numbered files → the 14 files, one transaction each, `LIVE SEQUENCE 090: PASS`.
  - at 0135: `f0eef8cd610598d938bb738f6dc5f11b`, the same as a straight build;
  - at the end: `393d0c55294e71d6892f262c9f33d789` (983b821b; before `12183c94…`, #441's `bf891d4d…`), the same as a straight build and the manifest.
- `supabase/tests/live/live_interrupt_090.sh`: every one of the 48 steps is killed before COMMIT on a 0093 database with seed and live-like data, which then stays exactly as before; the step is then applied: **97 of 97 ok, `LIVE INTERRUPTION 090: PASS`** (Z1: the end schema equals a straight build).
- Open before any live step:
  - decision L1 (0105–0110 and 0114, inert payment schema);
  - `live-db.yml` brought to `main` and extended past 0112 with these steps (its own phrases, preflights and postchecks; the c090 checks can be reused with the live identity checks);
  - a verified live backup and the live fingerprint compared with a local 0093 build;
  - live clients at a version that works at each stage.

## 8. Re-runs at this head (evidence)

- `migration_interrupt.sh`: 30 checks, 0 failed, `MIGRATION INTERRUPTION: PASS` (each of the 14 killed before COMMIT leaves the database exactly as before, then applies; Z1, Z2)
- `live_sequence_090.sh`: PASS (above).
- `promote_090.sh verify` on a promoted tree: VERIFIED; release set: PASS.
- `gen_c090_checks.py --check`: up to date.
