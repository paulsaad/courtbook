# 0.9.0 promotion register (WS11; Main, 13 Dec evening) — nothing here is executed or authorized

Every operational step: what runs, from which commit, what it needs, what Paul should see, and who authorizes it.
Values are the **current manifest** (`docs/club/090/backend-manifest-090.json` at prep/090-final-3 `2e6900b9`); the
table in `docs/club/090/PROMOTION-SEQUENCE-090.md` §1 was corrected on 14 Dec (WS19) to the same values (it had three
superseded hashes: 0138, 0148, 0149). The manifest is unchanged at `prep/090-final-4` `b23ca75e` and its 14 sha256 equal
the draft files there byte for byte.

## Fixed facts (re-confirmed today)
| Fact | Value | How confirmed |
|---|---|---|
| Staging baseline | **0135** | `deployed-stages.txt`; promotion rehearsal G-lines start at 0135 recorded |
| Production baseline | **0093** | `deployed-stages.txt`; no later live run exists |
| 0.9.0 range | **0136–0149**, 14 files, contiguous, no number reused | manifest; `promote_090.sh verify` (rehearsal P0) |
| Order | manifest order; the internal helper grants (draft `0144_internal_helper_grants`) is **0149, applied last** | manifest `files[13]`; staging-db.yml step refuses any other order |
| Draft → migration | 0140→0136, 0141→0137, 0142→0138, 0143→0139, 0150→0140, 0145→0141, 0146→0142, 0147→0143, 0148→0144, 0149→0145, 0151→0146, 0152→0147, 0153→0148, 0144→0149 | manifest |
| Byte identity | promotion = `git mv` of the drafts; each numbered file's sha256 must equal the manifest's, checked by `promote_090.sh` and again by the staging step before applying | `docs/club/090/SQL-IDENTITY-PROOF-090.md` |
| Schema fingerprint | **`ae0d9b0491245be5e59a8613edd449c6`** (local PostgreSQL 16 build of 0001–0135 + the 14 files, no fixture; `supabase/tools/attest/schema_fingerprint.sql`) | manifest `schema.local_build`; rehearsal Z1; live path Z1 |
| Previously applied migrations | 0001–0135 unchanged by every revision since #458 | `git diff e7209cba -- supabase/migrations` empty |
| Push / photos / payments | off / paused / no club online | each preflight STOPs otherwise |

## A. Before anything touches staging
| # | Step | Commit | Needs | Expected result | Gate |
|---|---|---|---|---|---|
| A1 | Visual approval of Direction A+ revision 2 and the 6-point amendment | design/090-a-plus `6e0600f8` | — | Paul's written approval | **Paul** |
| A2 | Visual implementation (website Main, app Aux) and remaining decisions | new branches | A1 | screenshots pass; no RPC change | development (allowed) |
| A3 | Final integrated qualification | the intended head | A2 | §WS12 campaign all green; failures and skips listed | development |
| A4 | Aux re-attestation | that head | A3 | 14/14 hashes, schema `ae0d9b04…`, native contract | Aux |
| A5 | **Scope freeze** | that head (record commit, tree, fingerprint) | A3, A4, independent review | frozen record | **Paul** |
| A6 | Promotion PR: `promote_090.sh promote` → `verify` → `release_set.sh`; CI | a branch from the frozen head | A5 | `PROMOTION 090: VERIFIED`, `RELEASE SET: PASS`; stage-compat green at the 0.9.0 stage | merge: **Paul** |
| A7 | Aux sets `numbered: true` | Aux's head | A6 merged | guards pass with the numbered names | Aux, then Paul's merge |

## B. Staging (project `pwznauyioqykdwodwpvx`)
| # | Step | File sha256 | Needs | Paul should see | Gate (exact phrase where the workflow asks) |
|---|---|---|---|---|---|
| B1 | Repository-secret metadata screenshot (names and dates only) | — | — | `docs/ops/REPO-SECRETS-SCREENSHOT-090.md` | **Paul** |
| B2 | Protected backup configuration | — | B1 | environments and reviewers as documented | **Paul** |
| B3 | Verified staging backup (Database backup workflow, staging) | — | B2 | run summary with restore-verify ok and the ciphertext sha256; ≤ 12 h before B6 | **Paul** approves the environment |
| B4 | `check` | — | — | 0135 recorded; nothing pending beyond the plan | Paul runs |
| B5 | `device_fixtures_check` | — | — | no 0.8.0 device fixture account or club (else retire/remove first, separately authorized) | Paul runs |
| B6 | apply 0136 `0136_club_roles.sql` (draft `0140_club_roles.sql`) | `02815d7638d60532…` | 0135 recorded; S1 doors closed; no 0.8.0 device fixture | preflight ok → applied 1 → postcheck ok → seed; club_staff staff→manager; admin_club_changes=refused | **Paul**: `apply 0136 club roles on staging` |
| B7 | apply 0137 `0137_club_money.sql` (draft `0141_club_money.sql`) | `4832cba1c7265f6a…` | 0136 | preflight ok → applied 1 → postcheck ok → seed; bookings.cancelled_cause backfill | **Paul**: `apply 0137 club money on staging` |
| B8 | apply 0138 `0138_club_portal_reads.sql` (draft `0142_club_portal_reads.sql`) | `e669c8b32eb8f23a…` | 0136, 0137 | preflight ok → applied 1 → postcheck ok → seed; functions/policies only | **Paul**: `apply 0138 club portal reads on staging` |
| B9 | apply 0139 `0139_club_desk.sql` (draft `0143_club_desk.sql`) | `94ec49c1bea5a293…` | 0136–0138 | preflight ok → applied 1 → postcheck ok → seed; setting no_show_undo_hours | **Paul**: `apply 0139 club desk on staging` |
| B10 | apply 0140 `0140_first_owner.sql` (draft `0150_first_owner.sql`) | `341b88c2f42b5679…` | 0136 | preflight ok → applied 1 → postcheck ok → seed; functions/policies only | **Paul**: `apply 0140 first owner on staging` |
| B11 | apply 0141 `0141_booking_notes.sql` (draft `0145_booking_notes.sql`) | `f83a1fb9762ea30a…` | 0136, 0137 | preflight ok → applied 1 → postcheck ok → seed; customer_removed_at on former players' guest bookings | **Paul**: `apply 0141 booking notes on staging` |
| B12 | apply 0142 `0142_late_arrival.sql` (draft `0146_late_arrival.sql`) | `213f1795b0efa98d…` | 0139 | preflight ok → applied 1 → postcheck ok → seed; functions/policies only | **Paul**: `apply 0142 late arrival on staging` |
| B13 | apply 0143 `0143_staff_close.sql` (draft `0147_staff_close.sql`) | `f072ba514603265c…` | 0139 | preflight ok → applied 1 → postcheck ok → seed; functions/policies only | **Paul**: `apply 0143 staff close on staging` |
| B14 | apply 0144 `0144_shorten_booking.sql` (draft `0148_shorten_booking.sql`) | `ea2453cb5dd8a97e…` | 0139 | preflight ok → applied 1 → postcheck ok → seed; setting shorten_overpaid=refuse | **Paul**: `apply 0144 shorten booking on staging` |
| B15 | apply 0145 `0145_reschedule_proposals.sql` (draft `0149_reschedule_proposals.sql`) | `2849b392b7d3ac68…` | 0139 | preflight ok → applied 1 → postcheck ok → seed; functions/policies only | **Paul**: `apply 0145 reschedule proposals on staging` |
| B16 | apply 0146 `0146_club_customers.sql` (draft `0151_club_customers.sql`) | `a6620ccc544dfb96…` | 0141, 0137 | preflight ok → applied 1 → postcheck ok → seed; functions/policies only | **Paul**: `apply 0146 club customers on staging` |
| B17 | apply 0147 `0147_desk_history.sql` (draft `0152_desk_history.sql`) | `6b5305202b3e99df…` | 0142 | preflight ok → applied 1 → postcheck ok → seed; functions/policies only | **Paul**: `apply 0147 desk history on staging` |
| B18 | apply 0148 `0148_club_onboarding.sql` (draft `0153_club_onboarding.sql`) | `fa80714706c8fa11…` | 0140, 0146 | preflight ok → applied 1 → postcheck ok → seed; existing clubs approved, in_service_before_090; publication guards | **Paul**: `apply 0148 club onboarding on staging` |
| B19 | apply 0149 `0149_internal_helper_grants.sql` (draft `0144_internal_helper_grants.sql`) | `6fdf089f1b0ddb3b…` | every file above | preflight ok → applied 1 → postcheck ok → seed; functions/policies only | **Paul**: `apply 0149 internal helper grants on staging` || B20 | `verify` (api, smoke, cancel) with `confirm_ref` | — | B19 | every suite ok at 0149 | Paul runs |
| B21 | Staging website deployment of the frozen commit; `deployed_accept` with `expected_sha` | frozen head | B20 | staging-web at the commit, Vercel built it, journeys ok | **Paul** (deployment) |
| B22 | Fixture `dfx-090-club.1` load / verify | Aux's reviewed fixture commit | B20 | load ok; verify ok | **Paul** (own phrase) |
| B23 | Native staging builds (EAS) | Aux's frozen app head | A7, B20 | Android versionCode 4, iOS build 5 | **Paul** (EAS) |
| B24 | Physical device acceptance (six sittings) | builds of B23 | B21–B23 | every row pass | Paul, Aux, Main |

Each of B6–B19 refuses **before writing** on: more than one number, a wrong phrase, the previous number not recorded, a
broken order, or a file that differs by one byte from the manifest. The read-only preflight STOPs on: the previous file
missing or this one present, anything later recorded, push on or sent in the last day, a non-demo club taking money
online, open legacy doors, any 0.8.0 device fixture, a transaction open over 60 s, a lock waiter.

## C. Production (live, from 0093): 48 steps in seven groups — none prepared to run
As `docs/release/PRODUCTION-PATH-FINAL-13DEC.md`: decision L1 (inert payment schema) first; `live-db.yml` on `main` and
extended past 0112 with these steps; a verified live backup < 12 h before each group; the production website at ≥ 0.8.0
before 0126; 0.9.0 (group 7) only after B24 is accepted. Every group: **Paul**, its own phrase.

## Partial failures and stop conditions (rehearsed)
| Situation | Meaning | Action |
|---|---|---|
| Refused before writing (G2–G5) | nothing applied | correct the input; re-run |
| Preflight STOP | nothing applied | read the STOP line; fix the condition; re-run |
| Connection cut before COMMIT (I1) | rolled back, not recorded | `check`, then re-run the same file |
| Answer lost after COMMIT (I2) | applied and recorded | `check` settles it; never re-run blindly; run its postcheck alone |
| 0149 refuses (I3, strict) | nothing applied | compare the named functions with the repository; never widen the list on staging |
| Postcheck fails | the file **is** applied | stop; report; forward recovery with a new reviewed file (PROMOTION-SEQUENCE §5); never edit an applied file, never restore over staging |
| Any fingerprint or hash differs from the frozen record | — | stop; nothing further |

**Explicit stop rule:** stop at the first red line; do not re-run a red step unread; an "undetermined" outcome is settled by
`check`, never by re-running.

## Transition compatibility
At 0135 and after each file: the deployed staging website (int `e7209cba`), the 0.8.0 release website and apps
(`56e79127`, `b4a7498d`, OTA `31002d48`) show **0 missing / 0 regression** (stage-compat per file) and the post-S1 verify
suites pass in full at every stage (rehearsal C-lines). Pausing between any two files is safe for 0.8.0 clients.

## Evidence at prep/090-final-3
Promotion rehearsal and live path re-run on this head: see the final report (WS14). Earlier on b1e7ddf9: promotion
59/59 (Z1 = `ae0d9b04…`), live path 97/97.
