# MatchSlot 0.9.0: final scope-freeze proposal (Aux, 11 Dec night)

This supersedes `REVIEW-REPORT-090-ROUND2.md` and `READINESS-REGISTER-090-FINAL.md` wherever they differ.

**Status: proposed for scope freeze. Not frozen, not merged.**
Nothing was merged, migrated, built (EAS), published (OTA), loaded, signed, configured, submitted, deployed or activated.
No discretionary functionality was added in this round.

## 1. Exact identity

| Item | Value |
|---|---|
| **Candidate code** | `cand/090-app-p1` (draft #432) **`6ae61773f75e77d34f5b8e1f1d40f2c2f9b1a7a8`**, tree `8e6a308bcf3a93261c1b566ef70701804c255def`. Later commits are documents only: check with `git diff --stat 6ae61773 HEAD -- mobile supabase src .github` |
| Application tree | `mobile/` `b1375fe1593d9a36895808b3b50b6a82b26980bc` |
| Database tree | `supabase/` `a34511f8…`<br>`supabase/migrations` `c986c569…` (identical to int `568006c0`; numbered base **0135**)<br>`supabase/drafts` `5ee56cae…` (**identical to Main's #435 `27f50c49`**) |
| Website tree | `src/` `3b4b4b6e…` |
| Workflows | `.github/` `4b5ecbad…` |
| **Native fingerprint** | live `a291a51422299501ed576dfd3fea5f1e9331d79f`, staging `b27eeb8e84bb777059c5d9f9ad51f9ca57dc676d`. They changed in this round because the build guard is part of the native configuration. Both differ from every installed build |
| Version / runtime | 0.9.0, policy appVersion; 0.7.0 and 0.8.0 superseded |
| **Migration contract** | Numbered base 0135, plus stage **s8**: 14 drafts in Main's stage-plan order, 0144 last. Contract: Main's #435 `27f50c49` (on #423 `4856164a`). Numbering and final order are Main's. `requirements.json` has `backend.stage.numbered: false`, so **every distributed build and every OTA update is refused** until the drafts are numbered (§2.2) |
| Components (ancestors) | #435 `27f50c49`; #423 `4856164a`; int `568006c0` (#433); #407 `52c572ce`; #408 `e0be5ca5`; candidate 9 `56e79127`; `b4a7498d`; `9a9dc854` |

## 2. What this round changed

| Item | Change | Evidence |
|---|---|---|
| 1. Main's backend | #435 `27f50c49` integrated: decisions D-A1, D-R1, D-P1, D-M1 and OD-2; OD-3 member-only money reads; payouts off; onboarding boundaries; B7 note purge at account closure; 0144 regenerated | Merge `874a791e`, clean |
| 2. Numbered backend, enforced where code ships | `config/backendStage.js`: `numbered` must be exactly true and every file a numbered migration above the base. It is called by `buildGuard.checkResolvedConfig`, which runs inside every distributed EAS build through `app.config.ts`, and by `scripts/ota-guard.mjs` before every publish and check. `mobile-build.yml` also runs it before Build, including in checks_only | buildGuard tests: 8 refusal cases, plus refusal through `app.config` itself. otaGuard: the real tree refuses. `numbered-stage.py`: 5 workflow and guard mutations caught |
| 3. Privacy: demotion and late answers | Desk reads are keyed by club **and rank**. A cache guard removes any answer or mutation result landing under a (club, rank) pair that is no longer granted. Rank-gated screens (reports, team, close a court) send a demoted user back | `deskIsolation` I12, I13, I14: all fail without the change |
| 4. D-M1 | Managers read the last 93 club days (today − 92 … today); owners are unchanged | `deskMoneyWindow` 6 tests; club journeys R5, R5b, R5c, R14, R14b at s8 |
| 5. Privacy D1–D4 | Native side done. Void reasons and drawer notes say they are permanent and ask for no names. Server and website parts requested from Main | `PRIVACY-090.md` §3; #435 comment 7633244885 |
| 6. Fixtures | Retirement contract: isolated, permanently retired synthetic records; ledger and audit protections untouched; excluded from every ordinary path; non-dialable phones | `DEVICE-ACCEPTANCE-090.md` R1, R2 |
| 7. M10, timers | M10 fixed by Main and confirmed at s8. `deskIsolation` now exits on its own (I4 left a garbage-collection timer on a query removed mid-request) | Run alone: exits in 3 s |
| 8. #407/#408 | W1–W6 (review package §8). **W1 (high)** was fixed at source on the branches Aux owns; see §4 | `club/090-native` `f3c0497a`, `int/090-pilot` `50251768` at 0.9.0 |
| CI catch | `mobile/shared/types.ts` re-synced with #435 (`payouts_disabled`) | `check-shared` passes |

## 3. Qualification on this candidate

### 3a. Local, reproducible

All on code `6ae61773`. The backend, website and workflow trees are unchanged since the s8 batch, which started at `a8ec9cde`.

| Check | Result |
|---|---|
| Mobile unit tests (`REQUIRE_HISTORY=1 REQUIRE_PHOTO_FIXTURES=1 npx jest --ci`) | **3528 passed, 0 failed, 0 skipped** (238 suites) |
| Type-check, shared copies | clean, match |
| Native configuration (prebuild) | PASS |
| Release bundles | 103/103 PASS |
| Release scripts (7 node test files) | all pass |
| Workflow protections | checks-only, ota-workflow, **numbered-stage**, ota-order + ios-profile + stage-record 44, credentials 35, stage-policy 7, eas-app-env 60, rollback-group 12, approved-build-gate 36: all pass |
| Release doctor (staging) | **BLOCKED**, no FAIL. Blocked on: database stage not numbered, backend contract report, push (off), Firebase (reported) |
| Stage-compat **at s8** | mobile 0/0/0/0; website 0/0/0/0 |
| club090 suites at s8 (`DRAFT_0144=1`) | **33 of 34 PASS**: access matrix, adversarial (M10 fixed), audit, notes, cancel cause, conservation 40/40, contention, customers, desk, history, definitions, finance ×2, first owner, gate audit, hours races, late arrival, money examples, money races, onboarding, overview, payment idempotency, perf, permission races, reschedule, **setup boundaries + controls, setup races**, shorten, staff close, stress, team, reads. **portal 112/117**: see §5 E9 |
| App functions at s8 | 135/135, control caught |
| Native contract check | **FAIL**: Main's committed document is stale against his own #435 database (§5 E10). Reproduced identically on `27f50c49` |
| Club journeys (native ↔ backend) at s8 | **210/210** |
| Player journeys at s8 (`090s8`, pinned to #435) | 147 passed, 0 failed, 6 not run in this suite (5 recovery, which pass in their own run; 1 PA-0, which needs a server without 0130). Recovery: door allowed 5/5, refused 5/5 |
| Core database (`run.sh`) | 404/404 |
| Post-S1 rehearsal (#433) | PASS |

### 3b. CI (GitHub Actions) on `6ae61773`, read from the run logs
| Job | Result |
|---|---|
| Mobile checks (×2) | success: **3528 passed, 0 skipped** |
| Workflow checks | success, including **numbered-stage: PASS, 5 controls caught** and checks-only |
| database-regression | success: **72 of 72** suites |
| browser-journeys | success: **14 of 14** |
| credentials, layout ×2, web ×2, Vercel comments | success |
| stage-compat ×3 | the newest-numbered-migration gates fail **by design** (0.9.0 needs un-numbered drafts, E1); the added s7 gate step passes |

### 3c. External dependencies (not verifiable here)
- Expo's runtime matching.
- Apple portal state.
- GitHub environment protection and **its branch allowlists (W1)**.
- The EAS update list format.
- The real Supabase Auth service.

### 3d. Physical device and emulator
**None for 0.9.0 club mode.** No emulator is possible here (no KVM, no SDK). Phase A **and** Phase B are both mandatory
before the commercial pilot.

## 4. Release engineering: remaining executable-path dependencies
- **W1:** any branch that still carries 0.9.0 club code at version 0.8.0 has an older update workflow without the OTA
  guard. The branches Aux owns are fixed. Evidence branches `int/090-native-c8`, `int/090-native-q` and
  `int/090-native-f` are left unchanged.
  - **Paul, read only:** confirm that the `eas` and `eas-live` environments allow only the frozen candidate and build
    branches.
- **W2, W3:** rollback semantics, documented (review package §7).
- **W6:** the database-stage job is the backstop against a tree that falsely claims "numbered".

## 5. Register

**Engineering defects.**

| # | Item | Owner | Status |
|---|---|---|---|
| E1 | Stage-compat red at the newest numbered migration until the drafts are numbered | Main | by design |
| E6 | M10 | Main | **fixed (#435)**, confirmed |
| E7 | `deskIsolation` timer | Aux | **fixed** |
| E9 | `portal.sh` 5 failures (O6, V2, A11Y `scrollable-region-focusable` ×3), identical on Main's own tree at 20:50 UTC. Likely clock-dependent; the A11Y one may be a real keyboard-focus defect | Main | **open**, reported (#435, 7634638329) |
| E10 | `08-NATIVE-CONTRACT.md` stale: `self_approval` missing; `club_member_rank_at_least` not recognised by the generator ("signed in" instead of receptionist+) | Main | **open**, reported. Access itself is proven by `access_matrix` |

**Backend items (Main).**
- Numbering and order of the drafts.
- D2 for non-app customers (removal request).
- D3: `reason` redaction design.
- R1 and R2 fixture implementation.

**Product decisions (Paul).**
- D1: the privacy text and store forms.
- D4: before commercial launch.
- The five decisions of 11 Dec are approved and implemented; they are not reopened.

**Operations needing Paul's authorization** (none done): freeze; #419 and the numbered migrations to s8 on staging;
fixture generations; EAS builds; checks-only; Phase A and B; first owners for real clubs; store, production, push and
payments later.
