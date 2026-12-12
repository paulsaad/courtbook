# 0.8.0 core device acceptance: one sitting, Galaxy A17 and iPhone 11 (Aux, final 8 Dec afternoon)

> **13 Dec: the 0.8.0 fixture accounts and clubs no longer exist.** They were removed by Staging database runs
> #355, #356, #358 and #359: 5 accounts, 2 clubs, 16 bookings and 8 games. Do not sign in to any of them. Any step
> below that needs a fixture account is historical. The current 0.8.0 status is in `DEVICE-ACCEPTANCE-REGISTER-080-12-DEC.md` (§ 13 Dec status).


> **Superseded for candidate 8 by `DEVICE-ACCEPTANCE-CAMPAIGN-C8.md` (9 Dec):** fixture email accounts instead of phones, the 13-step authorization sequence, Stage 3 B1–B7 with the doors open, and new sessions (concurrent booking, notifications/messages, matchmaking full/private/last place/linked, payments disabled, profile and security). Kept for the record.

**Scope:** push OFF, in-app payment OFF, photos paused. Push, real-payment and photo tests are separate sessions and are not part of this sitting. Rows are only those where a physical phone adds assurance. Everything else is already proven by automated tests (listed at the end), so Paul is not asked to repeat it.

Nothing here has been run on a physical phone yet.

## Prerequisites (each needs Paul's go; none is done)

| # | What | Who | Done when |
|---|---|---|---|
| P1 | Candidate 7 cut: `cand/080-app-7` `4cc1d65a` (tree `ac1e9651`, mobile tree `5aa03c30`) from `app/080-p0j` `fb4794c5` with Main's #374 `6c7e7190` (contract `2aaac88a`) | Aux, on Paul's word | DONE 8 Dec — manifest `docs/native/release/manifest-080-c7.json` |
| P2 | EAS **staging** build of candidate 7, both platforms, internal distribution. **App version 0.8.0**, build number as EAS assigns. No OTA. | Paul | install links |
| P3 | Staging database at #374's 0123–0135 (0135 `6dde2a6eceffd4bf`), `push_delivery` **off** (0135 default; registration refused while off), the legacy door switched per Main | Main | Main's postcheck PASS |
| P4 | The fixture request below, loaded 06:00–20:00 Beirut, right before the sitting | Main | the loader prints "verified" |
| P5 | Neither `EXPO_PUBLIC_PUSH` nor `EXPO_PUBLIC_FEE_PAYMENTS` is set in the EAS project's environment variables (expo.dev → courtbook → Environment variables) | Paul | screenshot |

**Accounts:**
- Alpha `+96171990001` on the A17.
- Bravo `+96171990002` on the iPhone.
- Charlie `+96171990003` for switching.
- Staff `+96171990009` on the website (laptop).

**Evidence:**
- one screenshot or 10-second recording per row, named `<row>-<A17|iP>`, in one shared folder;
- Main reads the **expected database result** with a read-only query after the sitting (the "Database" column).

**One-line request for Main (starting states):** "Load `booking cancellation account-switching game-creation join-requests chat` on staging (0123–0135, push_delivery off) for Alpha/Bravo/Charlie/Staff, 06:00–20:00 Beirut, right before Paul's sitting; reply 'verified'." Paul configures nothing during the sitting.

**How to read the last column:** **yes** = release-blocking: stop that section, send the evidence, carry on with the next section. **no (S2)** = usability: note it with a screenshot and continue.

**Stop at once** and send the evidence if any of these appears:
- two bookings for one tap;
- an amount you were not shown;
- anything of another account;
- a Pay button in the app;
- a notification permission question;
- a crash.

## The sequence (about 80 minutes; priority order)

| Row | Phone / account | Start state | Do exactly this | Screen should show | Database (Main checks) | Blocks release? |
|---|---|---|---|---|---|---|
| **1. Booking safety** | | | | | | |
| S1 | A17 / Alpha | `booking` | Install, open, sign in. Courts → a pay-at-club club → a free time → Reserve | Panel: date, start–end, court, "$X, pay at the club"; then "Booked" | exactly 1 new `confirmed` booking for that court and time, at the price shown | **yes** |
| S2 | A17 / Alpha | — | Tap Reserve twice quickly on another free time | Booked once | 1 booking, not 2 | **yes** |
| S3 | both / Alpha (iPhone signed in as Alpha too) | — | Staff changes that court's price on the website; Alpha taps Reserve on the A17 | "The price has changed" with the new amount; nothing booked until Accept | no booking until Accept; then 1 at the new price | **yes** |
| **2. Reservation recovery** | | | | | | |
| R1 | A17 + iPhone / Alpha | — | A17: Reserve → airplane mode **at once** → wait 10 s → airplane off. iPhone at the same time: Bookings → pull | Both end with **one** booking; the A17 says "couldn't confirm", then shows it; never "nothing was booked" while it exists | 1 booking for that time | **yes** |
| R2 | A17 / Alpha | — | Reserve → airplane mode → **force-close the app** → airplane off → reopen | The booking is found and shown once | 1 booking | **yes** |
| **3. Account isolation** | | | | | | |
| I1 | A17 | `account-switching` | Sign out Alpha, sign in Charlie **while Courts and Bookings are loading** | Only Charlie's one booking; nothing of Alpha's, even briefly | — | **yes** |
| I2 | A17 | — | During R1's 10 s, sign out and sign in Charlie | Charlie sees nothing of Alpha's; Alpha's booking is back when Alpha signs in | Alpha's booking intact | **yes** |
| I3 | A17 | — | Back to Alpha | Alpha's data back, Charlie's gone | — | **yes** |
| **4. Cancellation** | | | | | | |
| C1 | A17 / Alpha | `cancellation` | Cancel the booking 3 days ahead | Asked first, then Cancelled; the time is free again on Courts | that booking `cancelled`; the slot free | **yes** |
| C2 | A17 / Alpha | `cancellation` | Open the booking inside the cut-off | **Corrected 12 Dec (WS3):** "Cancel booking" is offered, with "Less than N h before start. Please tell the club" and a Call club button (was wrongly: "no Cancel") | unchanged until cancelled | no (S2) |
| C3 | A17 / Alpha | `cancellation` | Bell → the club-cancelled notice | Opens **the booking**, status cancelled by the club | — | **yes** |
| **5. Push genuinely off** | | | | | | |
| PO1 | both | fresh install | During S1 and C1, watch for a permission question | **None**, ever | no `push_devices` row for Alpha or Bravo | **yes** |
| PO2 | both | — | Profile | No "Notifications" row; Bell and Messages work | — | no (S2) |
| PO3 | A17 | — | Settings → Apps → MatchSlot Staging → Notifications | Not allowed / never asked | — | **yes** |
| PO4 | iPhone | — | Settings → MatchSlot Staging | No "Notifications" entry | — | **yes** |
| **6. Matchmaking** | | | | | | |
| G1 | A17 / Alpha → iPhone / Bravo | `game-creation`, `join-requests` | Alpha: the booking → Find players → post. Bravo: Find a game → Join | Bravo's request appears for Alpha; Alpha accepts; Bravo sees accepted | 1 `match_players` row for Bravo, accepted | **yes** |
| G2 | both | — | Both tap Join on the last place at the same moment | One gets it; the other sees "just filled up" | exactly one accepted | **yes** |
| **7. Chat** | | | | | | |
| H1 | both | `chat` | Chat with 24 messages: scroll to the top, then open the keyboard | Older messages load; no jump; the newest stays above the keyboard | — | no (S2) |
| H2 | A17 | — | Airplane mode, send, reconnect | The message sent **once** | 1 row | **yes** |
| H3 | both | — | Bravo sends while Alpha has the chat open; then Alpha goes back | Unread count on the Bell and Messages correct; reading clears Messages, never the Bell | — | **yes** |
| **8. Usability** | | | | | | |
| U1 | both | — | TalkBack (A17), VoiceOver (iPhone): Home, Courts, club panel, price dialog, game, chat | Every control named; order follows the screen | — | no (S2) |
| U2 | A17 | — | Mobile data at 3G (or a weak spot): Courts, a club, Bookings, a chat | "Checked … ago" or "Couldn't refresh"; never a blank list without a message | — | no (S2) |
| U3 | both | — | Largest system font: Courts and a club page | Nothing cut off; Reserve visible | — | no (S2) |

**Blocks release:** every row marked **yes**.

## Not repeated on phones (proven automatically, `docs/native/evidence/`)
- Price acceptance, tampered quotes, ownership, amounts, payable state: authority SA-1 to SA-7.
- Payment recovery: R1–R10.
- Two-phone payment races: R3–R7.
- Stress: 3 seeds, about 8,000 invariant checks each.
- Overlap and double booking: the overlap control is caught.
- Push-off on the server: PO-a to PO-e. Push-off in the app: `pushOff`, 17 tests.
- Release-bundle exclusions.

## Consolidated fixture request for Main (do not load without Paul's written authorization)

- **Load:** `bash mobile/e2e/device-states/load.sh <staging stage> booking cancellation account-switching game-creation join-requests chat`
  - It is the same SQL that `selftest.sh` verifies locally (19/19 at 080j and 080q).
- **Not loaded:** `payment`, `payment-uncertain`, `same-payment`, `refund`, `notifications`, `profile-photos`. These are the gated sessions.
- **Window:** 06:00–20:00 Beirut, immediately before the sitting.
- **Afterwards:** remove every `de…` row.
- **Prerequisite:** the staging database at 0123–0135, with `push_delivery` = off. The fixtures book through `reserve_quoted`, as the app does, and run the legacy-door switch only on a local disposable database, never on staging.
