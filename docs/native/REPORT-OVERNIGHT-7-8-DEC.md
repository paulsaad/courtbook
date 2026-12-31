# MatchSlot 0.8.0: native overnight campaign 7→8 Dec, consolidated report (Aux)

## 1. Executive status

**Candidate 7: BLOCKED. A fully verified draft proposal is ready; it is not cut.**

Everything the app controls passes against Main's authoritative payment-state backend. What still blocks is listed below, with owners.

| | |
|---|---|
| Main's backend tested | **#362 `int/080-8dec` `2bfd7390535ddced3d84b0afbd07dadc29d6246d`** (Main's successor candidate, draft). Migrations 0123–0133 used **unmodified** (stage `080i9`): 0132 payment state, 0133 legacy booking doors; 0134 staged by Main and not applied. Verified by diff: no migration, rollback, staged file, payment code, pay route, `mobile/` or `docs/m5` changed after #357 `2a5a59b9`, so the 080i8 evidence (§3) also applies; the full matrix was rerun on 080i9 anyway. |
| Final native commit | **`app/080-p0e` `1d18a2b8`** (draft PR **#361**). It adds D9 (`7d0ace51`: the stage check reaches a verdict) and the `080i9` pin. |
| Exact integrated tree | **`12b4870ce1bdc979c95c24f6657288e1842e6b8d`** = #362's tree, with `mobile/` = `1d18a2b8`'s (`f87f15e4`), and `.github/tests/mobile-stage-compat/manual.json` and `docs/m5/store-package.md` from the app branch (the latter = `869f94c0`'s correction). No other file differs. |
| Speculative fixtures | none. Aux's 0132 proposal and stage `080c5x` are removed. |
| Integration (stage `080i9`) | every row PASS or CAUGHT, except the release manifest (BLOCKED until the candidate is cut, which needs authorization). |
| App ↔ database stage check (D9) | `app/080-p0e` at 0133 vs 0130: MISSING 0, REGRESSION 0, refused 0; every call accounted for; controls caught |

**Most important outstanding risks:**
1. **Main's #357/#362 are drafts.** D1 (the 24 h window) and D2 (an open page keeps blocking after release) await Paul's decision. The website wording W1 and the status race W3 are open on Main's side.
2. **Push token conflicts:** repeated hostile claims suppress a victim's pushes indefinitely (measured 2.4 % reachability). A design fix is proposed to Main. Push can ship turned off.
3. **The integrated tree must carry** the Device-ID privacy correction (W2); Main's tree does not yet.
4. **No Android notification icon is configured.** Android would show a white square; choose A, B or C before push is turned on.
5. **No physical-device evidence exists.** Every result is local and synthetic.

## 2. Defects discovered

### App defects (corrected tonight)

| # | Sev | File:line (now) | Reproduction | Root cause | Correction | Regression test | Verified |
|---|---|---|---|---|---|---|---|
| D1 | **S1** | `lib/feePayment.ts:318` `afterReserve`; `app/booking/[id].tsx:219` | Lose a reservation's answer. Recovery finds a booking whose details differ ("unverified") → booking screen → **Pay booking fee** | The booking screen offered Pay for any pending fee booking, whatever the route in | Unverified recovery opens `/booking/[id]?unverified=1`: notice, no Pay, no "booked" moment. Opened from Bookings, it behaves as usual | `unverifiedRecovery.test.tsx` (4) | Aux tests; **awaiting review** |
| D2 | **S1** | `lib/reserve.ts:225` `matchesExpect` | Staff moves the booking to court 2, same time and price; recovery verifies it | Compared club, times and amounts, not the court | Court (`my_booking.court_id`), payment model, amounts ≥ 0 | `reservation.test.tsx` WS3 (4 cases) | Aux; awaiting review |
| D3 | S2 | `lib/paymentState.ts:45` | A server without `my_payment_state` | #356 read PGRST202 as "the server decides" | Fail closed, for online-fee holds above $0 and new online attempts only (`app/club/[id].tsx:260`) | `paymentState.test.ts`, CJ-0 | Aux; awaiting review |
| D4 | S2 | `lib/feePayment.ts:276` | Main's 0132: an attempt timed out by CourtBook, hold ended → "Checking your payment" | 0132 reports `checking` whether or not the hold ended | Says "Hold ended, payment not confirmed yet" (court released), Check only | `feePayment.test.ts` P0-A; P-20 | Aux |
| D5 | S2 | `lib/feePayment.ts` (`awaiting_payment` branch) | Two phones check a paid attempt while the sweep runs → `awaiting_payment` → **Pay** offered after paying | Website status race (W3 below); the app trusted a contradictory answer | `awaiting_payment` with a succeeded latest attempt → Check, never Pay | `feePayment.test.ts` R7; `recovery.journey` R7 | Aux; root cause with Main |
| D6 | S2 | `lib/push/payload.ts:73` | A payload with `m: "../x"` | Push ids were any string ≤ 64 characters | Only UUIDs route (chat → Home, booking → Bookings, game → Bell) | `pushPayload.test.ts` WS9 | Aux |
| D7 | S2 | `lib/myBookings.ts:225`, `lib/quote.ts:29` | Malformed server answer | ids not checked as UUIDs; any currency accepted | UUIDs; USD only | `m1OwnerReads`, `priceAcceptance` | Aux |
| D9 | release (found by Main) | `lib/courtsList.ts` calls; `.github/tests/mobile-stage-compat/manual.json` | `run.sh app/080-p0e:0133:0130` stopped at resolve (UNMAPPED ×2, UNACCOUNTED ×3) | the calls passed a shared `args` object, so the checker could not read parameter names | object literals (behaviour identical); reviewed `manual.json` entry (fingerprint `f3cc77f4…`) | the stage check itself: MISSING 0 / REGRESSION 0 / refused 0, controls caught; 82 courtsList tests | Aux; awaiting review |
| D8 | S3 | `lib/feePayment.ts`, `app/pay/[id].tsx` | — | "the fee will be refunded" stated as fact where the outcome is unknown | "recorded as owed to you and MatchSlot refunds it" | `feePayment.test.ts` | Aux |

### Fixture and harness defects (tests, not the app)

| # | Where | Defect | Correction |
|---|---|---|---|
| F1 | `seed-pay.sql` | P-21 booked 13–14 days ahead: refused as `beyond_booking_window` whenever now+2h had crossed midnight UTC (every evening in Beirut) | 30-day window on the synthetic fee club |
| F2 | `perf/seed-scale.sql` | booked on `current_date` (UTC) while the app reads the Beirut date (they differ 22:00–24:00 UTC) | Beirut date |
| F3 | `device-states/00-common.sql` `t()` | the same UTC/Beirut day | Beirut date |
| F4 | `device-states/*.sql` | booked through `hold_slot`/`book_at_desk`, closed by 0133's switch; the fee club itself is refused while the door is open | `pg_temp.book()` through `reserve_quoted`. The switch runs only on the local disposable target, never on staging |
| F5 | `recovery.journey` | provider references collided across test files (`duplicate_provider_ref`) | own reference range per file |
| F6 | `stress` audit I5 | flagged a fee kept after the player cancelled, which is correct per the terms | a kept fee must come from the success that confirmed the booking, on a booking that is not pending or expired |
| F7 | perf runner | its glob ran the new scale check without its seed | `scale.check.tsx` |
| F8 | `integrate-080.sh` | the final `git checkout` restored the backend's `pins.json` in an overlay | restores its own copy |

### Backend and website findings (Main's to decide; nothing changed by Aux)

| # | Sev | Where | Finding | Status |
|---|---|---|---|---|
| W1 | S2 | `src/app/pay/[id]/PayPanel.tsx` `attemptNotice` | After CourtBook's own timeout with the hold live it says "You can try again (2 tries left)". 0132 refuses that retry; the app says "Don't pay again, Check" | #357 comment |
| W2 | release | #357's `docs/m5/store-package.md` | lacks the Device-ID-linked correction (`869f94c0`). The app's privacy test fails on any tree without it (by design; not relaxed) | #357 comment |
| W3 | S2 | `src/lib/payments/startFlow.ts` `feePaymentStatus` | Two reads, not one snapshot: under concurrency it answers `awaiting_payment` for a just-paid booking. No double charge (`not_payable`), but a wrong screen on the website too | #357 comment; app defended (D5) |
| W4 | design | 0124/0131 `register_push_device` | hostile repeated token claims suppress the victim indefinitely (2.4 % reachability measured) | proposal (possession proof) on #357 |
| W5 | design | 0124 | a registration does not record which app (staging or live) made it | proposal on #357 |
| W6 | info | 0124 `claim_push_work` | `player_removed` pushes are always dropped (`not_member`) once removed | product decision |

## 3. Complete test register

**Environment:**
- Local container: Postgres plus PostgREST and fault proxy on 127.0.0.1.
- The website's real payment engine runs in-process with Main's fake gateway: not Whish, not a phone, not a network.
- Backend: #362 `2bfd7390`, stage `080i9`. The rows were also run at #357's `080i8`: identical results except timing.

| Suite | Passed | Failed | Skipped | Blocked | Notes |
|---|---|---|---|---|---|
| Backend interfaces | ✓ | 0 | 0 | 0 | 0130, 0132, 0133, summary, summary_after, order present |
| Typecheck (app + payments harness) | ✓ | 0 | 0 | 0 | |
| Unit and component (jest) | **2 503** | 0 | 0 | 0 | |
| App journeys (incl. a11y, price acceptance, availability AV-1…6) | **117** | 0 | **1** | 0 | skip PA-0: tests a server **without** 0130; not applicable; expected; does not block |
| Payments + commercial + recovery (R1–R8, X1–X5) + stress (seed 7) | **62** | 0 | **2** | 0 | skips CJ-0, PM-1: test a server **without** 0132; not applicable; expected; do not block |
| Pilot simulation, seeds 7 / 42 / 1001 | 1 / 1 / 1 | 0 | 0 | 0 | seed 7 runs inside the payments row |
| Booking-safety stress, seeds 7 / 42 / 1001 | 15 scenarios each; **60 iterations each; 60 audits each**; seed 7: 8 748 (standalone run); 42 / 1001: 8 344 / 8 402 (080i9) | 0 | 0 | 0 | 42–51 expected `slot_taken` refusals per seed (race losers) |
| Device starting states: selftest | **19** checks | 0 | 0 | 0 | 12 scenarios alone, all together, 5 refusals |
| Device states: app-check | **5** | 0 | 0 | 0 | DS-5 `same-payment` new |
| Native-db harness (incl. push token WS6/WS7) | **33** | 0 | 0 | 0 | +2 EXPECTED: measured residuals (W4) |
| Availability perf, 500 clubs | ✓ | 0 | 0 | 0 | 11 requests, 319 kB, 0 duplicates (time to usable 2.7–5.1 s across runs: container noise) |
| Availability scale check (separate run) | 10 / 50 / 100 / 500 / 1 000 / 2 000 / 2 100 clubs: all checks | 0 | 0 | 0 | requests 2 / 2 / 3 / 6 / 11 / 21 / 21; kB 7 / 31 / 61 / 297 / 593 / 1 185 / 1 209; ms 89 / 261 / 429 / 1 847 / 3 720 / 8 475 / 8 160; above 2 000: `incomplete`, shown on screen |
| Latency run (+600 ms every request, 100 clubs) | same request counts as without, 0 duplicates | 0 | 0 | 0 | single runs; ±1 s noise |
| Clock matrix (13 instants × 4 phone zones) | **52 / 52 runs**, 1 200–1 201 tests each | 0 | 0 | 0 | see §3a |
| Native configuration (prebuild, Firebase, iOS push) | PASS | 0 | 0 | 0 | `check-native-config`, `firebaseConfig.test` (25), `check-ios-push` |
| Release-bundle exclusions + credential scan | **28** checks (Android + iOS) | 0 | 0 | 0 | test tools absent (with controls); no PEM, service-account, live-key or APNs markers; JWT roles: none locally (the anon key is inlined only on EAS); a planted service-role JWT is caught |
| Release manifest | — | — | — | **1** | generated only when candidate 7 is cut (authorization) |

**Negative controls**, each a disposable stage with one protection deliberately broken; the suite must fail:

| Control | What is broken | Caught by | Result |
|---|---|---|---|
| price | `reserve_quoted`'s accepted-price comparison always "equal" | PA-*, P-17…P-19 | **CAUGHT** (8) |
| payment-state (rule P) | `payment_state_for` always "clear" | P-20…P-23 | **CAUGHT** (4) |
| same-payment (rule S, duplicate-charge path) | `start_payment_attempt` without rule S (edited from the live definition; refuses to build if Main's text changes) | P-23, P0A-1 (a cleared-storage restart opened a second page) | **CAUGHT** (2) |
| ownership | owner checks removed | S-* | **CAUGHT** (2) |
| overlap (new) | the court double-booking exclusion constraint dropped | stress audit I1 | **CAUGHT** (15) |
| stress-price (new) | the price control, under the stress audit | stress audit I4, ST-15 | **CAUGHT** (9 at 080i8; 1 at 080i9: the deterministic ST-15; the raced ones catch it when the race lands that way) |

### 3a. Time boundaries (WS6)

`e2e/time/clock-matrix.sh` runs the 83 time-sensitive test files with the process clock moved by libfaketime (relative offset, clock running) and the phone zone set by `TZ`.

- **Beirut instants:** 00:00, 06:00, 12:00, 20:00, 21:00, 23:00, 23:30, 23:59; 31 Jan 23:30; 31 Dec 23:59; DST start eve 27 Mar 23:30 and 28 Mar 01:30; DST end 31 Oct 00:30.
- **Phone zones:** Asia/Beirut, Europe/Stockholm, UTC, America/New_York.
- **Result: 52 of 52 runs pass** (1,200 or 1,201 tests each; `docs/native/evidence/clock-matrix-7-8-dec.txt`).
- **Production defects found by the clock matrix: none.**
- **Fixture defects found tonight:** F1–F4. All were date arithmetic in UTC where the club runs on Beirut time.
- **App code:** booking days, today, cut-offs and hold times use the club's zone (`todayIn(tz)`, `formatInTimeZone`). Only the "as of HH:MM" freshness labels use the phone's clock (N8 below, a product decision).

## 4. Native security findings

**Booking recovery:**
- Two phones and concurrent recovery give at most one booking per token, never a payment page from stale or unverified state (R1–R8).
- After an expiry, a recovered booking is never payable (X1–X5).
- D1 and D2 fixed.

**Payment uncertainty:** the server refuses a second charge from every entry point (P0A-1):
- the same phone;
- a cleared-storage restart;
- a second phone;
- the start route with a new key;
- a direct RPC;
- a new online hold.

Late success confirms once, or is owed back once (P0A-2, P0C-1…3). The same-payment control proves the suite detects a reintroduced duplicate-charge path.

**Notification privacy** (`NOTIFICATION-PRIVACY-080.md`):
- The lock screen shows only "MatchSlot" and one of four generic sentences.
- Payloads carry opaque ids only.
- Opening re-authorizes with the current session.
- There is no deferred navigation, so a stale destination cannot survive an account switch.

**Push token conflicts:** no takeover, leak or deletion (all PASS). Indefinite suppression remains (W4).

**Account switching:** the cache is cleared on owner change (A-1 on device). Per-account phone records are keyed by account.

**Local storage, N6 (S3, open):** after a **confirmed** account deletion, that account's ids and selection stay in the phone's secure storage. They are readable by nobody else; the proposal is to purge them on confirmed deletion.

**Environment isolation** (`PUSH-SECURITY-080-OVERNIGHT.md`):
- The app refuses the other environment's database at runtime.
- An OTA update cannot change the backend.
- Firebase files are refused across environments.
- The server does not record which app registered (W5).

**Release artifacts:** test tools are excluded and the credential scan is clean (§3). There are no secrets in Git (`noCredentials.test`).

**Other open S3 items:**
- N7: a `mailto:` built from club-entered text;
- N8: the "as of" clock in the phone's zone.

## 5. Infrastructure status

| Item | State | Provenance |
|---|---|---|
| Staging Firebase file `MATCHSLOT_FIREBASE_ANDROID_STAGING` (development) | set | Paul |
| Staging FCM V1 ↔ `app.matchslot.mobile.staging` | associated | Paul |
| Staging APNs `T4VCL5CQXQ` ↔ staging bundle | associated | Paul |
| Production Firebase file `MATCHSLOT_FIREBASE_ANDROID_LIVE` (production) | set | Paul |
| Production FCM key in Expo | uploaded; still present? | **unverified** (no Expo access here) |
| `app.matchslot.mobile` in Expo credentials | absent: appears only once its credentials exist | Paul |
| Production FCM / APNs ↔ `app.matchslot.mobile` | not done | blocked: see the order P1–P6 |
| iOS entitlements requested by the build (aps-environment, Sign in with Apple) | PASS | local |
| App ID Push capability; provisioning profiles with `aps-environment` | not checked | **unverified**: synced or regenerated at the next authorized iOS build (Apple sign-in) |
| Server push sending | off | blocked |
| Android notification icon | none configured | decision needed (§8) |

The release doctor now says "set in EAS (reported by Paul)" instead of asking for the Firebase file again.

## 6. Authorization requests (minimal)

**Product decisions (Paul):**
- **Notification icon:** A, B or C (§8).
- **Main's D1 / D2** on #357: the 24 h window; an open page keeps blocking after release (Main recommends yes).
- **W6:** should a removal from a game reach the phone?
- **N8:** the "as of" time on the phone's clock or Beirut's.

**Release authorization:**
- after Main finalizes #362 (W1, W2, W3 and the review), authorize cutting candidate 7 from the integrated tree (`12b4870c` or its successor) with the release manifest;
- then one EAS **staging** build (Android + iOS; iOS asks Apple sign-in for the capability sync and profile).

**External credentials:**
- **P1:** create production signing credentials (Android keystore) for `app.matchslot.mobile`. Only then can the existing production FCM key be associated (**P3**).
- **P4 / P5:** at the first production iOS build, choose the existing APNs key. No new keys, no CourtBook identifiers.

**Physical-device testing:**
- Sessions A and E once the build and backend exist (`DEVICE-SESSIONS-080.md`).
- B, C and D stay blocked until their prerequisites.

**Staging synthetic fixtures:**
- one request: Main loads `booking cancellation account-switching payment payment-uncertain refund same-payment` on staging, 06:00–20:00 Beirut, and removes them afterwards (`DEVICE-SESSIONS-080.md` §request);
- one service call during C-6.

## 7. Independent review requests (ChatGPT)

1. **PR #361** (`app/080-p0d..app/080-p0e` @ `1d18a2b8`), highest risk first:
   - `lib/reserve.ts` `findByToken`/`matchesExpect` (D2);
   - `lib/feePayment.ts` `payView` and `afterReserve` (D1, D4, D5);
   - `app/booking/[id].tsx` (unverified view);
   - `lib/paymentState.ts` and `app/club/[id].tsx` `submitChecked` (D3 scope);
   - `lib/push/payload.ts` `pushTarget` (D6);
   - `lib/courtsList.ts` and the `manual.json` entry (D9).
2. **Test validity:**
   - `e2e/payments-db/stress.journey.tsx` audit I1–I7 (is the audit independent and complete?);
   - `e2e/db/controls/same-payment-broken.control.sql` (does it isolate rule S?);
   - `recovery.journey.tsx` (are the concurrency claims real?).
3. **Main's #357 together with this:**
   - is fail-closed on a missing `my_payment_state` the right app behaviour?
   - W3's root cause;
   - the W4 possession-proof design.
4. **The device-state SQL** (`00-common.sql` switch guard: can it ever run on staging?).

## 8. Notification icon decision

`docs/native/img/notification-icon-options/` holds the 96×96 assets and `notification-icon-alternatives-ABC.png`: status bar dark and light at 24 px and 72 px, drawer light and dark.

- **A (#302 emblem):** illegible at 24 px.
- **B (flame from the approved master):** legible; generic "hot" symbol.
- **C (clock ring and time-slot wedge, from the approved clock):** legible on light and dark; carries "slot".

**Recommendation: C.** None is approved or activated; the app logo is unchanged.

## 9. Remaining work (not completed tonight)

- **Candidate 7:** not cut (authorization, and Main's draft). Release manifest not generated.
- **Physical devices:** nothing; every result is local and synthetic.
- **W4** (token possession proof) and **W5** (environment id on registration): server designs need Main; the app handler is not written.
- **N6** (purge per-account phone records on confirmed deletion) and **N7** (`mailto` validation): proposals, not changed.
- **Low-memory and backgrounding simulation:** not reproducible locally beyond the existing lifecycle tests; no measurements claimed.
- **Bandwidth limiting:** the local proxy adds latency but cannot limit bandwidth. Payload sizes are recorded instead (§3).
- **The clock matrix used the live working tree:** tests added during the run raised the count from 1 200 to 1 201. A clean rerun at the final commit is cheap (`bash e2e/time/clock-matrix.sh`).
