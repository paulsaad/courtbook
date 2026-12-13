# MatchSlot 0.9.0 — final implementation and convergence round: consolidated report (WS1–WS14; Main, 13 Dec night)

Nothing was merged, promoted, frozen, migrated, deployed, built, published, configured or activated. Aux's branches
untouched (two PR comments: #462). Readiness: **NOT READY** for the scope freeze (§14).

## 1. Branches, PRs, commits
| PR | Branch @ head | Role |
|---|---|---|
| #458 | `club/090-c6` @ `983b821bea222686ebde6c9174179dabf6b2bbb3` | preserved |
| #461 | `club/090-c7` @ `a8a690c7` | preserved |
| #459 | `prep/090-final` @ `9343452f` | preserved |
| #453 | `ops/backup-daily-prep` @ `f801867c` | preserved |
| #463 | `club/090-c8` @ `93a24f0b` | preserved |
| #464 | `prep/090-final-2` @ `b1e7ddf9` | preserved |
| #465 | `design/090-a-plus` @ **`6e0600f8`** (was 55f68f41) | A+ revision 2 sources, shared spec, website plan |
| #466 | `ops/backup-b2-proposal` @ **`4400ec1e`** (was 28466c07) | B2 final recommendation |
| **#467** | **`club/090-c9` @ `852f69d3`** | new backend/website successor of #463 |
| **#468** | **`ops/push-schedule-090` @ `b64658ef`** (base c9) | push activation step 3, prepared, **not for the release tree** |
| **#469** | **`prep/090-final-3` @ head after this report** (code `2e6900b9`) | integrated preparation tree, DO NOT MERGE |

## 2. Fingerprints
- Backend schema (local PostgreSQL 16 build of 0001–0135 + the 14 files, no fixture): **`ae0d9b0491245be5e59a8613edd449c6`**
  (unchanged since #463: no database change this round).
- 0.9.0 files: 14, 0136–0149; the only file differing from #461 is 0148 (draft 0153), sha256
  `fa80714706c8fa111ff591420ec1504286353cd534e46e850ac275bb80a7ced6`. Full list: `docs/release/090-final/PROMOTION-REGISTER-090.md`.
- 0001–0135: no diff from int `e7209cba`.

## 3. Changes per workstream
| WS | Done | Kind |
|---|---|---|
| 1 | All baselines preserved; every change on new branches | — |
| 2 | A+ revision 2: prices follow the active contract (pay at the club: Court $45 · Booking fee None · Total $45; button and footnote as the website); logo lockup 64/24/12 (slogan at the standard's 12 px, fixed size at large text); 12 px floor (badges 11 px Bold); active tab filled emerald, no red bar; Report game/coach as a flag button + full row; initials by default (photos paused) with a separate photo page; **Arabic corrected** to Arabic content in the English LTR layout; limited 6-point amendment to standards v1.2. PDF 40 pages + ZIP | proposal (visual gate) |
| 3 | Shared visual specification (tokens with website and app mapping, type, spacing, radii, icons, components, prices, a11y, branding, convergence table with Aux); website implementation plan (order, files, tests, estimate) | preparation |
| 4 | Android channels: text → `messages` / `games` / `bookings`; iOS, syncs, challenges none; unmapped refused; test bound to the app's channel list | implementation (`c96b067e`) |
| 5 | **Correction: Vercel is Pro** (team `paul-bc50`, billing page; checked read-only). Official limit: every minute, 1-min jitter. One-minute schedule prepared on #468. Reliability reviewed item by item (`PUSH-QUALIFICATION-090.md`); gap: no missed-run alert yet | implementation (prepared) + review |
| 6 | Retired clubs: 6 new checks on alternative paths and authorized history (24 total), new control `readable` | implementation (`a08dfbb6`) |
| 7 | The four files named with blob and sha256; repeatable script; P11 `d7a7ed92` and `aux/090-arabic-ltr` unchanged | procedure (`verify-lost-response-files.sh`) |
| 8 | #360 merged into c9 (keyless screening, API-key fallback removed); full qualification table; recommendation | implementation + review |
| 9 | Corrections: no Google Maps key needed (MapLibre + OpenFreeMap); P11 already shows logos. Website logo parity planned in the A+ website work; map limitations documented | documentation |
| 10 | B2 final recommendation: safeguards vs boundaries; two sessions on one account are not independent authorization; rotation; integrity; recovery playbooks (GitHub/dev credential, application credential, recovery key, gpg key, B2 account); steps A–E in plain words; pricing re-checked ($0) | proposal |
| 11 | Promotion register with current manifest values (supersedes three stale hashes in PROMOTION-SEQUENCE §1), every step with commit, needs, expected output and gate; stop and partial-failure rules | preparation |
| 12 | Full local campaign + CI on the integrated tree (§4–§7) | qualification |
| 13 | Aux informed on #462: channels, Pro correction, re-attestation target, lost-response script, A+ convergence items, logo/map corrections, avatar contract unchanged | coordination |

## 4. Database and website results (prep/090-final-3, code `2e6900b9`, 13 Dec 19:12–19:57 UTC)
| Suite | Result |
|---|---|
| club090 matrix | **57 of 57 suites passed**, 0 failed, 0 timeout (incl. access_matrix 826, revocation_api 81, session_revocation 7, coach_visibility 56, retired_clubs 24, contention 91, money_races 45, perm_races 20, sustained 10 invariants, migration_interrupt 30) |
| core run.sh with the drafts in reviewed order | 407 checks, 0 failures |
| privileges | helper_grants 4/4, strict 5/5, inventory PASS |
| push.sh | 124 of 124 |
| photo | screening_publish 46/46, screening_cap 20/20; player_photos 113 checks, rollback 17, photo_races 66/66, photo_preapproval 122/122 (run on c9) |
| promotion rehearsal | **59 of 59**, Z1 = `ae0d9b04…`, Z2 data unchanged except the documented backfills |
| live path 0093→0149 with interruptions | **97 of 97**, Z1 equal to a straight build |
| website | tsc clean; vitest 200 files, **2421 passed, 1 skipped** (the "Chrome is available" check that runs only on GitHub with REQUIRE_CHROME; the four 360 px layout tests themselves ran) |

## 5. Security and booking-safety evidence
Concurrency and overlap (contention, matrix_races, hours_races), staff vs player and lost responses (payment_idem,
WS7 server idempotency 9/9), quotes and price changes (money_examples, decisions), cancellation cutoffs and duplicate
money (money_races, conservation, reconcile, stress, sustained), RLS/RPC and cross-club (access_matrix, route_matrix,
db_enforcement, gate_audit), staff suspension and revocation (revocation_api, session_revocation), account closure and
privacy (privacy, privacy_races), coach visibility (coach_visibility, retired_clubs C1/C2), direct table and anonymous
access (access_matrix, retired_clubs D1, Q1), storage (photo suites), test mechanisms excluded from production (WS7).
The agreed limits are unchanged: online revocation is immediate; an offline device and an already-authorized in-flight
operation are not recalled (accepted earlier; no regression found).

## 6. Negative controls
**72 of 72 caught**, 0 not applied (`controls/run.sh`, incl. retired_clubs gate, picker and the new readable).
Push channels: 2 of 3 mutants caught; the third (fallback for an unmapped text) is unreachable while a test forces the
mapping to cover all four texts. WS7: Aux U1–U6, C1–C6 and Main M1–M6 caught (13 Dec).

## 7. CI (GitHub) on prep/090-final-3
web, checks, credentials, layout, browser-journeys, database-regression: **success**. stage-compat: the by-design
failure only (MISSING 62 = the 0.9.0 objects staging lacks until promotion; REGRESSION 0); its push-event twin passes.

## 8. Remaining functional defects
None found in this round. Known and accepted: P2-B1b (re-reading one's own last customer search after losing and
regaining the same role within 30 min); offline/in-flight revocation limits; push missed-run alert not yet chosen
(needed before production push, not before staging).

## 9. Visual approval items (Paul)
A+ revision 2 screenshots; the 6-point amendment to standards v1.2; icon choices on the board (Courts, coach); Aux's
left-to-right lock for Arabic-language phones.

## 10. Decisions for Paul
1. A+ revision 2 and the amendment (gates WS3 implementation).
2. Profile photo: my recommendation is ship with uploads paused, enable on staging during acceptance after the three
   console steps, production after the pilot's first week.
3. Push missed-run alert: Sentry monitor (if the plan allows) or the daily operations check — at activation.
4. B2: adopt (recommended) and, when you choose, steps A–E.
5. Keep the map in 0.9.0, subject to MAP-9 (Lebanese street detail) on the phones.
6. Decision L1 (inert payment schema on live), needed before production.

## 11. Dependencies on Aux
Re-attestation on prep/090-final-3 (`ae0d9b04`, 14 hashes); PQ-26 against the body→channel mapping; the A+ convergence
values (hairline, 64/24/12, no red bar, initials default); app A+ implementation after approval; numbered:true after
promotion; staging builds and device sittings.

## 12. Operational authorization sequence
`docs/release/090-final/PROMOTION-REGISTER-090.md`: A1 visual approval → A2–A4 implementation, qualification,
re-attestation → **A5 scope freeze** → A6 promotion PR merge → A7 numbered app → B1 secrets screenshot → B2 backup
configuration → B3 verified staging backup → B4–B5 checks → B6–B19 one migration per run with its own phrase → B20
verify → B21 staging website deployment → B22 fixture → B23 EAS builds → B24 device acceptance → C production groups 1–7
→ pilot authorization. Next individually authorizable step: **B1**, the repository-secret metadata screenshot.

## 13. Schedule (targets, not commitments)
| Milestone | Earliest | Condition |
|---|---|---|
| Visual approval | Tue 15 Dec | your review of revision 2 |
| A+ implemented on both platforms | Mon 21 Dec | about 4 working days each, in parallel |
| Final qualification, re-attestation, independent review | Wed 23 Dec | no defect |
| **Scope freeze** | **Wed 23 Dec (provisional)** | all of the above |
| Staging promoted, deployed, fixture, builds | ~Mon 28 Dec | backup configured first |
| Physical acceptance | ~Wed 30 Dec | six sittings |
| Production ready | ~early January | live backup, L1, groups 1–7, store review |
| Pilot | **early-to-mid January** | your authorization |

## 14. Readiness: **NOT READY** (for the freeze)
Ready: the backend and website code on prep/090-final-3 is fully qualified by automated tests (§4–§7), with no
database change pending and the promotion and production paths rehearsed.
Not ready because:
1. A+ is approved in neither screenshots nor amendment, and is therefore not implemented (website or app).
2. Aux has not re-attested this exact tree.
3. No independent review of the final integrated revision yet.
4. Physical device acceptance has not happened (automated qualification ≠ physical acceptance).
5. Operational steps (backup, promotion, deployment, builds) are prepared, not authorized.

Preparation completed: register, B2, push schedule, photo path, visual spec and plan. Implementation completed: push
channels, retired-club paths, keyless screening. Automated qualification: complete on 2e6900b9. Physical acceptance: not
started.
