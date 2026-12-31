# 0.8.0 native security and privacy audit, overnight 7→8 Dec (Aux; WS5, WS11)

**Scope:** the app on `app/080-p0e` against Main's #357 `2a5a59b9`. Static review plus the automated checks named below. No secrets are printed here; nothing external was touched.

## Findings

| # | Severity | Where | Finding | Reproduction | Correction | Status |
|---|---|---|---|---|---|---|
| N1 | **S1** (money) | `lib/feePayment.ts` `afterReserve`; `app/booking/[id].tsx` (Pay button) | A booking recovered by token whose details did not match the reservation ("unverified") opened the booking screen, which offers **Pay booking fee** for any pending fee booking. | Lose the reservation's answer; recovery finds a booking on another court → booking screen → Pay. | `afterReserve("unverified")` → `/booking/[id]?unverified=1`: notice shown, no Pay, no "booked" moment. From Bookings the booking behaves as usual. | Fixed (`2257916c`); `unverifiedRecovery.test.tsx` |
| N2 | **S1** (booking identity) | `lib/reserve.ts` `matchesExpect` | Recovery verification compared club, times and amounts, but not the **court**. Two courts of one club with the same schedule and price verified as the player's booking. | Staff moves the booking to court 2, same time and price. | The court is compared (`my_booking.court_id`); the payment model against the club's; recorded amounts must be ≥ 0; a booking without a court is not verified. | Fixed (`2257916c`); reservation.test WS3 |
| N3 | S2 | `lib/paymentState.ts` | #356 read a missing `my_payment_state` (PGRST202) as "the server decides" and allowed online fee holds. | A server without 0132. | Back to fail closed, scoped to online-fee holds above $0 and new online attempts. | Fixed (`672bec7a`); paymentState test, CJ-0 |
| N4 | S2 | `lib/push/payload.ts` `pushTarget` | Push ids were any string of 1–64 characters and became route parameters. | A crafted payload with `m: "../x"`. | Non-UUID ids never route (chat → Home; booking → Bookings; game → Bell). | Fixed (this commit); pushPayload WS9 |
| N5 | S2 | `lib/myBookings.ts`, `lib/quote.ts` | Booking ids from `my_booking_by_token` and quote court ids were not checked as UUIDs; any currency was accepted in a quote. | A malformed server answer. | UUIDs required (else "unreadable", never "not booked"); currency must be USD. | Fixed (`2257916c`) |
| N6 | S3 | `lib/payController.ts`, `lib/pendingReservation.ts`, `lib/welcome.ts` | Per-account records on the phone survive sign-out and a confirmed account deletion: the pending-reservation record (the player's own selection), fee-payment entries (booking/payment ids and request keys) and the welcome flag. They are keyed by account id, so another account on the phone never reads them, and they contain no other person's data. They are kept on sign-out by design, so a lost reservation or payment can be recovered for its owner. After a **confirmed deletion** they serve no purpose. | Delete the account, then inspect SecureStore. | Proposal: remove the three keys for that account id once deletion is confirmed (`accountClosing.ts`). Not changed tonight: it touches the deletion flow, which needs its own review. | Open (proposal) |
| N7 | S3 | `components/ClubInfoView.tsx:154` | `mailto:${contact_email}` uses club-entered text as is. At worst a `?subject=` or `&body=` suffix pre-fills a mail draft. The scheme is fixed, so there is no script. | A club email of `a@b.c?body=…`. | Validate the address shape before offering the link. | Open (S3) |
| N8 | S3 (product) | `lib/freshness.ts`, Bookings, Booking, Find a game | "Times as of 19:05" labels use the **phone's** clock. Court and booking times use the club's Beirut time. A player in Sweden sees two different clocks on one screen. | Phone zone set to Europe/Stockholm. | Product decision: label the read time "(your time)", or show it in Beirut time. | Open (decision) |
| N9 | Info | 0124 push payload `p` | The recipient's own account id is in every push's data. It is not shown on the lock screen. It is needed to ignore another account's push (O7). | — | None. | Accepted |

## Automated checks run tonight

| Check | What it proves | Result |
|---|---|---|
| `__tests__/noCredentials.test.ts` | No PEM, service-account JSON, google-services, plist or .p8 tracked in Git; `.gitignore` covers them | pass |
| grep: `service_role`, `sk_live`, `-----BEGIN`, `AIza…`, literal JWTs, `client_secret`, `.p8` in `app lib components app.config.ts app.json eas.json config` | No credentials in the app sources. The only hit is the validator that refuses service-account files | clean |
| grep: `console.*` with token, session, phone, password, secret or jwt | No authentication material logged | clean |
| `lib/crash.ts` + `crash.test.ts` | Sentry: `sendDefaultPii: false`, no screenshots or view hierarchy, tracing off, events and breadcrumbs rebuilt from an allowlist | pass |
| `scripts/check-release-excludes.sh` (release bundles without `EXPO_PUBLIC_E2E`) | Test-only screens and data (e2e games, push diagnostics, probes) are absent from release bundles | runs in the release doctor |
| `deepLinkSafety.test.tsx` | Opening any route by link performs no write and starts no payment | pass |
| `session.tsx` `cacheOwnerChanged` → `queryClient.clear()` | Account A's cached data is gone before account B's first render (also the device check A-1) | pass |

**`EXPO_PUBLIC_*` variables in the bundle** (all public by design): Supabase URL and anon key, Sentry DSN, source commit, fee-payment switch, Apple-token-capture switch (off), deletion switch, payment dev server (localhost only, never used by a native build), E2E switch (absent from release builds).

## WS5: store privacy declarations, checked against the implementation

**Authoritative file:** `docs/m5/store-package.md` from app commit `869f94c0` (on `app/080-p0d`, `app/080-p0e`).

| Declared | Implementation tonight | Consistent |
|---|---|---|
| Device ID, **linked** (Apple §2, Play "Device or other IDs") | 0124 stores the installation id and Expo token with the account (`push_devices.profile_id`) once notifications are allowed. Crash reports carry a random installation id, not linked. | yes; `app.json` `NSPrivacyCollectedDataTypeDeviceID` linked = true |
| User ID, linked | the account id | yes |
| Phone, name, email (Apple sign-in), linked | profile, Apple identity | yes |
| Photos (optional profile picture), linked | in the binary. **Server-gated:** uploads paused (route 503) until activation is authorized | yes. Declared because activation needs no new build |
| Messages, other user content, customer support | chat, game notes, reports, feedback | yes |
| Purchase history | bookings with prices; online booking fee (test mode until real payments) | yes |
| Crash data, not linked | Sentry, scrubbed | yes |
| Coarse location, not linked | Sentry's IP-derived location. The Near me position stays on the phone (one fix, rounded, never sent) | yes |
| Financial info: no | the app never handles card or account numbers (the provider's page does) | yes |

**Not active in 0.8.0 and correctly not claimed as active:** push sending (server off until authorized); photo uploads (paused); real payments (test mode).

**Account deletion:** in the app (Profile → Delete account), it revokes sessions, removes the push registration (0124 trigger) and requests the server deletion. Device-side leftovers: see N6.

**The dependency that must not be lost (WS5):**
- **Exact source:** commit `869f94c0`.
- **File:** `docs/m5/store-package.md`.
- **Expected:** "Identifiers → Device ID | **Yes** … | **Yes** (corrected 7 Dec, 0.8.0)", plus the Play row "Device or other IDs … **Yes** (only if notifications are allowed; crash IDs always)".
- **Why:** 0.8.0's push registration links the installation id and push token to the account. Apple asks for one row per data type: linked if any use is linked.
- **Guard:** `privacyManifest.test.ts` fails on any tree whose document lacks it. `app.json` already declares it. The test is not relaxed.
- Main's #357 tree carries the older file. Main was asked on #357 to carry it into the integrated tree.
- The overlay used tonight checks out this file from the app branch, and `integrate-080.sh` records it (below).
