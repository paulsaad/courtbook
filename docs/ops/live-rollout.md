# Production (live) database rollout to 0178

Status: **prepared, never run.** Every run needs Paul's GO and his approval at the `live-db` gate. Workflow:
`.github/workflows/live-db.yml` (from `main` only). Groups and their order: `.github/scripts/live-steps.sh`.

## What is different on production
| Subject | Staging | Production |
|---|---|---|
| List of applied files | `staging_meta.applied` | `release_meta.applied`, started once by the action `ledger`. `staging_meta` must never exist here: its presence is how every script recognises staging |
| Attestation | `stage-attest.sh`, artifact `stage-attestation-…`, record `deployed-stages.txt`, branch int | `production-attest.sh`, artifact `production-attestation-…`, record `deployed-production.txt`, branch main. Checked with `STAGE_GATE_ENV=production`. Neither can prove the other |
| Structure | schema md5 of a local build | `live-identify.sh`: the DEFINITION of every object (policy conditions, constraints, triggers, indexes, defaults, rights, function text, buckets, live channel, jobs) compared with `supabase/live/production_inventory/<stage>.txt`; 32 planted changes under unchanged names are all noticed (`identity_controls.sh`); the same on PostgreSQL 16 and 17 |
| Expected red row | 0157, pg_net's queue | the same; 0158 follows in the same group |

## Actions
| Action | Writes | Needs |
|---|---|---|
| `identify` | no | confirm_ref |
| `ledger` | the list only | verified live backup ≤ 12 h, phrase `start the production ledger`, structure exactly 0077 or 0093 |
| `preflight` | no | group |
| `apply` | one group | backup ≤ 12 h, the group's phrase; group F also the address of the new website |
| `stage_attest` | no | |
| `worker_check`, `demo_switch_check` | no | |

## Groups
A first makes production exactly the repository's 0077 (`production_exact_0077.sql`: Windows line ends in its functions, two harmless rights), then 0078–0093 · B demo clubs hidden, 0099–0104 · C photos paused, 0111–0112 · D 0105–0110, 0114 (payment tables, inert) · E 0115–0125 ·
**new website deployed** · F 0126–0135 · G old booking route closed, 0136–0149 · H 0150–0162 · I 0163–0174 · J 0175–0178.

Each unit: preflight → one transaction (its files and their lines in the list) → postcheck. Locks are waited for at most 10 s,
a statement runs at most 5 min; both leave nothing behind.

## Stop conditions
1. `identify` is not exactly 0077 or 0093: stop. The differences are printed; they are reviewed first.
2. The backup is not RESTORE VERIFIED, or older than 12 h: nothing can be applied.
3. A preflight is not clean: that unit was not applied. Fix the cause, run the group again; it continues there.
4. A migration fails: that unit was rolled back whole. Same.
5. A postcheck is not clean: the unit IS applied. Stop, report, correct forward with a reviewed step.
6. "the outcome is unknown": run `identify` before anything else. Never repeat the group first.
7. The website does not serve the new commit: F does not start.
8. More than 6 hours have passed, or the second backup fails: stop at the end of the current group. Every group end is a stable state while the public site shows only the legal pages.

## Going back
Nothing is undone automatically. Before anybody uses production: Supabase's own daily backup of the night before, restored in
place from its dashboard (a separate GO; `LAUNCH-DAY.md`, "Going back"). After the first real booking: correct forward only.
After F the website from before the launch must not be promoted again: it cannot read bookings.

## Rehearsal
`supabase/tests/promotion/prod_rollout_rehearsal.sh` runs these same scripts from 0077 and from 0093 on production-like data
(2,000 bookings, 300 people, a real club), with planted failures: wrong order, staging marker, changed structure, a failing
migration, a connection cut during one, a lost confirmation after COMMIT. GitHub: `Production rollout rehearsal`, on a plain
PostgreSQL and on Supabase's own stack with nothing excused.

## Production's recorded state (30 Dec 2026)
Paul's read-only query on the live project (PostgreSQL 17.11): 972 objects, no staging marker, 3 accounts, no real club, no
upcoming booking. Compared line by line: 0077, except that `price_rules_no_overlap()` and `sync_match_with_booking()` may not be
executed by signed-in users. Both rows were found and accepted on 14 Nov 2026 (CourtBook native app plan). That query compared
function text, but only the names of policies, constraints, triggers and indexes: version 2 (`production-stage-check.sql`)
compares their definitions and must say "exactly 0077, with the two recorded rights differences" before anything is applied.
Rehearsed from that state, the rollout first stopped twice: before 0093 (Windows line ends) and after 0149 (269 rights instead of
271). Hence `set:exact-0077`, the first unit of group A.

**Explained, 30 Dec (Paul's second and third read-only queries).** Definitions: all 1,022 lines identical to 0077 with the two rights
differences. Text: 131 functions have CR-LF line ends; 125 are byte for byte the repository's once those are LF. The other six
(`assert_valid_court_slot`, `book_at_desk`, `cancel_booking`, `confirm_payment`, `record_club_payout`, `set_club_image`) have one
space on every blank line, 31 lines in all, and no other difference: no blank line lies inside a text literal, so they do the same.
`production_0077_line_ends.sql` rebuilds those exact bytes (checked by digest) and the rehearsal starts from them. The first
version of the `set:exact-0077` unit, CR-LF only, stops there and rolls back; the present one writes the repository's text and passes.

**Files and accounts, 30 Dec (Paul's read-only query):** no file in club-media, the only bucket; 3 accounts, 1 admin; no sign-in and no file change
in the last 7 days. So a rollback before the opening can lose no file, and nobody is using production.
