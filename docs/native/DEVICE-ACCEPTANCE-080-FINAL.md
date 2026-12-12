# MatchSlot 0.8.0: final physical-device acceptance sequence (Galaxy A17 + iPhone 11)

> **13 Dec: the 0.8.0 fixture accounts and clubs no longer exist.** They were removed by Staging database runs
> #355, #356, #358 and #359: 5 accounts, 2 clubs, 16 bookings and 8 games. Do not sign in to any of them. Any step
> below that needs a fixture account is historical. The current 0.8.0 status is in `DEVICE-ACCEPTANCE-REGISTER-080-12-DEC.md` (§ 13 Dec status).


Aux, 7 Dec 2026, prepared for candidate 7. **Nothing here has been run.** The sequence needs four authorizations from Paul:
- builds of candidate 7;
- staging at Main's final backend (0123–0130 plus the payment-state migration);
- loading the synthetic starting states on staging;
- push configured on staging (session P only).

The automated suites already cover everything that can run without a phone; their results are in `mobile/e2e/release/integrate-080.sh`. **This list contains only what a phone must show.** It consolidates `DEVICE-ACCEPTANCE.md` (levels 1–3) with the 0.8.0 additions: quoted prices, payment uncertainty, the frozen Courts listing, photo states and push.

## Phones, accounts and starting states

| Phone | Account | Role in the sequence |
|---|---|---|
| Galaxy A17 (One UI, edge-to-edge) | Device Alpha `+96171990001` | organiser, payer |
| iPhone 11 (iOS) | Device Bravo `+96171990002` | player, joiner |
| either | Device Charlie `+96171990003` | account switching |
| website (desk) | Device Staff `+96171990009` | club actions |

Starting states come from `mobile/e2e/device-states/`: the same SQL that is verified locally (selftest 18/18, app-check 4/4).
- Loading them on **staging** is a separate step: **Main** runs it, after Paul's **written authorization**, between 06:00 and 20:00 Beirut time.
- Load **just before** each session; holds are lengthened to 30 minutes.
- Afterwards, Main removes every `de…` row.
- Without that authorization, each session's "manual setup" column says how to reach the same state by hand.

| Session | States to load | Manual setup if not loaded |
|---|---|---|
| B (booking and price) | `booking`, `cancellation` | book 3 times as Alpha; Staff cancels one from the website calendar |
| F (fee payment) | `payment` | Alpha reserves at the fee club |
| U (payment uncertainty) | `payment-uncertain`, `refund` | cannot be reached by hand (needs a provider timeout); **blocked** without the states |
| G (games, chat) | `game-creation`, `join-requests`, `chat` | Alpha books and posts an approval game; Bravo and Charlie ask; 24 messages by hand |
| N (notifications, push) | `notifications` | Bravo books, Staff cancels, Alpha accepts Bravo, Alpha sends one message |
| A (accounts) | `account-switching` | Charlie books one court |
| P (photos) | `profile-photos` (only if photos are activated on staging) | **blocked** until activation is authorized |

Severity:
- **S1** blocks release (money, booking safety, privacy, a crash);
- **S2** must be fixed before the stores;
- **S3** can ship with a note.

Evidence for each check: a screenshot, or a 10-second recording for timing, keyboard and push checks, named `<id>-<phone>.png|mp4`.

## Sequence (one sitting: about 2 h 30 for both phones; sessions in this order)

### Session 0: install and smoke (both phones, about 15 min)

| ID | Phone | Check | Expected | Sev |
|---|---|---|---|---|
| 0-1 | both | install candidate 7, open | splash, then Home, no crash; STAGING mark in the header, covering nothing | S1 |
| 0-2 | both | sign in (Alpha on A17, Bravo on iPhone) | name on Home; Bell and Messages in the header row | S1 |
| 0-3 | both | Courts | the list fills (frozen listing), the first three times per club, "+N more" | S2 |
| 0-4 | both | largest system font, then Courts and a club page | nothing cut off; Reserve stays visible | S2 |

### Session B: booking and price acceptance (A17 as Alpha; Staff on the website)

| ID | Check | Expected | Sev |
|---|---|---|---|
| B-1 | Bookings (state `booking`) | upcoming, the one in about 3 h, past and cancelled bookings, each once, correct times | S1 |
| B-2 | Desk club → time → court → Reserve | panel: date, start–end, court, "$X, pay at the club"; booked once | S1 |
| B-3 | **Price change while the page is open:** Staff edits the court's price on the website, then Alpha taps Reserve | dialog "The price has changed" with the full breakdown (court, where paid, total, "Nothing has been booked yet"); **Not now** books nothing (check Bookings); **Accept $X and reserve** books at exactly $X | S1 |
| B-4 | Staff edits the price again while the dialog is open, then Alpha taps Accept | asked again with the newest amount; nothing booked until accepted | S1 |
| B-5 | Airplane mode right after tapping Reserve, then reconnect | "couldn't confirm" until checked; then exactly one booking or none, never two | S1 |
| B-6 | Cancel the booking 3 days ahead (state `cancellation`) | asked first, then Cancelled; the time is free again | S1 |
| B-7 | The booking inside the cutoff | **Corrected 12 Dec (WS3):** "Cancel booking" is offered, with the late-cancellation text and the club's rule (pay-at-club: Call club beside it). Was wrongly: "Call club", no Cancel | S2 |
| B-8 | The booking the club cancelled: tap its Bell notice | opens **the booking**, status cancelled by the club | S1 |
| B-9 | Change the date while times are loading, then tap a time | never books the old day | S1 |

### Session F: fee payment on the provider page (A17 as Alpha, state `payment`)

| ID | Check | Expected | Sev |
|---|---|---|---|
| F-1 | Open the held booking → Pay | terms: $2.00 now, the court at the club, the refund rules; the provider page opens in the system browser | S1 |
| F-2 | Pay on the page, return to the app by the page's own return | "Court booked"; Bookings shows it once, "fee paid" | S1 |
| F-3 | (new hold) close the provider page with the OS back gesture or swipe, without paying | "Payment in progress"; **no** second Pay button; Check payment works | S1 |
| F-4 | (new hold) kill the app on the provider page, pay, reopen the app | the payment is found; Check confirms; no second charge | S1 |
| F-5 | deep link back to the app (`payment-return`) on both platforms | the app opens on the right screen, signed in as the same account | S1 |
| F-6 | iPhone repeat of F-1–F-3 as Bravo (manual hold) | same results | S1 |

### Session U: payment uncertainty (iPhone as Bravo, states `payment-uncertain`, `refund`)

| ID | Check | Expected | Sev |
|---|---|---|---|
| U-1 | Open the uncertain booking | "Hold ended, payment not confirmed yet": the court was released, we are waiting for the provider, don't pay again; **no** automatic-refund wording | S1 |
| U-2 | Try to reserve at the fee club | "We're still confirming an earlier payment"; nothing is held; "Check that payment" opens it | S1 |
| U-3 | Switch to Charlie (state `refund`): open both bookings | one "refund due", one "refunded", in words, not colour alone | S1 |
| U-4 | Offline, then tap Reserve at the fee club | "We couldn't check your earlier payments…"; nothing started | S1 |

### Session G: games and chat (A17 Alpha, iPhone Bravo; states `game-creation`, `join-requests`, `chat`)

| ID | Check | Expected | Sev |
|---|---|---|---|
| G-1 | Alpha: the booking → Find players → post | the game appears in Find a game on the iPhone | S1 |
| G-2 | Alpha: the approval game shows the two requests at the top; accept Bravo | Bravo is told; the place count is right | S1 |
| G-3 | Both tap Join on the last place at the same moment (two phones) | one gets it; the other sees "just filled up" | S1 |
| G-4 | Chat with 24 messages: scroll to the top, then open the keyboard | older messages load; the list does not jump; the newest stays above the composer (A17 edge-to-edge, iPhone home indicator) | S2 |
| G-5 | Airplane mode, send, reconnect, resend | one message | S2 |
| G-6 | Tap a message → Report / Block; unblock in Profile | as on the automated journeys; "Report sent" only on success | S2 |

### Session N: counts, notifications, push (iPhone as Bravo, state `notifications`; push only if configured)

| ID | Check | Expected | Sev |
|---|---|---|---|
| N-1 | Bell count and Messages count | independent; reading chat leaves the Bell unchanged | S1 |
| N-2 | Tap the booking-confirmed notice; then the club-cancellation notice | each opens **the booking** (also for a booking tied to a game) | S1 |
| N-3 | Tap the join-accepted notice | opens **the game** | S1 |
| N-4 | Open Activity and close it at once | nothing is marked read that was not shown | S2 |
| N-5 | App icon badge (One UI, iOS) | Bell + Messages | S2 |
| N-6 (push) | Cold start, warm start and foreground: a message push, a join push, a booking push | open the chat, the game and the booking respectively | S1 |
| N-7 (push) | Push for an account that has signed out | opens Home, shows nothing of it | S1 |
| N-8 | Deny notifications in the phone's settings | the Notifications screen says so and offers "Open settings" | S2 |

### Session A: accounts (A17; state `account-switching`)

| ID | Check | Expected | Sev |
|---|---|---|---|
| A-1 | Sign out Alpha, sign in Charlie **while Courts and Bookings are loading** | only Charlie's one booking; no Alpha data, counts or chat, even briefly | S1 |
| A-2 | Back to Alpha | Alpha's data back; Charlie's gone | S1 |
| A-3 | Delete account (a **spare** account only, never a real one) | "Deleting…", then signed out | S1 |

### Session P: profile photos (only if activation is authorized on staging; state `profile-photos`)

| ID | Check | Expected | Sev |
|---|---|---|---|
| P-1 | Alpha (published), Bravo (waiting), Charlie (declined): each sees their own state | published / "Waiting for approval" / declined, in words | S2 |
| P-2 | Bravo in a game with Alpha | sees Alpha's photo; an outsider sees initials | S1 (privacy) |
| P-3 | iPhone 11 picker: seconds from tap to preview; compare with the A17 | recorded (evidence for F25) | S3 |

### Session X: screen readers (both phones, about 20 min)

| ID | Check | Expected | Sev |
|---|---|---|---|
| X-1 | TalkBack (A17), VoiceOver (iPhone): Home, Courts, club panel, the price-change dialog, Pay, game, chat | every control is named; order follows the screen; dialog focus lands on its title | S2 |
| X-2 | Time tiles | "selected" / "not free" spoken | S2 |

## Reporting

- One line per failed ID: phone, ID, what was seen, evidence file. Anything not listed is assumed passed.
- An S1 failure stops the release; Aux and Main fix it, then that session is repeated in full.
- A session that cannot run is reported **BLOCKED**, with its reason (no authorization, push not configured, photos off), never as passed.
