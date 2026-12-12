# MatchSlot 0.8.0 candidate 7: final release-gate readiness report (Aux, 8 Dec, evening)

> **13 Dec: the 0.8.0 fixture accounts and clubs no longer exist.** They were removed by Staging database runs
> #355, #356, #358 and #359: 5 accounts, 2 clubs, 16 bookings and 8 games. Do not sign in to any of them. Any step
> below that needs a fixture account is historical. The current 0.8.0 status is in `DEVICE-ACCEPTANCE-REGISTER-080-12-DEC.md` (§ 13 Dec status).


Not authorized and not done: candidate cut, build, OTA, deployment, migration, activation. Push, profile photos and real
online payments stay OFF. Freshness #367 (`5fb0ab9c`) and #373 stay separate; the notification icon alternatives A/B/C
are kept for later approval (`docs/native/img/notification-icon-options/`).

## 1. The exact release pair (gate 1, gate 2)

| | |
|---|---|
| Backend | Main's #374 `int/080-r` head **`2aaac88ada2a1edec86fae7616ea12f15716f9cd`** (after `5ec5fdbc` and `e2cd2380`, which are not used). Files used unchanged (`supabase/`, `src/`, `docs/`: empty diff) |
| Migration fingerprints (sha256, first 16, verified in the integrated tree) | 0132 `542da5b63ee645df` · 0133 `9936889a3da9f4b1` · 0134 `053a6a591cf2b36d` · 0135 `6dde2a6eceffd4bf` (unchanged since `5ec5fdbc`; no migration changed in `e2cd2380` or `2aaac88a`) |
| Native code | `app/080-p0i` **`d1f2797dc98e24133e5fb2c845ac539ce95d5728`**; its `mobile/` tree is **`64f1c9574e022e72e07d33ea20ecf5bdc287d5b9`** |
| Native commit carrying the evidence | `app/080-p0i` **`90be1b6d9f3d31d6191b7fbf023e6682e5fc957e`** (pushed; this report is in the next commit, docs only). Its `mobile/` tree is the same `64f1c957…` (`git rev-parse <commit>:mobile`), so the evidence and the code are retrievable at one commit |
| Integrated tree | local commit `0f97b876`, tree **`1fb5e039f28c39edffa8d1e1a7195b58367a5414`** = `2aaac88a` + `mobile/` and `.github/tests/mobile-stage-compat/manual.json` from `d1f2797d` |
| Website/app payment page rule | `src/lib/paymentPage.ts` = `mobile/lib/paymentPage.ts` byte for byte (`cmp`) |
| Draft PRs | native #376 (`app/080-p0i`), backend #374 (Main) |

Main was told the pair (comment on #374): his authorization register named `f5a731f2`, which predates gate 5.

## 2. Test register on that tree (`evidence/integrate-080t-c7-8-dec.txt`)

| Suite | Result |
|---|---|
| Backend interfaces, typecheck | PASS |
| Unit and component (act-scope guard on every test) | **2642/2642** |
| App journeys | **147 PASS**, 0 fail, 1 skip (not applicable); 0 "overlapping act" warnings in every log |
| Payments, commercial, recovery, stress, authority, redirect | **74 PASS**, 0 fail, 2 skips (not applicable) |
| Stress 42 / 1001, simulations 42 / 1001 | PASS (8,735 and 8,742 invariant checks, 0 violations) |
| Device states | 19/19; app-check 5/5 |
| Native-db harness (P-801 P1–P8, push-off PO-a–f) | **57 PASS, 0 FAIL** (`harness-080t-c7-8-dec.json`) |
| Performance, 500 clubs | PASS, 0 duplicates |
| Deliberate-fault controls | all CAUGHT: price 8, payment-state 4, same-payment 2, ownership 2, overlap 15, stress-price 8; plus act-guard and credential-scanner controls |
| App ↔ database, 0135 vs 0130 | MISSING 0, REGRESSION 0 (`stage-compat-080t-c7-8-dec.txt`) |
| Release-bundle exclusions, push OFF in every profile | PASS (`release-excludes-080t-c7-8-dec.txt`) |
| Release doctor, staging profile | no FAIL. BLOCKED only for: the Firebase file variable (only an EAS build can read it), server push sending (push is OFF), and the blocker register (cut, staging database, store forms, review, devices, P8f, icon) (`release-doctor-080t-c7-8-dec.txt`) |
| Clock and time-zone matrix | 52 of 52 on `a615ff89` today; the `mobile/` changes since then contain no time formatting code |
| Release manifest | BLOCKED in the run by design (no manifest is committed before the cut); trial: see §3 |

The three skips are tests of an OLDER server: PA-0 (no 0130), CJ-0 and PM-1 (no 0132). On this backend those
interfaces exist, so the tests cannot run; they passed on the older stages they are written for.

## 3. Release requirements and trial manifest (gate 3)
`mobile/release/requirements.json` rewritten:
- `backend.contract` = `2aaac88a` (#374). The old PR 292 `0da9bf08` was pinned by no stage, so the manifest check at
  the cut could never have passed;
- `required_note` names #374's 0130–0135;
- blockers replaced with today's real ones: candidate cut (Paul), backend on staging (Main), Device ID privacy entries
  (Paul in the store forms), independent review, device acceptance, P8f (push only), notification icon (push only);
- the `external` push/signing items are marked "push activation only";
- node tests 13/13 (one pre-existing expectation was stale).

**Trial manifest:** generated on the integrated tree (into /tmp, not committed). It records commit `0f97b876`, tree `1fb5e039`, clean, version 0.8.0, runtime 0.8.0, native fingerprint `f9a193d73656`, backend contract `2aaac88a`. `release-manifest.mjs verify … --profile staging --backend-contract 2aaac88a` (the same command the integration runs at the cut) → **`PASS this is the reviewed candidate 0f97b876`**.

## 4. Privacy (gate 4)
Device ID **collected, not linked**, purposes App Functionality + Analytics, for the push-disabled build.
- **Identifier handling verified in the app:**
  - the expo-updates client ID is never read by the app or sent to MatchSlot;
  - no expo-observe or expo-insights;
  - Sentry runs with `sendDefaultPii: false`, no user set, sessions off, native installation ID only;
  - no push token or installation is created (app);
  - registration is refused `push_disabled` while delivery is off (server, #374 A1).
- **Aligned:** `mobile/app.json` (`Linked: false`) and Main's `docs/m5/store-package.md` §2 at `2aaac88a` ("No for
  the push-OFF binary"). `privacyManifest.test.ts` checks that the two agree.
- **Paul enters the same answers** in App Store Connect and Play Data safety
  (`docs/native/PRIVACY-DECLARATIONS-080-CORE-8-DEC.md`).
- Before a push-ON build ships, all three places change to "linked".

## 5. Account deletion (gate 5)

| Case | Result | Test |
|---|---|---|
| Closed, answer received | records removed, marker cleared | deleteAccountMarker |
| **App killed after the server committed, before the phone heard** | a phone-level marker `{userId, at}` is written **before** the close is sent. At the next start: if the account is still signed in, the server is asked with that account's token (closed → records removed; open → kept; unreachable → wait). If the session was revoked by the close, or another account is in, the records are removed after 24 h and never by asking with another account's token | forgetOnPhone (7 cases) |
| Answer lost, status unreadable | marker kept, records kept | deleteAccountMarker |
| Refused / fresh sign-in needed | marker cleared, records kept | deleteAccountMarker |
| **A→B switch while A's check is in flight** | the question goes with **A's own token**. A delayed "closed" for A signs **nobody** out (B stays) and removes only A's records | session (race test; fails without the fix) |
| Same email registered again | new account ID; never matches A's marker or keys | forgetOnPhone |
| Several accounts on one phone | records keyed per account ID | forgetOnPhone |

Why 24 h for an account that is not signed in: what is removed are short-lived recovery aids (a reservation being
confirmed, a payment being checked, unverified marks, the welcome flag). The server stays authoritative for all of
them, so an account that turns out to be open loses nothing it cannot read again.

## 6. Push (gate 6)
OFF in every build profile and on the server. The concurrent-confirmation finding **P8f stays open** until Main
corrects `confirm_push_token` (his register: PA-1, mandatory before push activation). It fails closed: nobody receives.

## 7. Physical-device prerequisites (gate 8)
- **EAS configuration:** `docs/native/EAS-STAGING-CONFIG-CHECKLIST-080-8-DEC.md`. Variables A1–A10 in the
  `development` environment: staging Supabase URL and anon key, staging Firebase file variable; push, fee payments,
  payment hosts, e2e and Expo-split variables absent. Build checks B1–B6. Database C. First-launch checks D.
- **Device package:** `docs/native/DEVICE-SESSIONS-CORE-080.md`:
  - about 80 minutes, Galaxy A17 + iPhone 11, priority order booking → recovery → isolation → cancellation → push
    off → games → chat → usability;
  - exact expected screen and database result per row;
  - "yes" rows are release-blocking, "no (S2)" rows are usability.
- **One-line request for Main:** "Load `booking cancellation account-switching game-creation join-requests chat` on
  staging (0123–0135, push_delivery off) for Alpha/Bravo/Charlie/Staff, 06:00–20:00 Beirut, right before Paul's
  sitting; reply 'verified'."
- **Order tonight:** cut (Paul's sentence) → staging migration (Main, his authorization) → EAS staging build (separate
  authorization) → fixtures → sitting.

## 8. Exact authorization sentence

> **"I authorize cutting MatchSlot 0.8.0 candidate 7 from native `app/080-p0i` at `90be1b6d9f3d31d6191b7fbf023e6682e5fc957e` (mobile tree
> `64f1c957`) with backend #374 at `2aaac88a`, push OFF, in-app payment OFF, photos paused. Generate and commit the
> release manifest. No build, OTA, deployment or migration."**

What then happens, and nothing more:
1. Push the integrated tree as `cand/080-app-7`.
2. Generate `release/manifest-080-c7.json` for the staging profile and commit it.
3. Rerun the integration with the manifest; the manifest row must PASS, as the trial did.
4. Report the candidate commit and tree.

The EAS staging build is a separate authorization.

## 9. Independent review requested
1. `lib/forgetOnPhone.ts` `settleClosing` + `components/DeleteAccount.tsx` (marker lifecycle).
2. `lib/session.tsx` + `lib/accountClosing.ts` (token-bound check, `stillCurrent`).
3. `mobile/release/requirements.json`.
4. `e2e/actGuard.ts` and the awaited events.
5. Main: P8f.
