# 0.8.0 device acceptance: sessions A–E (Aux, 7 Dec, WS11)

This file reorganises `DEVICE-ACCEPTANCE-080-FINAL.md` into five sessions. The check IDs, steps, expected results and severities stay in that file; this file says **when** each session can run, **from which state**, and **what stops it**.

**Phones:**
- Galaxy A17: Device Alpha.
- iPhone 11: Device Bravo.
- Device Charlie for switching; Device Staff on the website.

**Severity:**
- S1 blocks the release;
- S2 must be fixed before the stores;
- S3 can ship with a note.

**Evidence:** `<id>-<phone>.png|mp4`, one per check. Nothing in this file has been run on a physical phone. Every result so far is local and synthetic.

| | A: booking and account safety | B: push | C: payment uncertainty | D: photos | E: remaining regression |
|---|---|---|---|---|---|
| Status | **ready once candidate 7 is built** | **blocked**: production FCM/APNs association, no sending authorized, server sending off | **blocked**: staging fixtures not authorized; Main's payment-state decision open | **blocked**: photo activation not authorized | ready with A |
| Time | 30–45 min | 30 min | 25 min | 15 min | 45 min |
| Build | candidate 7, staging profile (`app.matchslot.mobile.staging`), installed from EAS internal distribution | same, built after the staging Firebase file and APNs association are verified on the build | same | same | same |
| Starting state | `booking`, `cancellation`, `account-switching` loaded by Main after Paul's written authorization; or the manual setup in FINAL §"Phones…" | `notifications`, plus a server push sender enabled for staging only | `payment-uncertain`, `refund` (no manual route: needs a provider timeout) | `profile-photos` | `game-creation`, `join-requests`, `chat`, `payment` |

## Session A: mandatory booking and account safety (both phones, 30–45 min)

**Steps:** in order, 0-1…0-4, B-1…B-9, A-1…A-3 (A-3 on a spare account only).

**Expected:** as in FINAL. The key results:
- one booking per Reserve, even with airplane mode (B-5);
- the price-change dialog books nothing until accepted, and then at exactly the accepted amount (B-3, B-4);
- no other account's data during a switch, even briefly (A-1).

**Stop conditions (stop the session, report S1):**
- a second booking or a booking at an amount not shown;
- any data of another account;
- a crash;
- a booking shown as confirmed that Bookings or the website does not show.

**A failure blocks the release:** yes, every S1 in A.

## Session B: push, Android and iOS (30 min) — BLOCKED

Unblocked by:
1. production and staging FCM V1 association verified in Expo (staging is reported done by Paul; production is not associated);
2. APNs key `T4VCL5CQXQ` association verified on the staging bundle in Expo;
3. a build made after both;
4. Paul's authorization to send to the two test phones only.

**Steps:**
- N-5 (badge);
- N-6 (cold, warm and foreground for chat, join and booking);
- N-7 (signed-out account → Home, showing nothing);
- N-8 (permission denied);
- then PUSH-READINESS-080 §5 rows P-1…P-16.

**Stop conditions:**
- a push shows another account's content;
- a tap opens a screen the account cannot see, with its content;
- receiving a push marks anything read;
- a staging build receives a production push, or the reverse.

**A failure blocks the release:** S1 rows yes. Push itself can ship disabled server-side if B is not run: the app works without it, and the Bell and Messages counts remain.

## Session C: payment uncertainty and commercial safety (iPhone as Bravo, 25 min) — BLOCKED

Unblocked by:
1. Paul's authorization to load `payment-uncertain` and `refund` on staging (Main loads them, 06:00–20:00 Beirut);
2. **Main's decision** on the payment state (see #350, comment of 7 Dec evening). U-2's expected text depends on it:
   - with Main's #355 rules (no `my_payment_state`): reserving another court **is allowed**, and U-2 expects a normal hold;
   - with an authoritative payment state: U-2 expects "We're still confirming an earlier payment".

**Steps:** U-1…U-4, then F-3 and F-4 repeated on the uncertain booking. Expected:
- "Checking your earlier payment" with **Check only**, never Pay, after our own timeout while the hold is live (fixed in `app/080-p0d`);
- no automatic-refund wording;
- refund due and refund completed in words.

**Stop conditions:**
- a second Pay offered while an attempt is unresolved;
- "nothing was booked" when the server holds a booking;
- a refund shown as completed that the server does not record.

**A failure blocks the release:** yes.

## Session D: photos (15 min) — BLOCKED

Unblocked by Paul's authorization to activate photos on staging (Google Vision configuration per the photo runbook; not called by Aux).

**Steps:** P-1…P-3.

**Stop condition:** an outsider sees a photo (P-2).

**A failure blocks the release:** P-2 only. Photos can ship deactivated.

## Session E: remaining regression (both phones, 45 min)

**Steps:** F-1, F-2, F-5, F-6 (fee payment on the provider page in test mode), G-1…G-6, N-1…N-4, X-1, X-2.

**Stop conditions:**
- a charge outside test mode;
- a message sent twice;
- counts that cross between Bell and Messages.

**A failure blocks the release:** the S1 rows (F-*, G-1…G-3, N-1, N-2, N-3).
