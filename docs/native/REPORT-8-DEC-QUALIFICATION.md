# MatchSlot 0.8.0: final native candidate qualification, 8 Dec (Aux), consolidated report

Boundaries kept:
- No candidate cut, merge, EAS build, OTA, staging fixture, credential change or activation.
- #363 is preserved at `7d54a649`, and every earlier candidate is preserved.
- Product scope is unchanged. The only behaviour change is that push is now really OFF (§2, D5).

## 1. Status in one table

| | Core 0.8.0 (push OFF, in-app payment OFF) | Push activation |
|---|---|---|
| Code | **Qualified on #365** (below). Waiting only for Main's final successor, then one rerun. | **Not qualified: 3 security tests FAIL** (P-801 F-801-A/B, Main's fix pending) |
| Devices | Sessions A and E prepared (`DEVICE-SESSIONS-CORE-080.md`) | Session B gated |
| Decisions | cut candidate 7 (Paul) | icon, P-801 fix, sending, credentials |

**The release is not described as green.** Core passes everything that applies to it. The push security suite still has 3 failures, and push stays OFF until they pass.

## 2. Exact commits and tree

| | |
|---|---|
| Backend | **#365 `int/080-9dec` `8875717687202d4c535c2cdaa095d80d9e2fb450`** (Main's latest; the successor is not published yet). Migrations 0123–0135 unmodified (stage `080j`). |
| Migration fingerprints (sha256, first 16, verified = Main's) | 0132 `542da5b63ee645df` · 0133 `9936889a3da9f4b1` · 0134 `053a6a591cf2b36d` · 0135 `ac08feef177eb576` · staged 0136 `9dcb217f91830e37` |
| Native | **`app/080-p0g` `bb6f2908`** (draft PR, base #363). `mobile/` is identical at the report commit. |
| Integrated tree (local, not pushed) | **`25a8c448c2626be22972dd3688446faeca4d9898`** = #365's tree with `mobile/` and `manual.json` from `app/080-p0g`. |
| Separate, pending Paul | #367 `app/080-freshness` `d17df1f5` (freshness labels) |

## 3. Defects found and corrected today

| # | Sev | Defect | Correction | Proof |
|---|---|---|---|---|
| D5 | **S1 for push-off** | "Push off" was only the absence of a sender. The app still asked for notification permission after a booking. It fetched an Expo token, which sends Expo an installation id. It registered the phone with MatchSlot, would answer a possession challenge, and defined the Android background task. | One switch, `EXPO_PUBLIC_PUSH` (unset means OFF). OFF has no permission request, token, registration, challenge answer, listener, task or badge. Once per launch it retires an earlier build's binding (forget with its own secret) and unregisters an earlier task. Profile hides Notifications. The release check fails if any profile, env file or workflow sets the variable. | `pushOff` 10, `pushOffScreens` 2 (stored secret, cached token, granted permission, restart, offline, account switch, sign-out, the Android task with an ON control, a static audit of every path); release check PASS |
| D6 | S3 (tests) | The new authority journey reused provider references from 1, which collided with `payments.journey` (6 false failures) | Its own reference range | payments 69/69 |
| D7 | S3 | A11y journey audited the Notifications screen, which push OFF replaces | Audits it with push ON; the OFF page is tested separately | journeys 117/117 |
| (D1–D4) | | From 8 Dec morning (#363): unverified-booking gate, scanner, 0134 fixtures, W3 diagnostic | carried | |

## 4. Test register (stage 080j, integrated tree above; `evidence/integrate-080j-p0g-8-dec.txt`)

| Suite | Result |
|---|---|
| Backend interfaces | PASS |
| Typecheck (app + payments harness) | PASS |
| Unit and component | **2570/2570** |
| App journeys | **117 PASS**, 1 skip (not applicable: a pre-0130 server) |
| Payments, commercial, recovery, stress, **authority (new)** | **69/69**, 2 skips (not applicable) |
| Stress seeds 7, 42, 1001 | PASS: about 8,300–9,100 invariant checks each, 0 violations |
| Simulations, seeds 42 and 1001 | PASS |
| Device states | 19/19; app-check 5/5 |
| Performance (500 clubs) | PASS: 0 duplicate requests, usable 1.6 s locally |
| Negative controls | all CAUGHT: price 8, payment-state 4, same-payment 2, ownership 2, overlap 15, stress-price 9 |
| App ↔ database stage check, 0135 vs 0130 | MISSING 0, REGRESSION 0 |
| Release-bundle exclusions (both platforms) | PASS (`evidence/release-excludes-8-dec.txt`) |
| Privacy declarations | PASS: unit `privacyManifest` and `docs/m5` identical to #365 (Device ID linked) |
| Push-off safety | PASS (D5) |
| **Native-db harness** | **40 PASS, 3 FAIL: P3b, P4, P4b** (Main's P-801 findings) |
| Release manifest | BLOCKED by design: generated only when candidate 7 is cut |

## 5. Booking and payment: the server is the boundary

**New `authority.journey`, 5/5.** It runs with **no app-side record at all**. On the real functions and the website's payment engine:
- **SA-1 ownership:** another account cannot start, read or release a payment, through the route or the RPC.
- **SA-2 accepted quote:** a tampered price, fee, court or payment model books nothing. The control books at exactly the quoted amounts.
- **SA-3 amount:** a provider success for the wrong amount or currency never confirms. The control confirms.
- **SA-4 payable state:** a confirmed, released or expired booking cannot start a payment.
- **SA-5 no client writes:** a player cannot change amounts or statuses.

Together with recovery R9 (storage cleared mid-payment: the same attempt, and a second fee hold refused) and the other-phone stories R1–R8, the app's per-account record is a defence in depth, **not** the boundary.

**Unverified-booking routes,** each re-checked by the payment screen's gate and by the server:
- direct `/pay/<id>`;
- Bookings;
- `payment-return`;
- deep links;
- restart;
- cleared storage (server);
- another device (server);
- account switch (record per account; answers bound to the account);
- missing or malformed data (strict parsers mean an error screen, never Pay).

In core builds in-app payment is OFF (`EXPO_PUBLIC_FEE_PAYMENTS` unset), so fee clubs show "Reserve on the website".

**Unsafe provider redirect.** The server's `isSafeRedirect` and the app's `safePaymentPage` accept any `https:` host. A per-provider host allowlist has been proposed to Main (#365). It is not changed unilaterally, because Whish's page hosts are not documented to us. It affects the website first.

## 6. Push security (P-801) and push-off, server side
- F-801-A (challenge limits evaded through new installation ids, 8 per hour) and F-801-B (the old owner's heartbeat restores ownership after a proven handover) are with Main. The harness reruns P3b, P4 and P4b unchanged when his fix lands.
- Asked of Main: a server switch (`push = off`) so that registration, challenges and sending stay closed even for an old or modified client, or a sender deployed by mistake. The app side is done.

## 7. Other items
- **Icon:** `notification-icon-alternatives-ABC.png` sent to Paul. C is the reviewer's provisional choice, and **Paul's visual approval is needed**. Not activated.
- **Freshness (#367, pending Paul):**
  - Five phone-zone clocks become "less than a minute ago" / "N minutes ago" / "at 14:05", with " Beirut time" added only when the phone's zone differs. Court times are unchanged.
  - Tests cover stale data, clock moved back or forward, future stamps, resume, and no read yet.
  - An existing test caught "updated just now" in a failure line, so it is never used there.
- **Removed from a game:** tapping opens the game. The server re-checks it, and a private or closed game shows "Game not available" with nothing of it. The requests view never opens. Test added; no app change was needed. The server change (deliver the push) is Main's, kept separate.
- **Credentials:** dashboard procedures for FCM V1 and the existing APNs key (`PRODUCTION-CREDENTIALS-PROCEDURE-8-DEC.md`).
- **Expo project split:** consequences item by item (`EXPO-PROJECT-SEPARATION-8-DEC.md`). Recommendation: keep production on `e55084d2`; move staging only, before staging push. Not needed for core.

## 8. Remaining failures, skips, blockers
1. P-801 harness: 3 FAIL, Main's fix (blocks push only).
2. Main's final successor to #365 is not published. When it is:
   - pin it and verify the fingerprints;
   - rerun `integrate-080.sh` with the new stage;
   - rerun the harness, the stage check and the release check.
3. Skips: 3, all not applicable (tests for a pre-0130 or pre-0132 server).
4. Candidate 7 needs Paul's authorization. The manifest is generated at the cut.
5. Not done here: no physical-device evidence; no startup-time or chat-latency measurement on the A17 (no device).

## 9. Physical-device evidence required (core)
`DEVICE-SESSIONS-CORE-080.md`, about 90 minutes, both phones:
- **Session A:** install, push-off PO-1 to PO-4, bookings B-1 to B-9, recovery A-R1, switching A-R5, A-1 and A-2, no in-app Pay FO-1, deletion A-3.
- **Session E:** games and chat G-1 to G-6, Bell N-1 to N-4 (in-app), TalkBack and VoiceOver X-1 and X-2, slow network SN-1, resume RS-1.

Starting states are `booking`, `cancellation` and `account-switching` only. Push, payment-uncertainty and photo sessions stay gated.

## 10. Decisions for Paul (minimal)
1. **Notification icon:** A, B or C (C recommended).
2. **Freshness labels (#367):** adopt, yes or no.
3. **Cut candidate 7** once Main's successor is integrated, push OFF: yes or no.
4. **Privacy answers for a push-OFF store build:** keep "Device ID: linked" (recommended: it stays true when push is turned on later without a new native build) or change it to "not linked" for now.

## 11. ChatGPT source-level review requests
- `mobile/lib/push/switch.ts`, `PushRoot.tsx` (`PushRoot` / `PushRootOff` / `retireWhenOff`, the guards in `registerNow` / `onProof`, the task definition), `prompt.ts`, `app/notifications.tsx`; `__tests__/pushOff.test.tsx`, including whether the static audit is complete.
- `mobile/e2e/payments-db/authority.journey.tsx`: does SA-1 to SA-5 really show the server enforces ownership, quote, amount and payable state without the app?
- `mobile/scripts/check-release-excludes.sh` (the push-OFF profile check).
- #367: `lib/timeLabels.ts`, `lib/freshness.ts` wording.
