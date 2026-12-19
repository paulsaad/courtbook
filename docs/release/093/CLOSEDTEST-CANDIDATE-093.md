# Closed-test candidate — freeze record (Aux, 19 Dec)

**Candidate:** `aux/093-closedtest-final`, its head commit (this file's commit; see #517 for the exact SHA and tree).
**Base:** `456b1a97` (Main: ACCEPT, condition = support email) ← `release/closedtest` `46a2fc58` (unchanged; moves only on Paul's GO).

## Delta from 456b1a97 (JS, tests, docs; no native change)
| Commit | What |
|---|---|
| 42f4df14 | photo-format tests (7) + device check 1.10 |
| 7f340d5b | support address `matchslot.contact@gmail.com` (Help, suspension texts; shared ERRORS; src/lib/types.ts one line = Main's legal-4) |
| 40623fe9 | crop-preview test; PHOTO-FORMATS-093 evidence; first frame not claimed before 1.10 |
| this | STORE-093 contact row; this record |

## Native identity
- Fingerprints (`APP_VARIANT=staging EAS_BUILD_PROFILE=closedtest`), **unchanged from 456b1a97**:
  Android `d86296ce1aed9e7f98e17aca487828e78808f8b5`, iOS `25230d0ea3ab0ecfd43df8e37d346ddf3c198c11`.
- Version 0.9.0, runtime 0.9.0, channel `closedtest`. Build numbers: `appVersionSource: remote`, `autoIncrement: true`:
  EAS assigns the first versionCode / buildNumber for `app.matchslot.mobile` at the build (no number in the repo).
- **Route: a native store build is required regardless** — there is no closed-test binary yet (an OTA has nothing to
  update). The installed staging builds (Android 4, iOS 5) and s12.1 are untouched; the support-email text reaches
  staging phones only with a later staging OTA (not needed now).

## Safeguards in force
secret-guard (`app=closedtest` only from `release/closedtest`), stage gate B′ (attested int contained; no migration /
staging-db / stage-attest change), legal-page gate (`--mode fail`), credentials check, `eas` environment approval,
fresh stage_attest immediately before real builds, push off on closedtest (`pushOn()` false).

## Status per platform
| | Android (Play closed testing) | iOS (TestFlight) |
|---|---|---|
| App record | S7 confirmed | S8 confirmed |
| Signing | S1 done (JKS) | S1 done (APP_STORE, profile to 2027-11-13) |
| Checks-only | #39 failed only at legal gate | #40 failed only at legal gate |
| Privacy declarations | §5b final (Purchase history yes; payment info no) | §5b final; manifest = §5b (I1 PASS) |
| Legal URLs `/privacy`, `/terms`, `/delete-account` | **OPEN (S3, Main + Paul + counsel; no DNS)** | same |
| Sign-in with Apple/Google in this app | S5 open (not needed for build/upload) | S5 open |
| Reviewer access | S4 done (demo-093) | S4 done |
| Upload | `.aab` → Play closed testing | EAS Submit (reuse ASC key) → TestFlight |

## Device checklist (only what tests cannot establish or what changed)
Needs the closed-test builds installed; D3–D4 also need photo uploads on (AUTH-PH1) on staging.
| # | Phone | Do | Expected |
|---|---|---|---|
| D1 | both | Profile → photo → Add photo → choose an **animated GIF** (`refuse-gif.gif`) | crop screen shows a **still**; note whether it is the **first frame**; Use photo → saved photo = that still |
| D2 | iPhone | choose a recent **camera photo (HEIC)** | crops and saves; upright |
| D3 | both | **Take a photo**: first tap | the camera permission is asked **only now** (not at install or sign-in), with "MatchSlot uses the camera only when you choose to take your profile photo." Allow → photo → crop → saved |
| D4 | one | deny camera (or turn it off in Settings), tap Take a photo | "Camera access is off for MatchSlot…"; Choose a photo still works |
| D5 | both | **Change photo**, then **Remove photo** | new photo shown; then initials; the other phone agrees after refresh |
| D6 | one | Help screen | contact shows `matchslot.contact@gmail.com`; tapping opens mail to it |
Not repeated (passed, unchanged): booking, cancellation, chat, coaching, notifications, sign-in, account isolation.
