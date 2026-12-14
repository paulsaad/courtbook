# MatchSlot 0.9.0 — final backend, website and release convergence (Main, 14 Dec)

**Nothing merged into a shared branch, frozen, promoted, migrated, deployed, built, published, activated or configured.**
Isolated branches and draft PRs only; local databases and synthetic fixtures only.

## 1. Exact revision

| What | Identity |
|---|---|
| **Joint candidate** | **#484 `rc/090-rc1` `3e72d1157072b0fd251ca07d3471e0d843b398cc`**, tree `aba813e44c3343a74db9c7751fba7da80cded9c1`, base int `e7209cba` |
| Its inputs | Main #481 `prep/090-final-6` `34510ed9` (src `789fb9a2`); Aux #483 `aux/090-final-day` `81c34c16` (app code `9a55ea86` = `3a8cd818` + the customer-removed note text); backend #467 `852f69d3` |
| Candidate trees | src `2f2db907` (= Main's `789fb9a2` + the privacy-page map text from Aux); `mobile/` `66c156fa`; `supabase/drafts` `8e2f2d37`; `supabase/migrations` `c986c569`; `vercel.json` `55c07ba3` (no push schedule) |
| Backend | manifest blob `4760ef80`; fingerprint **`ae0d9b0491245be5e59a8613edd449c6`**; applied 0001–0135 digest `9d690edf56c022ce` |
| Proposed follow-up (before freeze) | **#485 `qual/090-backup-gate` `dcc02b25`** on the candidate: 0136 requires a verified backup; two test-harness corrections (§2) |
| Superseded, do not merge | #482 `joint/090-day15` (earlier trial); #481 and #480 wholesale (their release paths are in #484) |

Remote heads verified 14 Dec: int `e7209cba`, c9 `852f69d3`, prep-6 `34510ed9`, #479 `0d147c04`, #480 `698c4d3b`,
#483 `81c34c16`, #484 `3e72d115`, #485 `dcc02b25`.

**How the candidate was cut (once):** step 1 `919e3bb1` = int + 413 Main release paths from `34510ed9` (31
preparation-only documents left out); step 2 a true merge of Aux `81c34c16`. Conflicts: 21 add/add files where Aux
carried older Main copies → Main's; native contract and 9 contract JSONs → Aux's (regenerated on the final schema);
`.gitignore` → Aux's (Main's + 2 lines); `m1_0126_verify_cases.sh` → Main's; a stray `.pyc` and 7 preparation documents
removed. Path classification: 587 Aux, 225 both, 179 Main, 0 other. Aux's work was not otherwise changed.

## 2. Corrections in this round

| # | Where | Problem | Correction | Evidence |
|---|---|---|---|---|
| C1 WS4 | `staff/[slug]/money`, overview, reports, customers, money actions (#479 `80adf80b`, `64718ec9`) | "Outstanding" mixed what is owed for completed bookings with what is still to collect for upcoming ones; cash and card silently net of voids | **Accounting-scope wording only, no semantic change**: "Owed for completed bookings", upcoming shown as "to collect", a line saying cash and card are after corrections | `money_presentation_ws4.sh` 7/7 (own club; played, no-show, late cancel, upcoming, void) |
| C2 WS5 | `DayCalendar.tsx` list view, sheets (`2ce24497`, `bccba987`, `0d147c04`) | at 200 % text the staff sheet's top was −1418 px (actions unreachable); the sticky toolbar covered 513/786 of 844 px; phone numbers overflowed | phone and status truncate; toolbar pinned only if ≤ 40 % of the screen; sheets `max-h-[100dvh-0.5rem]` with their own scroll (staff, player grid, Courts BookSheet, SafetyConfirm) | 320, A17 412×915, iPhone 414×896 × 100/135/200 % × list/grid: on screen, 4 actions reachable, notes readable; Enter opens with focus inside, Escape returns focus; `a11y_responsive` 368/0 |
| C3 WS6 | Team page (`src/lib/club/responsibilities.ts`, `team/page.tsx`) | the matrix said reception could not close courts and merged distinct rights | 15 rows, each naming its database rule (single closure 1, reopening 1, weekly closures 2, hours 2, courts and prices 2, payments 1, corrections own 24 h, owner money 3, totals 93 days / all, staff management 2/3) | unit test; agrees with the app's `mobile/lib/desk/access.ts` (`close_court` 1, `settings_edit` 2, `money_totals` 2, `team` 2) |
| C4 WS2 | `supabase/tests/run.sh`, `database-checks.yml`, `harness_gates_ws2.sh` | the core run did not state the schema it tested | prints `core stage: schema <fp>, last applied <file>`; `EXPECT_FINGERPRINT` stops on mismatch (CI reads it from the manifest) | §4 |
| C5 WS3 | `interactions_ws11.sh` I8/I9 | shortening vs cancellation not covered | both orders | 10/10 |
| C6 WS8 | `verify-lost-response-context.sh` | hashes alone do not prove registration | importer set and gate statements word for word | 6 planted defects caught; UNCHANGED at `2881a8ee`, `a1517d3d`, `81c34c16`, `3e72d115` |
| C7 (#485) | `staging-db.yml` 0136 apply | "verified backup before 0136" was a register step only | enforced: placement-job proof ≤ 12 h, no migration after it | rehearsal cases G6a/G6b (§4) |
| C8 (#485) | `booking_safety_ws5.mjs` B4 | setup "booking starting now" collided with a fixture booking at 12:43 UTC (40/41; exclusion in the **setup**) | free court for that hour, as the 6 h case | 41/41 |
| C9 (#485) | `app_functions.sh` (Aux's suite) | default database `club090s8` absent → all "missing"; earlier its line carried club090's stage tag while reading another database | reads `club090` (final stage) and names the schema | 135/135 on `ae0d9b04`, control caught; Aux told on #483 |

Also corrected: several documents and comments dated this work "15 Dec"; today is 14 Dec (branch names kept).

## 3. Blockers, by class

| Item | Class |
|---|---|
| Independent review of #484 (+ #485) against `REVIEW-PACKAGE-090.md` | **Blocks freeze** |
| Paul's decision to merge #485 into #484 (or freeze without it, with the backup step procedural) | **Blocks freeze** |
| Aux's contract `docs/release/090/release-contract-090.json` still holds Main's old half (`main.reviewHead 4e2ebc6d`, `srcTree d45bd7e9`, `integrated.srcTree 2d21907e`); correct values `34510ed9`, `789fb9a2`, `2f2db907`. `release-verify.sh --integrated` FAILs only on that line | **Blocks freeze** (Aux; asked on #483) |
| Freeze order: Aux freezes before numbering (4 allowed records); Main's register numbered first. **Main adopts Aux's order** | resolved, Paul confirms |
| Verified staging backup, O1–O3, 14 apply authorizations | **Blocks staging** |
| B2 (live backups out of GitHub); live sequence from 0093 (`live-db.yml` past 0112, decision L1); O4 | **Blocks production only** |
| Physical acceptance on phones | **Blocks production only** (it gates the store builds, not the staging migration) |
| Website staff-initiated time proposals | **Deferred to 0.9.1** (decision) |
| Push activation and its monitor; photo uploads; online payment | **Deferred** (stay off; push monitor blocks push activation only) |
| Page 21 empty-state label and page 8 header (superseded assignment e35db26f) | not addressed this round; page 8's covering toolbar is what C2 fixes, not re-checked against that page; Paul to say whether either matters for 0.9.0 |

## 4. Database evidence (candidate `3e72d115`, final stage, draft 0144 last)

Logs: `/home/claude/evidence/rc1/` (local); summary posted on #484.

| Run | Result | Stage proof |
|---|---|---|
| club090 suites (`run_all.sh`) | **66 suites: 64 PASS, 2 FAIL** — both harness defects (C8 setup clash, C9 wrong database), each **PASS on #485** (41/41; 135/135) | each line tagged `final (0144 last)`; `club090` rebuilt if not |
| Planted-defect controls | **75 of 75 caught**, 0 not applied | same database |
| Harness gates (WS2) | **7 of 7** variants judged as expected: V1 release accepted `ae0d9b04`; V2 no 0144 refused `e3259a59`; V3 missing 0147 and V4 0144 before 0153 refused by 0144's own position check; V5 edited 0135 `103274db`; V6 extra migration `972c9a08`; V7 changed draft `834cd13c` | fingerprints printed per variant |
| Core (`supabase/tests/run.sh`, `EXPECT_FINGERPRINT`) | **407 checks, 0 failures** | `core stage: schema ae0d9b04…, last applied 0144_internal_helper_grants.sql` |
| Browser journeys (13, Chrome) | **970 checks ok, 0 FAIL**; **8 of 8 controls caught** | built on the final stage |
| Unit tests (vitest) | **209 files, 2478 passed, 1 skipped** — the skipped one asserts Chrome exists only when `REQUIRE_CHROME` is set (CI); the Chrome-dependent tests themselves ran | — |
| Staging promotion rehearsal (`.github/tests/staging-promotion-090.sh`, staging's own apply step from the YAML) | **59 of 59** on #484; **61 of 61** on #485 (adds G6a 0136 without a verified backup refused, G6b backup older than the last migration refused), and 61 of 61 again with int's own deployed suites (`VERIFY_REF=e7209cba`: smoke 62, cancel 34 at 0135 and after each of the 14 files): G1–G5 refusals; A0136–A0149 one run each with preflight, postcheck and the 0.8.0 smoke (58) and cancel (30) suites at every stage; I1 cut mid-file rolled back, I2 lost answer reported IS APPLIED, I3 strict 0149 refuses drift; Z1 end schema `ae0d9b04` = straight build = manifest; Z2 existing bookings and payments unchanged, only the documented backfills | per stage |
| Old websites at every stage (stage-compat, `p0136`…`p0149`) | int `e7209cba` and the 0.8.0 release website `56e79127`: **0 missing / 0 regression / 0 refused / 0 manual at all 14 stages** (145 table + 250 rpc calls each) | scratch DB per stage |
| New website at `p0149` | **0 / 0 / 0 / 0** (158 table + 330 rpc calls); at 0135 CI refuses it **by design** | — |
| 0.8.0 app and 0.9.0 app | 0.8.0 app (Android #21 `b4a7498d`) and 0.8.0 with the date-rollover OTA `31002d48`: **0/0/0/0 at all 14 stages** (25 table + 91 rpc calls); 0.9.0 app (candidate) at `p0149`: **0/0/0/0** (36 table + 158 rpc calls) | — |
| CI on #484 | green: Website, Workflow, Database regression, browser journeys, credentials, layout; **stage-compat (website and app) fails by design** at 0135 (app: 54 missing at 0135, 0 at its own 0.9.0 stage); Vercel builds skipped (Ignored Build Step) | — |


What the numbers qualify: the **66 club090 suites** and **75 controls** qualify the 0.9.0 backend at `ae0d9b04` with
both clients' calls; **core 407** qualifies the whole schema 0001–0135 + 14 drafts (website-independent; its line now
states the schema). The **7 gate variants** prove the harness refuses a missing file, a wrong order, an incomplete
schema, an edited applied migration, an extra migration and a changed draft (each with a different fingerprint or an
explicit stop). Nothing was re-run only to raise a count.

## 5. Joint status with Aux

Aux's #483 tooling reviewed and exercised: `release-gate-controls.sh` 32/32 caught at `81c34c16` (genuine states
PASS); `post-freeze-check.sh` refused extra, edited, missing, swapped, website-change and requirements-change cases; the
`expected-delta.sh` residual I reported (it accepted an extra file and an edited 0135) was closed by Aux himself. On the
candidate: `release-verify.sh HEAD drafts` PASS; `--integrated` FAIL only on the contract's stale `integrated.srcTree`.
Lost-response files and context UNCHANGED. One manifest, one contract; exact paths and hashes everywhere (no transforms
other than `promote_090.sh` and `number-stage.mjs`, both verified by hash afterwards).

## 6. Review index

`docs/release/090-final/rc1/REVIEW-PACKAGE-090.md`: every safety property → function, file and line at `3e72d115`
(overlap, quotes, idempotency, finance, shortening, proposals, closures, authorization and revocation, coaches, grants,
test-mechanism exclusion, switches, promotion tooling), PR list, spec revision. Test counts are listed separately.

## 7. B2

`B2-FINAL-REVIEW-090.md`. Policy: weekly scheduled staging backup (gate kept) + a mandatory verified backup before any
consequential promotion; live by hand. Protects the **backups** against a compromised developer account (write-only key,
compliance lock, offline private key); does not protect the live database itself. $0 expected (10 GB free; 1.7 MB per
backup). Shortest setup about 30 minutes. Workflow change not written.

## 8. Push monitoring

`PUSH-MONITORING-FINAL-090.md`. Healthchecks.io, one check, $0 (20 checks, 100 log entries). Detects stop (also when
empty), failure, partial failure, stuck queue, accidental disablement; intentional disablement via a sticky pause (no
false alarm); ping-path failure detected late; a full Healthchecks outage is not detected (accepted). Code not written.

## 9. Owner actions

1. Name the independent reviewer for #484/#485.
2. Decide #485 (merge into the candidate before freeze).
3. O1–O5 read-only checks, one session (`OWNER-READONLY-CHECKS-090.md`).
4. Then, each separately: freeze → promote → backup → 14 applies → verify → website → fixture → builds → phones.
5. B2 and push monitoring: approve the designs (no setup now).

## 10. Staging sequence

`STAGING-SEQUENCE-090.md`: 23 steps, each **AUTH** marked, with stop conditions, interruption rules, compatibility of
the old website and the 0.8.0 app at every stage, deployment order (database → website → builds) and rollback limits.

## 11. Verdict

**Candidate #484 `3e72d115` (with follow-up #485 `dcc02b25`) is technically qualified and NOT frozen.**

- **Staging-build readiness:** no known technical blocker. Every final-stage suite, control, gate, journey and the
  staging rehearsal passes on the candidate (two harness defects found and corrected in #485, not product defects). It
  becomes ready to freeze after the independent review, Paul's decision on #485 and Aux's contract correction; staging
  then needs only Paul's authorizations and the verified backup.
- **Production readiness: NOT READY** — B2 for live backups, the live sequence from 0093 (`live-db.yml` and decision
  L1), O4, and physical acceptance on phones remain.
- Deferred, by decision: website staff-initiated proposals (0.9.1); push, photo uploads and online payment stay off.

FINISH — done for this candidate. QUALIFY — done locally; independent review pending. FREEZE, INSTALL, PILOT — each
awaits Paul's separate authorization.
