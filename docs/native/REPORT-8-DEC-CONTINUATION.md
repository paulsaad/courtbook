# MatchSlot 0.8.0: native continuation and final integration, 8 Dec (Aux), consolidated report

Boundaries kept:
- No merge, EAS build, OTA, remote migration, staging fixture, credential or external configuration change.
- No push, payment or photo activation, and no store listing change.
- #361 is preserved at `45454f44`, and all earlier candidates are preserved.
- Candidate 7 is **not cut**.

## 1. Status

| | |
|---|---|
| Final backend tested | **#365 `int/080-9dec` `8875717687202d4c535c2cdaa095d80d9e2fb450`** (Main). Migrations 0123–0135 used **unmodified** (stage `080j`). 0136 is staged and not applied; the local seeds close the legacy door themselves (`local-disposable` only). |
| Native branch | **#363 `app/080-p0f`** (draft, base #361): `mobile/` at `fc8491a2`; the head adds only this report. |
| Exact integrated tree | **`454ee2e68afe3ed415457b7905d5a4ccce20dff4`**. It is #365's tree, with `mobile/` = `fc8491a2` and `.github/tests/mobile-stage-compat/manual.json` from the app branch; no other file differs. `docs/m5` (the Device-ID correction) is already identical in #365, so **W2 is closed**. It is a local commit and was not pushed. The full run below was on the same tree apart from `e2e/db/harness.mjs`; the harness was then rerun on the final file. |
| Integration (080j) | Every row PASS or CAUGHT except two: the **native-db harness** (3 FAIL, all Main's P-801 findings, §4) and the **release manifest** (BLOCKED: generated only when candidate 7 is cut). |
| Stage check (D9) | App at 0135 vs 0130: MISSING 0, REGRESSION 0, refused 0. |
| Candidate 7 | **Ready to cut on Paul's authorization**, with push OFF. Push activation stays blocked by F-801-A/B (Main) and the icon decision. |

Integration table (`docs/native/evidence/integrate-080j-8-dec.txt`):
- typecheck PASS;
- unit **2556/2556**;
- app journeys 117 PASS + 1 not-applicable skip;
- payments, commercial, recovery and stress **64/64** + 2 not-applicable skips;
- simulations: seeds 42 and 1001 PASS;
- stress: seeds 42 and 1001 PASS, about 8,300–8,800 invariant checks each, 0 violations;
- device states 19/19, app-check 5/5;
- performance (500 clubs) PASS;
- all six negative controls CAUGHT: price 8, payment-state 4, same-payment 2, ownership 2, overlap 15, stress-price 1.

## 2. Commits on #363 (`45454f44..fc8491a2`)

| Commit | What |
|---|---|
| `be9baa24` | WS2: an unverified recovered booking never reaches payment, by any route |
| `32169ff7` | WS1: the W3 contradiction is reported (fixed diagnostic), not only defended; journeys R9 and R10 |
| `ce0e6e85` | WS3: P-801 proposal, measured locally (superseded by 0135; removed in `0755752a`) |
| `e7d1bd0f` | WS5/WS6: removal-push proposal; time-label proposal with tests (not used by any screen) |
| `0755752a` | App on Main's 0135 contract; stage `080j`; two 0135 findings |
| `21edad6c` | WS8: production push credential procedure (nothing executed) |
| `bc2c3bd9` | Fixtures follow 0134: stale holds are ended as the database does |
| `fc8491a2` | Integration evidence; P-801 tests use fresh accounts (P3b deterministic) |

## 3. Defects and corrections

| # | Sev | Defect | Correction | Regression tests |
|---|---|---|---|---|
| D1 | **S1** | The "unverified" flag lived only in the booking screen's address. Opening the same booking from Bookings, a deep link to `/pay/<id>`, the payment-return link or a restart lost it and offered **Pay**. | A per-account record (`lib/unverifiedBookings.ts`) is written **before** the attempt record is removed. The payment screen's gate (`lib/payGate.ts`) decides from what it reads now, whatever the route: the booking must be a hold, the Model 2 fee must equal its payment in cents and be above $0, and a recorded booking must still match what was accepted when read again. An unreadable record means no payment (fail closed). Pay and Continue are taken away; Check and Release stay. | `payGate` 19; booking screen +3; payment screen +6 (direct route); recovery store +3; real-DB R10 |
| D2 | S3 | The credential scanner's own script carried the service-account marker literally, and the scan skipped untracked files, which is how an overlay or an EAS upload sees them. | Marker split; scan covers untracked non-ignored files | `noCredentials` |
| D3 | S3 (tests) | 0134 made `expire_stale_holds` internal. Four fixtures called it as service_role: two journeys failed, and pilot-sim ignored the error, so its late-payment branch ran on a hold that had not expired. | `fixtures.expireHolds` runs it as the database owner | payments 64/64, device states 19/19 |
| D4 | S2 (detection) | The W3 contradiction ("awaiting payment" with a succeeded attempt) was absorbed by the app's defence and invisible to support. | One fixed diagnostic per screen, with no ids and no amounts, on the crash scrubber's safe list | `payScreen` +2, `crash` +1 |

**WS2 route audit.** Every way into `/pay/[id]` goes through the same gate:
- the booking screen's Pay button;
- Bookings → booking;
- the deep link `matchslot://pay/<id>`;
- the `payment-return` link;
- another payment's "Check that payment";
- restored or stale screens, which read again on open.

Checked on every read:
- ownership: `my_booking`, `my_booking_payment` and the owner field;
- court, club and times, against what was accepted;
- currency (`USD`), and amounts (finite, at least 0, fee equal to payment);
- payment model and status (hold only);
- identifiers (UUIDs, from the overnight work).

**Limits:**
- The record lives on this phone.
- On another phone, or after storage was cleared, the protection is the server's own price acceptance (0130) plus the fee check.
- Journey R9 shows the server still blocks a second payment with nothing on the phone.

## 4. Security findings

| ID | Where | Finding | Status |
|---|---|---|---|
| F-801-A | Main, 0135 | Hourly challenge limits evaded. Each claim deletes the claimant's previous installations with the token, and the cascade deletes the challenges the 3-per-token and 5-per-account counts are taken from. Measured: **8 silent challenges in an hour** reached the owner's phone (P3b, deterministic). | Reported on #365. Low; fix before push activation. |
| F-801-B | Main, 0135 / 0131 | After a proven handover, a heartbeat from the old owner's installation re-enables its `token_moved` row with no proof. Two accounts are then live on one token, and A's generic alerts and badge reach C's phone (P4b deterministic; P4 under concurrency). | Reported. Low–medium; fix before push activation. |
| P-801 (overall) | Main 0135 + app | Victim reachability under the WS7 hostile day: **1,440/1,440 min** (was 35 = 2.4 %). Handover, replay, expiry, no-delivery-while-unproven and lifecycle all PASS. | Closed, except A and B above |
| W1, W2, W3 | Main | Retry wording, Device-ID document, one-snapshot status read | All three in #365 |

## 5. Workstreams

1. **Payment correctness.**
   - W1, W3 and 0132's first-resolution stamping are fixed in #365.
   - The W3 defence is now also reported (D4).
   - Same-payment blocking regardless of age, and the 24 h cross-payment rule: covered by P0A, P0C and the payment-state and same-payment controls, all green on 080j.
   - Tested: restart and cleared storage (R9), multiple devices and stale screens (R1–R8), account switch (P-16, R8), delayed callbacks (P-04, P-06, X5).
2. **Unverified booking.** D1.
3. **P-801.**
   - App on 0135: the challenge `{v:1,t:"v",i,n}` is answered only for its own installation, with the current secret.
   - Lifecycle in `docs/native/PUSH-P801-TOKEN-PROOF.md`. Push stays OFF.
4. **Notification icon.**
   - Previews of A, B and C: the status bar at its real 24 px and at 3×, light and dark, plus the drawer.
   - **C is recommended.** Not activated.
5. **Removal notification.** Server-only proposal for Main, with the destination verified on #365: the game screen re-asks `match_detail` and a private or closed game shows "isn't available to you". No app change.
6. **Time zones.**
   - Four phone-zone "as of" clocks are audited.
   - Recommendation implemented in `lib/timeLabels.ts`, not wired: relative under an hour, otherwise Beirut time, labelled only when the phone's zone shows another clock.
7. **Store privacy.**
   - The integrated tree carries the Device-ID correction; `app.json` and `docs/m5` agree (linked, App Functionality).
   - The new diagnostic is covered by Crash Data.
   - Push rows are deleted with the account.
8. **Credentials.**
   - A keystore is **not** a prerequisite for attaching the FCM V1 key: dashboard → Credentials → application identifier → FCM V1. It is one available method.
   - iOS reuses the existing APNs key ("Use an existing push key").
   - Procedure: `docs/native/PRODUCTION-CREDENTIALS-PROCEDURE-8-DEC.md`.
9. **Security regression on #365.**
   - Harness, journeys, controls and stage check are green.
   - New: 0134 internal expiry (fixtures adapted) and 0135 (findings A and B).
   - The app calls no legacy door (`hold_slot` and `book_at_desk` appear in comments and the crash allowlist only), so a closed door does not affect it.
10. **Performance.**
    - 500 clubs: 0 duplicate requests; usable in 1.8 s locally.
    - No regression evidence, so no change made.
    - A17 timings are not claimed.

## 6. Remaining risks

1. F-801-A and F-801-B, before any push activation.
2. **No physical-device evidence.** Everything here is local and synthetic. The iOS silent challenge in the foreground and the Android data-only challenge are device items.
3. The unverified-booking record is per phone (see §3 limits).
4. #365 is a draft. A change to 0132–0135 means a rerun of `integrate-080.sh 080j`. The stage pin makes the rerun exact.
5. Android notification icon: not chosen.

## 7. Device prerequisites (unchanged procedure: `docs/native/DEVICE-SESSIONS-080.md`)

1. Candidate 7 cut and built (Paul's authorization: EAS build, no OTA).
2. Staging at 0135, with 0136 per Main's sequence (Main's authorization).
3. One staging fixture request (device states), executed by Main.
4. Push OFF for the first device pass. A second pass, after F-801-A/B are fixed and push is authorized, covers the challenge on the Galaxy A17 and iPhone 11.

## 8. Decisions for Paul (minimal)

1. **Notification icon: A, B or C** (C recommended; previews attached).
2. **Cut candidate 7** on `fc8491a2` with #365, push OFF: yes or no.
3. **Time labels (WS6):** adopt "Updated 2 minutes ago / Beirut time" (four screens): yes or no.
4. **Removal push (WS5):** keep the game screen as the destination (recommended) or open the Bell.

## 9. ChatGPT source-level review requests

- `mobile/lib/payGate.ts`, `mobile/lib/unverifiedBookings.ts`, `mobile/app/pay/[id].tsx` (the gate and the tap-time recheck), `mobile/app/booking/[id].tsx` (the record overrides the address; Pay only after the read).
- `mobile/lib/pendingReservation.ts`: the mark is written before `settle` removes the attempt.
- `mobile/lib/push/device.ts` `confirmToken`, `payload.ts` `parseProofPush`, `PushRoot.tsx` `onProof`.
- `mobile/e2e/db/harness.mjs` P1–P6 against 0135, and whether P3b and P4b are right about 0135.
