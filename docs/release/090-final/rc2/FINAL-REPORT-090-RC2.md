# MatchSlot 0.9.0 — release candidate rc2 for independent approval (Main, 14 Dec)

**Nothing merged into a shared branch, frozen, promoted, migrated, deployed, backed up, configured or activated.**
Independent reviewer: ChatGPT. Next milestone: independent technical approval of this one candidate.

## 1. The candidate

| | Identity |
|---|---|
| **Release candidate rc2** | **#486 `rc/090-rc2` `c3d3d0fe14af97c3cfe1b910e69c195813cbf01c`**, tree **`2b84b7f50852335d2c941d56987da679248eaf01`** |
| RC1 reference (unchanged) | #484 `rc/090-rc1` `3e72d1157072b0fd251ca07d3471e0d843b398cc`, tree `aba813e4` |
| Built as | RC1 → fast-forward to Main's corrections #485 `1f048188` → true merge of Aux #483 `edc196e2` (`a80ea81c`) → merge of #485 `f33740c5` (page 8, `c3d3d0fe`) → **pending: one merge of Aux's contract-only commit** (§3) |
| Trees | src `c7df44b1`; `mobile/` `9c7196c8` (app code `9a55ea86`, unchanged since RC1; test-only changes); drafts `8e2f2d37`; migrations `c986c569`; manifest `4760ef80`; `vercel.json` `55c07ba3` |
| Schema | `ae0d9b0491245be5e59a8613edd449c6`, built from the candidate's own files (0144 last); applied 0001–0135 digest `9d690edf56c022ce` |
| Contract | `docs/release/090/release-contract-090.json` from Aux `edc196e2`: mobile `9c7196c8` correct; Main and integrated src still RC1's (`789fb9a2`, `2f2db907`); to become `f33740c5` / `c7df44b1` / `c7df44b1` by Aux's pending commit |

## 2. Your points

**1. RC1 kept.** `rc/090-rc1` is still `3e72d115`; rc2 is a new branch and PR.

**2. #485 integrated (isolated candidate only).** All three corrections are in rc2, plus the page 8 fix (point 7).

**3. Backup gate: what it validates, and the demonstration.** For 0136 only, the workflow refuses before the preflight
unless all of these hold:

| Required | How it is established | Demonstrated by |
|---|---|---|
| Correct staging database | the backup run printed exactly one `Backing up: staging (project pwznauyioqykdwodwpvx, …)` (written by `backup-target.py` after it validated the connection), and the 0136 job's own connection names that project | D1 live backup, D2 other project, D3 no line, D4 two lines: refused; rehearsal G6e (job on another database): refused |
| Successful completion | `db-backup.yml`, started by hand from a reviewed branch, `completed/success`, one `Kept:` line, artifact still held | C1 failed, C2 in progress, C3 push-started, C4 other branch, C5 other workflow, C6 artifact expired, C7 no Kept line: refused |
| Integrity verification | one `RESTORE VERIFIED` line (restored into a throwaway database, rows, data hashes, security and schema fingerprint compared) and one encryption check naming roles, schema, data, security and counts, both **before** `Kept:`; the sha256 typed = the kept one (Paul checks it on his copy) | I1 no restore line, I2 restore line after Kept, I3 a part missing, I4 no encryption check, I5 sha256 mismatch, I6 malformed: refused |
| Database stage | the backup run recorded `source stage: 135 applied, last 0135_push_token_possession.sql` (new, read only); the apply requires it to equal staging's stage at that moment, and no migration recorded after the backup started | S1 none, S2 unreadable, S3 two: refused; rehearsal G6c other stage, G6d no stage, G6b older than the last migration: refused |
| Backup age | at most 12 h, not in the future | G1 12.5 h, G2 future: refused; A2 11.9 h accepted |

Results: `staging-backup-proof-090.py` **26/26** (A1 to A3 accepted, the rel080 use unchanged); staging promotion
rehearsal on the gate **64/64** (A0136 applies with a proved backup; G6a to G6e refuse with nothing applied). The rest of
the rehearsal is unchanged: 14 files, the 0.8.0 checks after each, interrupted runs, end schema `ae0d9b04`.
The new CI test runs in `workflow-checks`.
Limit: the gate trusts GitHub's run record and log, and that `db-backup.yml` on an allow-listed branch is the reviewed
one, as the 0.8.0 proof did.

**4. App-functions evidence: invalidated and replaced.** Every earlier `app_functions.sh` result is **invalid as
final-stage evidence**: the suite read `club090s8`, a separately built database, while `run_all.sh` labelled the line
with `club090`'s stage. That includes the app_functions PASS inside the "60 suites" of the 14 Dec full-day report (on
RC1 the same line FAILED, the database being gone). The other suites read `club090` and stand. Replacement on rc2: `club090` rebuilt from rc2's files (`stage final (0144 last), schema ae0d9b04…`);
`app functions: database club090, schema ae0d9b0491245be5e59a8613edd449c6`; **135 of 135** present and executable by
`authenticated`; negative control (revoked grant) detected; PASS.

**5. Aux.** Contract and the four promotion records: see §3.

**6. Corrections confirmed, exact source at rc2** (files unchanged since RC1 except where noted)

| Correction | Source | Proof |
|---|---|---|
| **Financial wording** (scope, not calculation) | `src/app/staff/[slug]/money/page.tsx`: L42 `upcoming` = confirmed and not played; L63 card "Owed for completed bookings"; L64 "Earned … upcoming bookings of this day: $X, not earned yet"; L68 `money-corrections` line (cash and card after voids); L97 "Not paid in full (n)" with "owed for completed bookings, to collect for upcoming ones"; L154 per row "to collect" or "owes". Also `overview/page.tsx` L70 "Owed: played and no-shows today"; `reports/page.tsx` L100 column "Owed (completed)"; `customers/CustomersView.tsx` L85 "Left to pay"; `money/actions.ts` L45 "Left to pay on this booking". Figures from `club_period_report` (`0141:493`) and `club_money_day` (`0142:316`) are unchanged | `money_presentation_ws4.sh` 7/7: card 3500 = completed only; upcoming 2600 only in the list; overview 2500; earned 4000, reserved 3000; cash 500 and card 400 after a 300 void; void kept |
| **200 % booking sheet** | `src/app/staff/[slug]/DayCalendar.tsx`: L165–167 toolbar pinned only while ≤ 40 % of the screen; L933 `data-pinned`; L1309 sheet `max-h-[calc(100dvh-0.5rem)] overflow-y-auto overscroll-contain`; same limit on `club/[slug]/PlayerGrid.tsx` L322, `courts/BookSheet.tsx` L121, `components/SafetyConfirm.tsx` L31 | `a11y_responsive.mjs` L65, L77 (list view at 200 %), L123–125 (toolbar leaves the calendar), L158–169 (sheet from list and grid on screen, both actions present); 320 / A17 / iPhone 11 × 100/135/200 % matrix; journey 371/0 on rc2 |
| **Team permissions** | `src/lib/club/responsibilities.ts` L10–36: 15 rows, each with its database rule (single closure rank 1; reopen rank 1; weekly closures 2; hours 2; courts and prices 2; payments 1; void own entry 24 h; owner money 3; totals and reports manager 93 days, owner all; end of day; staff management 2/3); rendered by `team/page.tsx` L90 | `responsibilities.test.ts` (4 tests); agrees with the app's `mobile/lib/desk/access.ts` L17–18 (`close_court` 1, `money_record` 1, `money_totals` 2, `settings_edit` 2, `team` 2); `closure_permissions_ws7.sh` 20/20 |

One precision note, **nonblocking, not changed**: reception can also *see* a day's booking-by-booking money list (needed to
record payments) for the last 93 days (`club_money_day_visible`, `0141:174`); the table shows this under "Record
payments" without the 93-day limit. The reviewer may ask for one more word; otherwise 0.9.1.

**7. Page 8.** Actual obstruction, now fixed. Arriving on a club page scrolled the window by itself (107 px at 1440,
186 at 1024, 211 at 390), because centring the chosen date with `scrollIntoView` also scrolls the page; at 1440 the club
name arrived under the sticky header. Fix: `src/app/club/[slug]/PlayerGrid.tsx` (the date strip scrolls on its own, the
window is not touched). Check added to `a11y_responsive.mjs`: **3 FAIL before (control), 3 ok after**, page at the top,
name below the header, date visible, at 1440, 1024 and 390. Page 21: nonblocking, untouched.

**8. Backups and recovery.** Weekly staging backups during development: accepted; the schedule is prepared (off, behind
a repository variable) on #466 and is not part of rc2; enabling it is a separate authorization. A scheduled backup never
satisfies the 0136 gate (hand-started only), so the campaign backup is always a fresh one.
Recovery: `INTERRUPTED-PROMOTION-RECOVERY-090.md` (every interruption case, resumption rule with a new backup after a
failure or a long pause, data recovery into a scratch database only, git promotion interrupted).

**9, 10. B2 and Healthchecks.io:** accepted in principle; nothing created or configured. The review packages are
`rc1/B2-FINAL-REVIEW-090.md` and `rc1/PUSH-MONITORING-FINAL-090.md`.

## 3. Coordination with Aux (shared contract, four promotion records)

- Aux's head `edc196e2` (contract mobile tree `9c7196c8`, his half and the RC1 values for Main) is in rc2;
  `release-gate-controls.sh` 37/37 and `release-verify.sh` pass on every identity line except one.
- **Open, Aux's action:** the contract's Main and integrated src values still describe RC1 (`34510ed9`/`789fb9a2`,
  integrated `2f2db907`). rc2's are `f33740c5` / `c7df44b1`, integrated `c7df44b1` (the page 8 fix changed `src`).
  Asked on #486 for one contract-only commit; Main merges it into rc2 once, and that merge is the final candidate.
  No reply from Aux yet.
- Aux confirmed the #485 changes on 14 Dec (`app_functions.sh`: "keep yours"). The `expected-delta.sh` scope
  (Aux's app-successor check, not a gate for the integrated tree) is put to him for confirmation.

The four promotion records, in order: (1) 14 moves drafts → `migrations/0136–0149`, (2) `release_set.sh`,
(3) numbered `requirements.json`: one promotion commit, admitted exactly by `post-freeze-check.sh <frozen> <promoted>`;
(4) `deployed-stages.txt` `staging=0135→0149`, written only after 0149 is recorded on staging, admitted exactly by
`post-freeze-check.sh <promoted> <build>`. Aux rehearsed this on RC1 plus his head; Main agrees.

## 4. Evidence on rc2

Local logs: `/home/claude/evidence/rc2/`. Only what rc2 changed was re-run; drafts, migrations and manifest are
byte-identical to RC1, so RC1's database results (66 suites less the two corrected ones, 75 controls, 7 gates,
stage-compat at all 14 stages) carry over; CI re-runs the full browser journeys and database regression on #486.

| Run on rc2 | Result |
|---|---|
| Schema built from the candidate's files (`schema-fingerprint.sh`, `build.sh`) | `ae0d9b04`, `stage final (0144 last)` |
| Core (`EXPECT_FINGERPRINT`) | 407 checks, 0 failures; `core stage: schema ae0d9b04…, last applied 0144_internal_helper_grants.sql` |
| `app_functions.sh` (corrected) | 135/135 on `club090` `ae0d9b04`; control caught |
| `booking_safety_ws5.sh` (corrected) | 41/41 |
| Backup proof test (`staging-backup-proof-090.py`) | 26/26; existing HTTP proof test 64/64 |
| Staging promotion rehearsal (int's own suites) | 64/64 |
| Browser: `route_access` + `a11y_responsive` (incl. page 8 check) | 265/0 and 371/0; the page 8 check 3 FAIL on the unfixed build |
| Aux's gate controls (`release-gate-controls.sh`) | 37/37 caught |
| Lost-response files and context | UNCHANGED (accepted at `2881a8ee`) |
| `CONTRACT_REF=… release-verify.sh <rc2> drafts --integrated` | every identity line `same` (mobile, drafts, migrations, manifest, requirements, digest, P12 table) except `integrated src tree c7df44b1 (contract 2f2db907)`: the pending contract update |
| CI on #486 (`c3d3d0fe`) | green: Workflow checks (incl. the new backup-proof test), Website, Database regression, browser journeys (all, incl. the page 8 check), credentials, layout, Mobile Jest; stage-compat (website and app) fails at 0135 **by design**; Vercel skipped |

## 5. Classification

| Item | Class |
|---|---|
| Independent approval of rc2 | **Blocks freeze** |
| Verified staging backup (fresh, gated), O1–O3, the 14 apply authorizations | **Blocks staging** |
| B2 live backups, live sequence from 0093, O4, phone acceptance | **Blocks production only** |
| Team table "93 days" word for reception's money list; page 21 label | nonblocking |
| Website staff-initiated proposals | **Deferred to 0.9.1** |
| Push and its monitor, photo uploads, online payment | **Deferred** (off) |

## 6. Links

- Independent review package: https://github.com/paulsaad/courtbook/blob/qual/090-day15/docs/release/090-final/rc2/REVIEW-PACKAGE-090.md
- Owner read-only checks O1–O5: https://github.com/paulsaad/courtbook/blob/qual/090-day15/docs/release/090-final/rc2/OWNER-READONLY-CHECKS-090.md
- Staging sequence: https://github.com/paulsaad/courtbook/blob/qual/090-day15/docs/release/090-final/rc2/STAGING-SEQUENCE-090.md · Recovery: https://github.com/paulsaad/courtbook/blob/qual/090-day15/docs/release/090-final/rc2/INTERRUPTED-PROMOTION-RECOVERY-090.md

## 7. Final integration status (14 Dec, evening)

| Revision | Commit / tree | State |
|---|---|---|
| rc2 + Aux's contract `a768a778` | `30a6695deb0ccf77768d9280fd8001d0f14a4b16` / `733eed288c4eceda288cdf7b844251e4c0703b59` | `release-verify --integrated` PASS (`CONTRACT_REF=a768a778`); gate controls 37/37; fingerprint `ae0d9b04`; rehearsal 64/64; CI green except stage-compat at 0135 (by design) |
| Its numbered stage (records 1–3), #487 | `63ae9add262ff07e7c68bbd52366da25cb56dea4` / `f7c7d3e9a04aca1ccc5be9e851c18795e410b2a5` | `post-freeze-check` PASS (tree recomputed from rc2 alone); `release-verify numbered --integrated` PASS; fingerprint `ae0d9b04` (141 files); record 4 rehearsed; **CI red** (below) |

**Finding (blocks freeze):** until now the database regression list (72 suites) only ever ran at 0135; drafts were applied for
the core and browser journeys only. The numbered commit is the first full run at the 0.9.0 schema. It exposed tests
keyed on "drafts present" or on pre-0.9.0 roles, plus one real harness defect (0055's re-application left an older
`confirm_payment` in the shared test database, previously hidden by the whole-folder re-run). No product defect was
found: every failure traced to a test expectation or fixture that predates the reviewed 0.9.0 design (roles 0136,
owner-only money WS23, helper grants 0149).
- Main's side fixed: #485 `644103e4`, tests only. CI trials: #488 (drafts) green; #489 (numbered) Database checks green
  (72 suites, browser journeys, website stage-compat at 0149).
- Aux's side open: 8 Jest tests and the mobile stage-compat s7 step assume drafts. Asked on #486.

**Final cut:** rc2 + #485 `644103e4` + Aux's commit, merged once; numbered stage regenerated; CI on both; then the
review links are pinned to those commits.
