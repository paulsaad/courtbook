# 0.8.0 device acceptance: sessions A–E (Aux; revised overnight 7→8 Dec, WS19)

> **13 Dec: the 0.8.0 fixture accounts and clubs no longer exist.** They were removed by Staging database runs
> #355, #356, #358 and #359: 5 accounts, 2 clubs, 16 bookings and 8 games. Do not sign in to any of them. Any step
> below that needs a fixture account is historical. The current 0.8.0 status is in `DEVICE-ACCEPTANCE-REGISTER-080-12-DEC.md` (§ 13 Dec status).


This file says **when** each session can run, **from which state**, **which build**, and **what stops it**. Check IDs from `DEVICE-ACCEPTANCE-080-FINAL.md` keep their steps there; new checks are written out here in full.

**Phones and accounts:**
- Galaxy A17 = Device Alpha `+96171990001`;
- iPhone 11 = Device Bravo `+96171990002`;
- Device Charlie `+96171990003` for switching;
- Device Staff `+96171990009` on the website.

**Severity:** S1 blocks the release; S2 before the stores; S3 can ship with a note.

**Evidence:** one screenshot or 10-second recording per check, named `<id>-<phone>.png|mp4`.

**Nothing in this file has been run on a physical phone.**

**Build for every session:** candidate 7, staging profile (`app.matchslot.mobile.staging`), installed from EAS internal distribution. It does not exist yet: candidate 7 and the EAS build both need authorization.

**Backend for every session:** staging with Main's 0123–0133 applied, and 0133's switch run (legacy booking closed). Neither is done yet.

| | A: booking and account safety | B: push | C: financial uncertainty | D: photos | E: remaining regression |
|---|---|---|---|---|---|
| Status | ready once build and backend exist | **blocked** (production associations; build; sending not authorized; server sending off; Android notification icon not chosen) | **blocked** (staging fixtures not authorized) | **blocked** (billing protection, keyless access and activation, all Main's) | ready with A |
| Time | 45 min | 30 min per platform | 30 min | 15 min | 45 min |
| Starting state (Main loads, 06:00–20:00 Beirut, after Paul's written authorization) | `booking`, `cancellation`, `account-switching` | `notifications` | the C set below | `profile-photos` | `game-creation`, `join-requests`, `chat`, `payment` |

## Session A: booking and account safety (both phones, 45 min)

Run first, in this order: 0-1…0-4, B-1…B-9, A-1…A-3 (A-3 on a spare account only), then the overnight additions:

| ID | Phone | Exact actions | Expected | Evidence | Sev |
|---|---|---|---|---|---|
| A-R1 | A17 (Alpha) + iPhone (Alpha too, signed in as Alpha) | A17: pick a free court/time → Reserve → airplane mode **immediately** → wait 10 s → airplane off. iPhone, at the same moment: open Bookings and pull to refresh | Both phones end with **one** booking for that time; neither shows "nothing was booked" while it exists; the A17 shows "couldn't confirm", then the booking | recording of both phones; screenshot of Bookings on each | S1 |
| A-R2 | A17 | At a **fee** club: Reserve → airplane mode before the answer → wait **11 minutes** (past the 10-minute hold) → airplane off | The app finds the booking as **expired / released**; it does not open payment and does not say "booked" | screenshot | S1 |
| A-R3 | A17 + iPhone (Alpha) | Hold a fee booking on the A17 → open its payment screen on **both** phones → tap Pay on both within 2 s | **One** payment page (both show the same page or "Payment in progress"); never two pages | recording | S1 |
| A-R4 | iPhone (Alpha) | After A-R3: the A17 pays; the iPhone still shows the old "Pay" screen → tap Pay there | No second page; it says paid / "Court booked" after Check | screenshot | S1 |
| A-R5 | A17 | Profile → Sign out while the A17 is still recovering a reservation (as A-R1, sign out during the 10 s) → sign in as Charlie | Charlie sees nothing of Alpha's; Alpha's booking is still there when Alpha signs in again | screenshots | S1 |

**Stop conditions:**
- two bookings for one tap;
- a booking at an amount not shown;
- another account's data;
- two payment pages for one booking;
- a crash.

**A failure blocks the release:** every S1 in A.

## Session B: push (Android and iOS separately, 30 min each). BLOCKED

**Unblocked by:**
1. the Android notification icon chosen (A, B or C) and built in;
2. the authorized staging build: iOS per the checklist S1–S7 in `STORE-IOS-READINESS-080-OVERNIGHT.md`; Android with the staging Firebase file in EAS (reported done by Paul);
3. Main's push sender enabled on staging only;
4. Paul's authorization to send to the two test phones only.

**Android (A17):** N-5, N-6, N-7, N-8, then P-1…P-16 (`PUSH-READINESS-080.md` §5). Also:
- the status-bar icon is the chosen silhouette, not a white square;
- the drawer shows "MatchSlot" and one of the four generic sentences, and nothing else.

**iOS (iPhone 11):** the same, plus:
- the device registers (`push_devices.platform = ios`);
- background, terminated and foreground delivery;
- the badge number equals Bell + Messages.

**Stop conditions:**
- any lock-screen text beyond "MatchSlot" plus a generic sentence;
- a tap that shows another account's content;
- receiving marks anything read;
- a staging push on a live install, or the reverse.

**A failure blocks the release:** the S1 rows. Push can ship turned off on the server if B cannot run.

## Session C: financial uncertainty (iPhone, 30 min). BLOCKED

**Unblocked by:**
1. Paul's authorization for Main to load the states below on staging;
2. Main's 0132 applied on staging, with 0133's switch run.

**Accounts:** Bravo (C-3, C-6) and Charlie (C-2, C-4, C-5, C-7). Main's rule P is per player, so each account carries at most one unresolved payment.

| ID | Account / state | Exact actions | Expected | Sev |
|---|---|---|---|---|
| C-1 | Alpha, state `payment` | Open the held fee booking → Pay → on the provider page, **close it without paying** → back in the app tap Pay again | "Payment in progress"; Continue opens the **same** page; never a second page | S1 |
| C-2 | Charlie, state `same-payment` (attempt 1 ended by CourtBook's timeout, hold live 30 min) | Open its payment screen; force-close the app; reopen; then delete and reinstall the app, sign in, open it again | Every time: "Checking your earlier payment", **Check only**, never Pay (the state is the server's) | S1 |
| C-3 | Bravo, state `payment-uncertain` (the same, hold ended) | Open it | "Hold ended, payment not confirmed yet": the court was released; Check; no Pay; no automatic-refund wording | S1 |
| C-4 | Charlie, after C-2 | Reserve at the **fee** club | "We're still confirming an earlier payment"; nothing held | S1 |
| C-5 | Charlie, after C-2 | Reserve at the **pay-at-club** club | Booked normally (pay-at-club is never blocked) | S1 |
| C-6 | Bravo, C-3's booking; Main records the provider's late success for its attempt while Bravo watches (one service call, below) | Check payment | "Booking not confirmed, refund due"; the booking is **not** revived; no "refunded" until recorded | S1 |
| C-7 | Charlie, state `refund` | Open both bookings | one "refund due", one "refunded", in words | S1 |
| C-8 | Alpha + Alpha on the iPhone (manual) | Two-device recovery as A-R1, at the **fee** club | one booking; at most one payment page | S1 |
| C-9 | Alpha (manual) | Reserve at the fee club, then airplane mode, wait past the hold (11 min), reconnect | found as released; no payment screen; never "booked" | S1 |

**Stop conditions:**
- Pay offered while an attempt is unresolved;
- "nothing was booked" while the server holds it;
- a refund shown as completed that the server does not record.

**A failure blocks the release:** yes, all rows.

## Session D: profile photos. BLOCKED

Blocked until Main completes billing protection and keyless access, and Paul authorizes activation. Steps: P-1…P-3. **Blocks the release:** P-2 only (an outsider sees a photo). Photos can ship paused.

## Session E: remaining regression (both phones, 45 min)

- F-1, F-2, F-5, F-6;
- G-1…G-6;
- N-1…N-4;
- X-1, X-2 (TalkBack, VoiceOver);
- a **slow-network pass:** Courts, a club page and Bookings on the A17 with mobile data set to 3G (Developer options → network type, or a weak signal). Expected: no duplicate bookings or messages; a "Checked … ago" or "Times as of" line while reading; never a blank list without a message.

**A failure blocks the release:** the S1 rows (F-*, G-1…G-3, N-1…N-3).

## One consolidated staging-fixture request for Main (do not load without Paul's written authorization)

**Load window:** 06:00–20:00 Beirut, immediately before sessions A and C. Remove every `de…` row afterwards.

**Load:** `bash mobile/e2e/device-states/load.sh <stage> booking cancellation account-switching payment payment-uncertain refund same-payment` (the staging variant of the loader, Main's). This is the same SQL that `selftest.sh` verifies locally at stage `080i8`.

**Prerequisites on staging:** 0123–0133 applied, and 0133's switch run. The fixtures book through `reserve_quoted`, as the 0.8.0 app does. They run the switch themselves **only** on the local disposable database, never on staging.

| State | Account | Contents |
|---|---|---|
| `booking`, `cancellation`, `account-switching` | Alpha, Charlie | as before (session A) |
| `payment` | Alpha | a fee hold, $2 fee, no attempt (C-1, F-1) |
| `payment-uncertain` | Bravo | attempt ended by CourtBook's timeout, then the hold ended (C-3) |
| `same-payment` | Charlie | attempt ended by CourtBook's timeout, hold live 30 min (C-2, C-4, C-5) |
| `refund` | Charlie | one refund due, one refunded (C-7) |

**During C-6 only:** one service call,
`record_attempt_result(<payment-uncertain's attempt>, 'succeeded', '<test ref>', 2.00, 'USD')`.
It is simulated provider evidence on staging, test mode: it records the charge as owed back. No real money moves.
