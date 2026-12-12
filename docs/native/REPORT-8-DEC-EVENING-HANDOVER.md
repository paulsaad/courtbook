# MatchSlot 0.8.0: evening handover and candidate 7 authorization package (Aux, 8 Dec)

Boundaries kept: nothing merged, cut, built, published, deployed, migrated, configured or activated. Push, profile
photos and real online payments stay OFF. #371 is preserved at `0783385d`, #368 at `c0f51c75`, #367 at `5fb0ab9c`,
and every earlier candidate. No physical device was used.

## 1. The candidate (ready for authorization)

| | |
|---|---|
| Backend (Main's final successor) | **#374 `int/080-r` `5ec5fdbc7274938b349c0158d7526700075991c1`**, tree `f5c146e3…` (successor of #369 `1995f5ef`, preserved); `supabase/`, `src/`, `docs/` used unchanged (diff empty) |
| Migration fingerprints (sha256, first 16; re-verified in the clean tree) | 0132 `542da5b63ee645df` · 0133 `9936889a3da9f4b1` · 0134 `053a6a591cf2b36d` · **0135 `6dde2a6eceffd4bf`** (#374 A1; was `a859537afe5a268c` in #369; never applied anywhere) (staged 0136 `9dcb217f91830e37` from the morning check, not applied, not part of the candidate) |
| Native | **`app/080-p0i` `f5a731f2`** (draft PR #376, base #371). Later commits on the branch are this report and evidence only; `mobile/` unchanged. |
| Integrated tree (clean worktree, local) | commit `39e8a28f`, **tree `3183b0136ae75626c1e36d9e73d871029c181d1d`** = #374 + `mobile/` and `manual.json` from `f5a731f2`. Website and app payment page rule byte-identical (`cmp`). (Earlier today the same suites passed on #369, tree `57ff01b2`.) |
| App | version 0.8.0, runtime 0.8.0, native fingerprint `a4ee9cd2affeb7d32d856da6760dd5efc52fb75a`, Expo project `e55084d2-…` |
| Environment | every profile: `EXPO_PUBLIC_PUSH` unset (release check), `EXPO_PUBLIC_FEE_PAYMENTS` unset, `EXPO_PUBLIC_PAYMENT_PAGE_HOSTS` unset (nothing opened). Staging: `app.matchslot.mobile.staging`, channel `staging`, EAS environment `development`. Production: `app.matchslot.mobile`, channel `production` |
| Manifest | dry run on the clean tree: generated, verified against backend `5ec5fdbc` (`PASS this is the reviewed candidate 39e8a28f`) and fed to the integration (row below); **not committed, not a cut**. Fixed on the way: the release requirements still named PR 292's `0da9bf08`, so the manifest check at the cut could never have passed |

## 2. Test register (clean tree on #374, `evidence/integrate-080r-p0i-8-dec.txt`; every row PASS or CAUGHT)

| Suite | Result |
|---|---|
| Backend interfaces, typecheck | PASS |
| Unit and component | **2628/2628** (with the new act-scope guard on every test) |
| App journeys | **147 PASS**, 0 fail, 1 skip (not applicable); 0 "overlapping act" warnings in any log |
| Payments, commercial, recovery, stress, authority, redirect | **74 PASS**, 0 fail, 2 skips (not applicable) |
| Stress 42 / 1001, simulations 42 / 1001 | PASS (8,705 and 8,719 invariant checks, 0 violations) |
| Device states | 19/19; app-check 5/5 |
| Native-db harness (P-801 + push-off) | **57 PASS, 0 FAIL**, 0 EXPECTED (PO-f now PASS: registration refused while off) |
| Performance, 500 clubs | PASS, 0 duplicates |
| Deliberate-fault controls | all CAUGHT (price 8, payment-state 3, same-payment 2, ownership 2, overlap 15, stress-price 1 — counts vary with the random stress iterations; each control only has to be caught) + act-guard control + credential-scanner controls |
| App ↔ database, 0135 vs 0130 | MISSING 0, REGRESSION 0 (`evidence/stage-compat-080r-8-dec.txt`) |
| Release-bundle exclusions, push OFF in every profile | PASS (`evidence/release-excludes-080r-8-dec.txt`) |
| Clock and time-zone matrix, run on `a615ff89` (later `mobile/` changes: tests, harness, privacy manifest; no time code) (Beirut hours, month and year end, both DST changes × 4 phone zones) | **52 of 52**, 1,244/1,244 each (`evidence/clock-matrix-p0i-8-dec.txt`) |
| Release manifest | **PASS with a dry-run manifest** (generated in /tmp, not committed: the real one is made only at the authorized cut) |

**The three skips, explicitly.** Each is a test of how the app behaves on an OLDER server that lacks an interface;
on this backend the interface exists, so the test cannot run and must not:
- **PA-0** a server without 0130 (quoted price): nothing is booked, no unquoted fallback.
- **CJ-0** a server without 0132 (payment-state check): Reserve at a fee club starts nothing (fail closed).
- **PM-1** a server without 0132 (#355): a timed-out first attempt with the hold still waiting.
None is a missing prerequisite; all three passed on the older stages where they apply.

## 3. Chat test instability: resolved (WS1)
- **Cause:** `@testing-library/react-native` 14 makes events asynchronous. Some journeys fired an event without
  awaiting it, then started another `act()`. React 19 then reported "overlapping act() calls" and left its act queue
  installed, so every later render in the same file committed nothing (even a bare `<Text>` rendered `null`).
  Proven by reading React's internal act queue after a chat send (5 queued updates, never flushed).
- **App impact: none.** `act()` exists only in the test renderer; the app never runs inside it. Navigation, the query
  cache, sessions and subscriptions were ruled out: a trivial component unrelated to the app also rendered blank.
- **Fix, no assertion weakened:** every event in the journeys is awaited (over 40 sites; `tap()` is now async). A guard
  (`e2e/actGuard.ts`) fails the test that leaves a scope open, in journeys, payment journeys and unit tests, with a
  deliberate-fault control. CH-1..CH-4 run in one file again; CH-4 proves a new screen renders after a send.
- **Evidence:** full journeys 147/147 twice; the chat files in 3 random orders 7/7 each; 0 warnings.

## 4. Payment redirect security (WS2)
- **App:** opens a page only on an exact authorised host, written plainly, https, default port, no credentials; empty
  list = nothing opened. A refused page never ends the attempt; the player is told to tap **Check payment** and not to
  pay again. All the listed cases are tested (arbitrary https, lookalikes, subdomain, credentials, port, %-encoded,
  unicode and punycode, malformed, other domain, app/intent/javascript/data schemes, empty list).
- **Website:** the gap I found (any https page accepted when no host is configured, plus non-default port and
  %-encoded host) was proposed to Main (#372) and **adopted in #374 (A2)**: `src/lib/paymentPage.ts` is byte-identical
  to the app's (verified with `cmp` in the integrated tree); Whish has NO host until Whish documents its own; unknown
  providers none; `PAYMENT_PAGE_HOSTS` can only narrow; an unacceptable page is never handed to the app and leaves the
  attempt unknown (`payment_uncertain`, reconciliation continues). The app's redirect journeys now pass with either
  refusal (website or app). #372 is marked superseded. **No Whish host invented; nothing activated.**

## 5. Push (WS3, WS4)
- **P-801 regression, native harness 56/0:** repeated claims with new installations (≤3 challenges/hour), different
  accounts, transfer, stale-credential replay, account switch, reinstall, lost secret (same account recovers; another
  account refused, cannot forget), token rotation, concurrent transfer, expired challenge, duplicate confirmation, old
  queued notice after transfer. Protection verified with delivery ON in the local scratch database.
- **Low finding P8f (to Main):** two claimants confirming at the same instant both get "proven" but the later stays
  disabled: nobody live. Fails closed; not reachable by real phones. Not blocking (push OFF).
- **Push OFF, server (#374 A1):** default off, owner-only; nothing handed to a sender; no challenge; while off,
  **every registration path is refused `push_disabled` and stores nothing** (new device, own token refresh, transfer,
  stale secret, any app version) and a confirmation is refused; unregister still works (PO-a..f all PASS on the native
  harness; Main's `push_off.sh` 30/30). The harness switches delivery on only in its scratch database for the P tests.
- **Push OFF, app:** no permission prompt, token, registration, listener, background task or badge; earlier bindings
  retired with their own secret, retried on resume/reconnect, never assumed removed on failure; startup sends nothing
  push-related.

## 6. Privacy declaration (WS5): `PRIVACY-DECLARATIONS-080-CORE-8-DEC.md`
Rule: declare what this binary can collect without a new build. Push needs a new build (and the server now refuses
registration while off), so the account-linked push installation is not collected. **Device ID: collected, NOT linked**, App Functionality + Analytics (Expo update client
ID on every update check; Sentry's random installation ID on native crashes). Everything else unchanged from
`docs/m5/store-package.md`; photos stay declared (server-switched). Verified against Apple's and Google's current help
pages and Expo's own declaration page (5 Nov 2026). Main's #374 §2a reaches the same answer (decision P-PRIV); the app's privacy manifest
(`app.json`) now matches it: Device ID `Linked: false`, purposes App Functionality + Analytics (`privacyManifest`
test). If Paul chooses "linked" instead, both files change together.

## 7. Other workstreams
- **Account deletion (WS7):** new: an account found closed at cold start or sign-in (closed on another device, or this
  phone's close answer was lost) is signed out and its phone records removed; an open or unreadable account keeps its
  unresolved reservation and payment records. Records are per account ID, so another account (or the same email
  registered again, which is a new ID) can never read them. Known limit: if the app is killed after the server closed
  the account AND the session is already revoked, the records stay on the phone (readable by nobody) until reinstall.
- **Performance (WS8):** no slow request is cut short (no timeout added); the poor-network matrix on the final tree:
  every screen reaches its final state in 3.6–5.5 s, ≤2 repeats per request, 2–7 requests on recovery, shown content
  never blanked (`evidence/poor-network-080r-8-dec.json`). Booking and payment recovery suites unchanged and passing.
- **Release artifacts (WS9):** per Expo's `.easignore` page, EAS uploads from the Git **root** in a monorepo. The scanner
  now covers the whole repository (website, database, docs): no private key, service-account key or privileged JWT;
  `.easignore` checked at the root; reports, outputs and env files ignored everywhere; Firebase client files only via
  EAS file variables (24 configuration tests).
- **Freshness (WS6):** #367 preserved at `5fb0ab9c`. Checked initial load, refresh, failed refresh, cache, resume, wrong
  clock, future stamps, time zones, DST, over an hour: the time is the successful read's (`dataUpdatedAt`), never the
  render. **One defect found:** beyond an hour only the clock was shown, so a cached line after midnight read as today.
  Fix proposed separately as #373 ("on 7 Dec at 23:58").
- **Expo split (WS10):** `EXPO-STAGING-SPLIT-FINAL-PLAN-8-DEC.md` — 16 steps, who does each; production stays.
- **Devices (WS11):** `DEVICE-SESSIONS-CORE-080.md` final — priority order, exact expected results, release-blocking vs
  usability, one-line starting-state request for Main.

## 8. Physical-device prerequisites and starting states
1. Candidate 7 cut (Paul's word). 2. EAS staging build of it, both platforms (Paul). 3. Staging database at
0123–0135, `push_delivery` off (Main). 4. Main loads `booking cancellation account-switching game-creation
join-requests chat`, 06:00–20:00 Beirut, just before the sitting. 5. No `EXPO_PUBLIC_PUSH` / `EXPO_PUBLIC_FEE_PAYMENTS`
in the EAS environment (Paul, screenshot).

## 9. Independent source-level review requested
1. `e2e/actGuard.ts` and the awaited-event change (does any journey still pass for the wrong reason?).
2. #372 `checkStart` / `paymentPage.ts` (website) against `mobile/lib/paymentPage.ts`.
3. `lib/accountClosing.ts` `signOutIfClosed` + `lib/session.tsx` (cleanup only after the server says closed).
4. `lib/supabase.ts` `db.retry: false` (one read-retry layer) against booking recovery.
5. Main's `confirm_push_token` for P8f (still open on #374).
6. `mobile/app.json` Device ID entry against #374's store package §2a.

## 10. Remaining decisions (minimal)
1. **Cut candidate 7** (below): yes or no.
2. **Privacy answer:** "Device ID, not linked" (recommended) or keep "linked".
3. **Freshness #367 (+ #373):** adopt or not.
4. **Notification icon** A, B or C: only when push is activated.

## 11. Exact authorization request (Paul replies with the sentence)

> **"I authorize cutting MatchSlot 0.8.0 candidate 7 from native `app/080-p0i` at `f5a731f2` with backend #374 at
> `5ec5fdbc`, push OFF, in-app payment OFF, photos paused. Generate and commit the release manifest. No build, OTA,
> deployment or migration."**

What Aux then does, and nothing more: push the integrated tree as `cand/080-app-7`, generate the manifest for the
staging profile against backend contract `0da9bf08` (its PR #292 revision 2), commit it, rerun the integration with
the manifest (that row must PASS, as it did with today's dry run), and report the candidate commit and tree. The EAS build is a separate
authorization.
