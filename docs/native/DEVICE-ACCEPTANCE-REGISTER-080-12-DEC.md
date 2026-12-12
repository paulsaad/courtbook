# MatchSlot 0.8.0: physical-device acceptance register, 12 Dec (Aux)


## 13 Dec status (supersedes the build line and open items below where they differ)

| Item | Status | Evidence |
|---|---|---|
| Correction #448 | **Published** to staging | `31002d48` = `build/080-c9` (fast-forward from `b4a7498d`, 3 commits, `mobile/` only). OTA preflight #67, publication #68 (see `OTA-080-CORRECTION-PROCEDURE.md`) |
| EAS restrictions, push/payment variables | Preserved / absent | Paul's checks before publication; GitHub `eas` environment unchanged |
| Phones running the correction | **Yes**, both | Android 0.8.0 build 3 and iPhone 0.8.0 build 4, About screen **Code: Update** |
| D1 date rollover (real devices) | **OPEN, awaiting Paul's retest** | The correction is installed; the defect is not closed until Paul confirms D1–D4 (overnight background resume = D2, checked in the morning) |
| 0.8.0 fixtures | **Cleanup completed** | Staging database #355 retire, #356 verify, #358 remove, #359 zero-row verify (all success, workflow ref `e7209cba`). Removed: 5 accounts, 2 clubs, 16 bookings, 8 games |
| Unrelated data preserved | **PENDING Main's review** | The final census has 2 outstanding discrepancies under Main's investigation |
| 1.5 price change | BLOCKED for 0.8.0 → carried to 0.9.0 | Option (a) used the retired fixture club, so it is withdrawn. 0.9.0 sitting 2 covers it |
| 8.1–8.2 recovery | INCONCLUSIVE for 0.8.0 → carried to 0.9.0 | Deterministic DB-level suite plus a simple device procedure in 0.9.0 sitting 1 |
| DB PENDING rows | **Cannot be checked any more** | The bookings were removed with the fixtures. They remain screen-only evidence; nothing is upgraded to a database PASS |

**Do not sign in to any 0.8.0 fixture account: they no longer exist.**


Builds under test:
- Android #21, EAS `0455223e`;
- iOS #23 (run 48631115206).

Both are from `build/080-c9` `b4a7498d`, channel staging. On 12 Dec they ran the built-in code. Since 13 Dec they run the #448 OTA update (see the status above).

Phones: Galaxy A17 and iPhone 11. Guide: `DEVICE-ACCEPTANCE-CAMPAIGN-C8.md`, Stage 5, with the corrections below. Source:
Paul's report of 12 Dec.

**Status words:**
- **PASS**: Paul reported it as working.
- **PASS (group)**: reported as a group (e.g. "notification counters"), not row by row.
- **FAIL**: a confirmed defect.
- **BLOCKED**: could not be run.
- **INCONCLUSIVE**: run, but the condition under test was not shown to happen.
- **NOT REPORTED**: no result given; treat as not run.
- **DB PENDING**: Main's read-only database check after the sitting has not been received.

Nothing below is marked passed on the database side: **every "Database" check is DB PENDING** until Main reports.

| Row | What | Screen result | Database | Note |
|---|---|---|---|---|
| Stage 5 sign-in | Fixture accounts sign in on both phones | **PASS** | — | |
| 1.1 | Book at Device Desk Club, pay at club | NOT REPORTED separately | DB PENDING | likely done as part of 1.2; not counted |
| 1.2 | Double tap on Reserve | **PASS** | DB PENDING (1 booking, not 2) | |
| 1.5 | Price changed while the panel is open | **BLOCKED** | — | The staging website has no password sign-in for the synthetic staff account, so Staff could not change the price. See "Open items" |
| 1.6 | Device Fee Club | **PASS** on behaviour (no booking, no Pay button) | DB PENDING (no booking) | **Wording defect:** the app sent the player to the website, where online payment is also off. Fixed in p7 and on the 0.8.0 branch `fix/080-payment-wording` (WS4) |
| 2.1–2.2 | Same court, same time, two phones | **PASS**: Bravo booked; Alpha got "just taken" | DB PENDING (exactly 1 booking) | |
| 2.3 | Refresh both: the time is gone | NOT REPORTED | — | |
| 3.1, 3.3 | Account switching Alpha → Charlie → Alpha | **PASS** | — | |
| 3.2 | Messages and Bell show Charlie's own only | NOT REPORTED separately | — | |
| 4.1 | Cancel outside the cutoff | **PASS** | DB PENDING (`cancelled`) | |
| 4.2 | Booking inside the cutoff | **PASS against the corrected expectation** | DB PENDING | The guide wrongly expected "no Cancel". The approved behaviour allows cancellation before the start, with the late-cancellation warning and the club's refund rule (WS3, corrected below). Paul observed that behaviour |
| 4.3–4.4 | Club cancellation notice; live update | NOT REPORTED | — | |
| 5.1–5.7 | Bell and Messages counters | **PASS (group)** | — | reported as "notification counters"; row detail not reported |
| 6.1–6.2 | Post a game, request to join, accept, chat | **PASS** | DB PENDING | |
| 6.3–6.7 | Decline, full or private games, last-place race, linked game | NOT REPORTED | — | |
| 7.2 | Keyboard in chat | **PASS** | — | |
| 7.1, 7.3 | Older messages; offline send once | NOT REPORTED | — | |
| 8.1–8.2 | Interrupted reservation | **INCONCLUSIVE** | DB PENDING | A confirmed booking resulted, but the run did not show that the server's answer was actually lost. The recovery path was not shown to run. See "Open items" |
| 8.3 | Offline / network changes | **PASS**: no crashes | — | |
| Extra | Session kept after closing and reopening, both phones | **PASS** | — | |
| 9.1–9.4 | Profile, photo paused, foreign link, sign-out | NOT REPORTED | — | |
| 10.1–10.4 | Push and payments disabled | NOT REPORTED | DB PENDING (10.4) | |
| 11.1 | TalkBack / VoiceOver | **NOT DONE** (outstanding) | — | |
| 11.2 | Largest system font | **PASS**, both phones | — | |
| 11.3 | Weak network | NOT REPORTED | — | |
| **D1** | **Date rollover** (new) | **FAIL**, both phones: Courts showed "Today 11" on 12 Dec until the app was closed and reopened | — | **Release blocker for 0.8.0.** Fixed on `fix/080-date-rollover` and in p7 (WS1). Retest rows D1–D4 below |

## Corrections to the guides (WS3, WS4)

- **Cancellation inside the cutoff.** These rows expected "no Cancel / Call the club":
  - C8 4.2;
  - `DEVICE-SESSIONS-CORE-080.md` C2;
  - `DEVICE-ACCEPTANCE-080-FINAL.md` B-7;
  - `DEVICE-ACCEPTANCE.md` A2.

  That was wrong. The approved behaviour, which the app and `cancel_booking` implement, is:
  - **Cancel booking** is offered until the booking starts;
  - inside the cutoff, the text says "Less than N h before start", plus the club's refund rule:
    - pay-at-club: "Please tell the club", with a **Call club** button beside Cancel;
    - paid online: "no refund";
    - fee clubs: the court is free to cancel before the cutoff; the booking fee is not refunded.
  - After the start, the server refuses (`booking_started`).

  Corrected expectation for these rows: **"Cancel booking" is offered; the late-cancellation text names the club's rule; after confirming, the booking is cancelled under that rule."** The policy and the code are unchanged.
- **Device Fee Club (1.6).** Corrected expectation: "Online payment for this club isn't available at the moment. Book at
  the club's desk or contact the club." The button reads "Online payment not available" and is disabled. Nothing is booked. No mention of the website.
- **Finding, not changed:** the booking screen keeps showing **Cancel booking** after the start, until the end. Tapping it
  is refused by the server (`booking_started`), so nothing is cancelled. Proposed for a later correction: show Cancel only
  before the start, matching the server. Not changed now: it is outside this round's corrections and harmless.

## Retest rows after the date correction (only once an update or build is authorized)

| Row | Do | Expected |
|---|---|---|
| D1 | Leave Courts open on the screen across midnight (Beirut) | Within a minute: "Today" is the new date; a past day is no longer offered |
| D2 | Leave the app in the background overnight; open it in the morning | Courts, Home and Find a game show the new "Today" at once, without closing the app |
| D3 | Before midnight, choose a day 3 days ahead on Courts; cross midnight | The chosen day stays selected |
| D4 | Post a game: choose today and a time late in the evening; cross midnight | The day moves to the new today and the time is cleared (choose again) |

## Open items (each needs someone other than Aux)

1. **DB PENDING:** Main's read-only checks for 1.2, 1.6, 2.2, 4.1, 4.2, 6.1–6.2, 8.1–8.2 and 10.4.
2. **1.5 price change (BLOCKED):** needs a way for Staff to change a price on staging. Options, Paul to choose:
   - (a) Main's reviewed staging fixture step changes the Device Desk Club price at a given moment (a staging write: needs authorization);
   - (b) Paul's own real staff account signs in to the staging website by email code;
   - (c) accept the automated evidence (server authority SA-1–SA-7) for 0.8.0 and retest on 0.9.0.
3. **8.1–8.2 conclusive recovery:** airplane mode at the right instant is hard to time by hand. A deterministic way is
   proposed for the next sitting: on staging, Main briefly blocks the response path (not the request) for the fixture
   account, or a staging-only test hook delays the answer. Each needs review and authorization. Until then: INCONCLUSIVE, with
   automated evidence (`recoveryFailClosed`, R1–R10) carrying the claim.
4. **11.1 accessibility:** TalkBack and VoiceOver on the listed screens.
5. **Date rollover D1–D4:** after the correction reaches the phones.
