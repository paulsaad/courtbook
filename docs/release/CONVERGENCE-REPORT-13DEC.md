# MatchSlot 0.9.0: consolidated convergence report (13 Dec, Main)

**Nothing was merged, promoted, applied, deployed, built, activated or configured.** Every result below says where it
was obtained:
- **local**: on the workstation;
- **CI**: GitHub Actions on the named commit;
- **staging / production**: neither was touched.

## A. Release-critical results

### Security findings: resolved in code, locally qualified

| Finding | Correction | Evidence |
|---|---|---|
| F-A1 md5 customer key recomputable from name + guessed number | positional key `masked:<n>`; ties ordered by md5(key) | revocation_api A2/A2b/A2c/B2; control `md5key` caught |
| F-A1 admin prefix phone search rebuilds a hidden number | **no phone search** for non-member admins (refused; digits in mixed searches ignored). An exact-number search would still leave ~1,000 guesses for a Lebanese number with the last 3 digits shown | A4 (×5 forms) with member controls; B0/B1 (the review's attack); control `prefix` caught |
| **F-A1 bypass not in the review: the desk calendar returned walk-in phones in full** to non-member admins | masked in `desk_bookings` and `desk_booking`, recorded as before | A9, A10/A10b; control `deskraw` caught |
| Recent guests would copy a masked phone into a new booking | no phone for such admins | A8/A8b; control `recentphone` caught |
| `or is_admin()` bypassing the central gate (retired fixtures) | removed from 6 read gates (0140 rewrite + 0151); 3 kept on purpose and documented | X0/X1/X2; control `bypass` caught |
| In-flight revocation | documented exactly, no stronger claim; further correction **not recommended** (optional decision 13) | `SECURITY-REVIEW-458-CORRECTIONS.md` §3 |
| Error messages, exports | checked: no phone in errors or CSV exports | §1 R6 of the same document |
| Admin, also a member; cross-club; removed, demoted, suspended, closing | member view for a member-admin; masked at other clubs; refused across clubs; matrix covers revoked states | M1–M3, Z1; access_matrix 826/0 |

### Final revisions

| Role | Revision |
|---|---|
| **Final backend** (for Aux) | `club/090-c6` **`983b821bea222686ebde6c9174179dabf6b2bbb3`** (PR #458; supersedes `a9ce934d`, `ee395cb8`) |
| **Final preparation tree** | `prep/090-final` (PR #459): code at **`a39b369b`**; later commits are documents only |
| Manifest | 0136 `02815d7638d60532`, 0146 `a6620ccc544dfb96`, the other 12 unchanged. **`local_build` `393d0c55294e71d6892f262c9f33d789`** (method reproduces `bf891d4d` on `6c1b7da5`) |
| Preserved | #441 `6c1b7da5`, #457 `1446c1a5`, frozen candidate 9, installed builds, G-17a `c6028c07` |
| New, separate | #460 website coach-contact fix (`f94011c4`); #453 backup readiness (`7e7c4582`) |

**Migration sequence (N1, accepted in principle):**
- 0136–0149 as in the manifest;
- the legacy restrict stays parked;
- G-17a stays outside 0.9.0;
- per-file plan: `docs/club/090/MIGRATION-EXECUTION-PLAN-090.md`.

**New: every 0.9.0 apply is pinned to the reviewed commit** (`expected_sha`). File, checks and manifest must be byte for
byte that commit's. Rehearsal G6/G7/G8, and X8 (the documented limit) is now closed.

### Qualification (`983b821b`, local)

| Suite | Result |
|---|---|
| club090 matrix (every suite) | **53/53 passed** |
| core suite, drafts in reviewed order + 0144 | **407 / 0** |
| privileges | helper grants 4/0, strict 5/0, inventory PASS (0144 unchanged) |
| access matrix (incl. removed, demoted, closing, suspended) | 826 / 0 |
| revocation_api (through the API, tokens signed once) | **79 / 79** |
| financial: conservation, money races, reconcile, stress, sustained simulation (130 s profile in the matrix) | all PASS |
| booking and cancellation: contention, test, desk, cancel_cause, shorten, reschedule | all PASS |
| planted-defect controls | **65 / 65 caught** (59 + 6 new) |
| promotion rehearsal (#459 `a39b369b`, staging's own apply step) | **59 / 59**, Z1 `393d0c55` = manifest |
| production path from 0093 (48 steps, each interrupted then applied) | **97 / 97** |
| native contract (Aux) | **to re-attest on `983b821b`** |

**A note on one run.** The first production-path run today failed at 0144: 22 functions were client-executable. Cause:
I started it without `PSQL="sudo -u postgres psql"`, so its objects were created by another database role, and 0036's
default privileges (for role `postgres`) did not apply. The strict 0144 correctly refused that drift. Re-run correctly:
97/97. Not a product defect.

### CI (exact)

| Workflow / job | Commit | Result | Tests | Skipped | Expected failure | Unexpected |
|---|---|---|---|---|---|---|
| web (×2) | #458 `983b821b` | success | — | 0 reported | — | — |
| database-regression | #458 `983b821b` | success | — | — | — | — |
| browser-journeys | #458 `983b821b` | success | — | — | — | — |
| website stage-compat | #458 `983b821b` | **failure (expected)** | 459 calls | — | 60 calls to 45 objects, **all created by the 0.9.0 drafts**, absent at the recorded 0135 stage; 0 regressions; 0 refused | none |
| web, layout, checks, credentials, mobile stage-compat | #459 `a39b369b` | success | — | — | — | — |
| browser-journeys | #459 `a39b369b` | success | — | — | — | — |
| website stage-compat | #459 `a39b369b` | **failure (expected)** | — | — | MISSING 60, REGRESSION 0, refused 0, other 0 | none |
| database-regression | #459 `73a7c526` (same code as `a39b369b`; the run on `a39b369b` was cancelled by the next push) | success (12:10–12:31 UTC) | — | — | — | — |
| web, layout, checks, credentials, mobile stage-compat, browser-journeys | #459 `73a7c526` | success | — | — | — | — |
| website stage-compat | #459 `73a7c526` | failure (expected, as above) | — | — | MISSING 60, REGRESSION 0 | none |

Job logs: run 49101837068 (job 151041504100) for #458; run 49105904941 for #459.

**Integration:** int `e7209cba` (incl. #433 `568006c0`, #410 `27951a13`) is an ancestor of the preparation tree, so
every authorized int correction is in it. The 116 lines removed relative to int are in files the 0.9.0 portal changes
(DayCalendar, staff, ClubSettings, staging-db.yml), reviewed in #441/#455.

**Aux:** sent the final revision, the client-visible changes and the re-attestation request (comment 7671913308 on #456).

## B. Operational readiness

| Item | State | Document |
|---|---|---|
| Backups | `LIVE_DB_URL` absent **by design** (deleted 22 Nov, R4/R8: add for a session only). Corrections: staging-backup's third branch; reviewer vs unattended schedule (recommend A); one missing field: repository-level secret names; `live-db` environment to create before production; storage model: keep public-repo artifacts with `keep_days 1` for live + two local copies, then delete | #453 `docs/ops/BACKUP-READINESS-FINAL-13DEC.md` |
| Fixture reconciliation | T proven; S plausible, mechanism confirmed running (worker 13 Dec 10:37:36 Stockholm, retention 0, overdue 0). **Gate can close with the limitation documented**; future audits: age buckets + immediate before/after census | `WS1-CENSUS-DISCREPANCY.md` (closure section) |
| Production path | live **0093**; `live-db.yml` reviewed to 0112, not on `main`; 48 steps pending; L1 decides whether 0.9.0 can reach live; the 28 Nov production website must be upgraded before 0126 | `PRODUCTION-PATH-FINAL-13DEC.md` |
| Legal | drafts; L-1 (photo text describes a retired flow), L-2 (walk-in data notice missing), L-6 (desk payment records) to fix; operator and jurisdiction for Paul and counsel | `LEGAL-STORE-READINESS-090.md` |
| Commercial pilot | owner checklist, offline-bookings import without double booking, dependencies | `ONBOARDING-FIRST-CLUB-090.md` |

## C. Product completion

`MASTER-FEATURE-REGISTER.md` is the first complete register: 59 rows across player, coach, staff, admin and operations,
by layer.
- **Implemented but not operational:** the whole 0.9.0 club workspace (DV). Profile pictures (CP). Push and badges (DD).
  Online payments (DD). Club map (DV, app). Message filter (DV, inactive branch).
- **Configuration needed:** profile photos (Google Cloud federation, quotas, cut-off); real club content (logos,
  photos); backups.
- **Physical acceptance needed:** booking safety, money, permissions, suspension, coach journey, D1/D3/D4, map,
  accessibility (`ACCEPTANCE-MATRIX-090.md`).
- **Deliberately deferred:** G-17a, 13+ accounts, online payments and payouts, push (recommended after the pilot).
  Coach booking and credits are superseded.
- **Coach audit:**
  - implemented end to end on the website, read-only in the app;
  - **3 gaps**: C-1, a suspended coach stays listed; C-3, a coach can undo an admin block; C-2, the hidden-club table
    read;
  - website bug W-1 (contact button covered; fixed on #460).
- **Profile photo:** minimal path is 5 approved steps, independent of the 0.9.0 backend; recommended on **staging during
  0.9.0 acceptance**, production after the pilot's first week.
- **Inactive branches** with possibly finished work: five named in the register, with the method to check each.
  Nothing revived.

## D. Visual excellence

- **MATCHi screenshots not received in this session:** the comparison uses the 11 Nov MATCHi screens, MatchSlot's
  code and real local renders.
- **Independent view:**
  - genuine design gaps are narrow: two icon sets, unrecognisable court-plan sports icons, warm hairlines and beige chips,
    equal-weight cards, bold everywhere, a heavy Home brand block;
  - the larger visible gap in signed-out screenshots is **missing content** (photos, logos, faces, a personal Home), not
    design;
  - MatchSlot is stronger on price and booking information, accessibility and brand distinctiveness.
- **ChatGPT:** agree on refinement and on MatchSlot's information strength. Disagree that the gap is mostly design, and
  disagree with another redesign.
- **Proposed design system:** a delta to standards v1.2 (`VISUAL-ASSESSMENT-090.md` §2).
- **Icons:** recommend Phosphor (outline + fill) for UI plus our own equipment sports icons; drawn on the canvas.
- **Mockups:** canvas https://claude.ai/artifact/9TAS5r6N8x5iJv5GSjhe1w. Six phone screens, each as current screenshot,
  Direction A (refined) and Direction B (premium minimal), plus the icon comparison. **Not covered:** desktop mockups
  and the other six requested screens (my bookings, coach directory, player profile, notifications, messages,
  signed-out Home). Their current screenshots exist locally.
- **For 0.9.0 (category A, ~4–5 days web + app, low risk, app part OTA-compatible):** neutral hairlines and chips,
  lighter labels, one radius per role, no nested cards, smaller Home brand block, equipment sports icons.
- **Deferred (B/C):** shared icon set with filled states, Home layout, availability card redesign, dark mode.

## E. Decisions required (prioritized)

| # | Decision | Recommendation | Main alternative | Risk | Effect on release | Authorization |
|---|---|---|---|---|---|---|
| 1 | Accept backend `983b821b` | yes | further review | low (79 API checks, 65 controls) | unblocks Aux re-attestation and the freeze | "accept #458 at 983b821b" |
| 2 | Pin applies to the reviewed commit (#459 `staging-db.yml`) | yes | keep manifest-only check | low | promotion needs `expected_sha` | part of the promotion PR |
| 3 | Close the fixture census gate with the documented limitation | yes | keep open (nothing more can prove S) | none for users | closes a 0.8.0 item | register wording in the census doc |
| 4 | Backup configuration A (no reviewer on staging-backup, branch rules + ruleset) and steps 0–8 | A | B (reviewer, no unattended schedule) | low (staging data synthetic) | enables daily staging backups after activation | each step separately |
| 5 | L1: inert payment schema on production | yes | no (blocks 0.9.0 on live) | low (inert) | required for 0.9.0 on production | "L1 = yes" |
| 6 | Coach gaps C-1/C-3 before the freeze | fix in 0.9.0 (½ day) | pilot with a manual removal procedure; fix in 0.9.1 | medium (moderation) | one more backend change before freeze | "add coach listing fix" |
| 7 | Merge #460 (coach contact button) into int | yes | wait | none | website only | "merge #460" |
| 8 | Visual direction for 0.9.0 category A | A-level refinements now; choose A or B for 0.9.1 layout | defer all | low | ~4–5 days, parallel | "approve category A" |
| 9 | Icon direction | I-3 (Phosphor + own sports) | I-1 (redraw own) | low | with 8 | — |
| 10 | Profile photos on staging during acceptance | yes (merge #360, K2+K4, quotas, cap 200) | 0.9.1 | low (free trial ceiling) | none on backend | each external step |
| 11 | Map in the 0.9.0 app | Aux's MAP-1–16 result decides | no-map branch | medium (provider, privacy text) | app only | Aux |
| 12 | Admin reads players' account phones (`profiles`) | keep for now (account administration) | record and mask like F-A1 (0.9.1) | low | none | — |
| 13 | Strict suspension serialization (lock memberships on suspend) | no | yes (milliseconds window closed) | negligible | backend change | — |
| 14 | Legal fixes L-1, L-2, L-6 in the drafts; counsel review | yes | wait for counsel | — | pilot gate | Paul, counsel |
| 15 | Push for the pilot | off | on | — | none | — |

## F. Shortest safe sequence

1. **Final backend:** Paul accepts `983b821b` (decision 1; decision 6 first if the coach fix goes in).
2. **Final integrated application:** Aux re-attests on `983b821b` and proposes one app candidate.
3. **Visual:** Paul approves category A (decision 8). Web and app tokens and icons on branches; screenshot pairs; Paul
   approves.
4. **Scope freeze:** one backend + one app candidate (+ category A if approved), recorded with commit hashes.
5. **Backup readiness:** steps 0–8 (#453), then an authorized staging backup (kept).
6. **Staging promotion:** merge the promotion PR. 0136 … 0149, one run each, with `expected_sha` = the freeze record's
   commit.
7. **Staging website:** deploy the frozen website commit to staging-web (separate authorization).
8. **Android and iPhone:** builds of the frozen app candidate (separate authorization).
9. **Physical acceptance:** sessions 1–4 (`ACCEPTANCE-MATRIX-090.md`).
10. **Controlled pilot:**
    - production gates (`PRODUCTION-PATH-FINAL-13DEC.md` §5): L1, `live-db.yml` on `main`, fresh live backup, 48
      steps, legal final;
    - onboarding the first club.

**Public store availability comes after the pilot**, not by 18 Dec.
