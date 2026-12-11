# MatchSlot 0.8.0 candidate 9: device acceptance guide (Aux, 10 Dec)

**Builds under test.** Android #21 (version code 3) and iOS #23 (build number 4), both built from `build/080-c9`
`b4a7498df46df0557fe6e8f8bc06a185ef26690d` = frozen candidate 9 `56e79127` + the staging-stage record line + a test-only
fix. App code is exactly candidate 9's (native fingerprint `f9a193d7…`). Staging database at 0135. Push and in-app
payments are off.

**Phones.** Galaxy A17 = **A17**. iPhone 11 = **iP**. A laptop browser for the website (staff calendar).

This replaces `DEVICE-ACCEPTANCE-CAMPAIGN-C8.md` for candidate 9. Rows B1–B7 and L1–L4 are the approved ones, unchanged.
Fixture identities and scenario names are those of `dfx-080-c9.1` (`fx/080-device-fixtures-c9` `2af15931`, pinned in
Main's #394), loaded by Main's staging workflow only after Paul's phrase. **Nothing in this guide is authorized by
itself; each stage says what it needs first.**

## How to record

- **Evidence:** one screenshot per row (or a recording of 10 s or less where the row says "record"), named
  `<row>-A17` / `<row>-iP` (for example `S3.2-iP`), all in one shared folder. A failed row always needs evidence.
- **Database column:** Main checks it afterwards with a read-only query; Paul does not need to look.
- **Stop at once** (send the evidence and wait) on any of: two bookings from one tap; an amount you were not shown; anything
  belonging to another account; a Pay button; a notification-permission question; the "connection blocked" screen;
  a crash. **"Blocks"** rows are release-blocking: stop that session, send the evidence, go on to the next session.
- **Test tools.** Profile → *Test tools (test builds only)* → *Reservation faults*: Off / Answer lost / Request lost.
  Accepted for staging acceptance only (Paul, 10 Dec). Closing the app always turns it back to Off.

## Order and who does what

| # | Step | Needs first | Who |
|---|---|---|---|
| 1 | Stage 1 install check | — | Paul |
| 2 | Stage 2 basic rows B1–B7 (legacy doors **open**, own tester account) | 1 | Paul |
| 3 | S1 authorization: phrase `close the legacy booking doors on staging` | 2 all pass | Paul |
| 4 | Stage 3 legacy closure L1–L4 | 3; Main runs `legacy_switch_close` | Main, then Paul |
| 5 | Fixture load authorization: `load device fixtures on staging`, evidence = the **fixture commit** `2af15931f593f79720d3358810aa8d707ce14002` (`dfx-080-c9.1`). This is NOT the app's build commit (`b4a7498d…`) nor candidate 9 (`56e79127…`). | 4 | Paul |
| 6 | Stage 4 fixture sessions S1–S14 (start within 30 min of "load: done") | 5 | Paul |
| 7 | Cleanup: retire, wait ≥ 65 min, remove (each with its phrase) | 6 | Main after Paul's phrases |

## Stage 1: the installed apps (no account needed)

| Row | Phone | Do | Expected screen | Fail if |
|---|---|---|---|---|
| I1 | A17, iP | Open MatchSlot Staging → Profile → About this app | Version **0.8.0**, Runtime **0.8.0**, Channel **staging**, Code **Built-in** | anything else |
| I2 | A17, iP | Look at the app icon and the splash on opening | the approved staging artwork, as on 0.7.0 staging | another icon or the CourtBook name |

## Stage 2: basic checks B1–B7, legacy doors OPEN (approved rows, unchanged)

**Start:** your own tester account `paul.tester@courtbook.test`, the ordinary demo club; no fixtures. **Phone:** A17,
then B1–B2 again on the iP. **Evidence:** a screenshot per row. **Database (Main):** B4 one confirmed booking at the
shown price; B6 cancelled; B7 a game created then cancelled.

| Row | Do | Expected | Stop if |
|---|---|---|---|
| B1 | Open the app, sign in as `paul.tester@courtbook.test` | Home opens; About shows 0.8.0 | an older version, or "connection blocked" |
| B2 | Use the app for a minute | no notification question; no Pay button anywhere | either appears |
| B3 | Courts → the demo club | Its free courts are listed, and the same times as on the website's club page | different times |
| B4 | Tap a free time → Reserve | The panel shows the date, start–end, court and "$X, pay at the club"; then "Booked" | an amount you were not shown; two bookings |
| B5 | Bookings; then the website → staff calendar | The booking appears once in both | missing or twice |
| B6 | Open the booking → Cancel → confirm | "Cancelled"; the time is free on Courts again | still booked |
| B7 | Book again → Find players → post a game; open the club's games and the game chat; then cancel the game | The game appears under the club and has a chat; after cancelling it is gone from Find a game | the game stays listed |

## Results recorded (Paul's device evidence; matches Main's register §16a, `docs/080-final-register` `d348cbd8`)

Installed: Android #21 (EAS `0455223e`) and iOS #23, both from build commit `b4a7498d…`; doors OPEN; staging 0135.
This is Paul's report, not an independently captured log.

| Rows | Status | Paul's evidence |
|---|---|---|
| I1 | **PASS** both phones | initial checks 14/14; additional (1) Android shows 0.8.0, (2) iOS shows 0.8.0 |
| I2 | **PASS** both phones | initial checks 14/14 |
| B1 | **PASS** | initial checks; additional (1)(2) |
| B2 | **PASS** | additional (3) no push prompt on Android, (4) none on iOS; no Pay button (initial checks) |
| B3 | **PASS** | additional (5) court availability agrees with the website |
| B4 | **PASS** | booking and cancellation passed |
| B5 | **PASS** | additional (6) booking appears in the staff calendar; (8) an Android booking appears on the iPhone |
| B6 | **PASS** | additional (7) cancellation releases the slot in the staff calendar; (9) iPhone cancellation appears on Android |
| B7 | **PASS** | matchmaking 5/5 |
| L1–L4 | **NOT RUN** | after S1 (register row 17), not authorized |
| S1–S15 | **NOT RUN** | after the fixture load (row 18), not authorized |

**B1–B7 (register row 16) is complete.** The earlier "B5 pending" line in this guide (`87e8d777`, `23bdf9ee`) was out of
date and is withdrawn.

## Stage 3: legacy booking closure L1–L4 (after step 3; Main closes the doors)

| Row | Phone | Do | Expected | Database | Fail if |
|---|---|---|---|---|---|
| L1 | A17 | Book a free time at the demo club | Booked as in B4 | 1 booking | refused or two |
| L2 | iP, website in Safari | Book a free time | Booked | 1 booking | refused |
| L3 | a phone still on 0.7.0 (only if one is kept) | Try to book | "Update required"; nothing booked | no booking | booked |
| L4 | A17 | Open the booking from B4 or L1 → Cancel | Cancels | cancelled | still booked |

Clean up: cancel the L1 and L2 bookings.

## Stage 4: fixture sessions (after step 5)

**Accounts** (password = Paul's `STAGING_DEVICE_PASSWORD`, never written here):
`device.alpha@courtbook.test` on the **A17**, `device.bravo@courtbook.test` on the **iP**, `device.charlie@courtbook.test`
on the A17 in S6 only, `device.staff@courtbook.test` on the laptop website (staff of both Device clubs).
**Clubs:** Device Desk Club (pay at the club, $30 per hour, courts "Device Court 1", "Device Court 2", "Device Tennis");
Device Fee Club (fee online; used only to show that payments are off).

**Running two phones at once.** Sessions in the same row of this table can run together, one per phone. Total about
2 hours.

| Block | A17 (Alpha) | iP (Bravo) | Laptop (Staff) |
|---|---|---|---|
| 1 (15 min) | S1 sign-in and identity | S1 sign-in and identity | sign in |
| 2 (15 min) | S2 browsing, S3 booking and price | S2 browsing | S3.4 price change |
| 3 (10 min) | S4 two phones, one court | S4 | — |
| 4 (15 min) | S5 lost answers and recovery | S10 Bell and Messages (reading only) | — |
| 5 (10 min) | S6 account switching (Charlie) | S12 offline (chat) | — |
| 6 (15 min) | S7 cancellation | — | S7.4 club cancellation |
| 7 (20 min) | S8 matchmaking and join requests | S8 | — |
| 8 (15 min) | S9 chat, S10 counts (sending) | S9, S10 (counts) | — |
| 9 (10 min) | S11 profile, S13 push and payments off | S11, S13 | — |
| 10 (10 min) | S14 session retention, then sign out | S14 | — |

### Session sheet (11 Dec): what each session starts from, who, where, after what, and what to clean

Fixture = `dfx-080-c9.1` at fixture commit `2af15931` (loaded once, step 5). "Clean" = what Paul undoes at the end of
the session; everything else is removed by Main's retire + remove (Stage 5).

| Session | Starting fixture state (from the fixture files) | Account → device | After | Clean at the end |
|---|---|---|---|---|
| S1 | all accounts signed out on the phones | Alpha → A17, Bravo → iP | step 5 | stay signed in |
| S2 | Device Desk Club 3 courts, Alpha's booking 3 days ahead 20:00; Device Fee Club | Alpha, Bravo | S1 | — |
| S3 | price $30/h at Device Desk Club | Alpha (A17); Staff (laptop) for S3.4/S3.6 | S2 | S3.6 puts the price back to $30 |
| S4 | tomorrow 12:00 Device Court 2 free | Alpha (A17), Bravo (iP) | S3 | the winning booking stays (removed with the fixtures) |
| S5 | test tools available (staging build); faults Off | Alpha (A17, and iP for S5.6) | S4 | Faults → Off; force-close once |
| S6 | Charlie's one booking; Alpha's bookings, games, chats | Charlie, then Alpha (A17) | S5 | end signed in as Alpha |
| S7 | Alpha's booking 3 days ahead 20:00; one starting in ~2 h; a club-cancelled notice | Alpha (A17); Staff (laptop) for S7.4 | S6 | — |
| S8 | join-request games incl. Alpha's private game (Charlie accepted, closed) | Alpha (A17), Bravo (iP) | S7 | cancel any game Paul created |
| S9 | game chat with history (chat.sql) | Alpha, Bravo | S8 | — |
| S10 | notices for Bell; unread chat for Messages (notifications.sql) | Alpha, Bravo | S9 | — |
| S11 | profiles; Alpha's booking and private game (links below) | Alpha (A17), Bravo (iP) | S10 | remove a test photo if one was added |
| S12 | chat open on iP | Bravo (iP) | S5 block | network back on |
| S13 | Device Fee Club (fee online) | Alpha, Bravo | S11 | — |
| S14 | signed in on both | Alpha, Bravo | S13 | sign out (Stage 5) |
| S15 | any | any | none (any time) | system font and screen reader back to normal |

**Links for S11.3 (deep-link isolation), resolved 11 Dec.** The ids are created by the load (only the private game's
join token is fixed: `de00a502-…a502`), so Main prints the two links right after the load with this read-only query
and posts them with "load: done":

```sql
select 'matchslot-staging://game/' || m.id as alpha_private_game
  from matches m where m.note = 'Device private game' and m.status = 'closed';
select 'matchslot-staging://booking/' || b.id as alpha_booking
  from bookings b join auth.users u on u.id = b.player_id
 where u.email = 'device.alpha@courtbook.test' and b.status = 'confirmed' order by b.start_at limit 1;
```
Both routes exist in the app (`app/game/[id]`, `app/booking/[id]`, scheme `matchslot-staging`). Opened on Bravo's iPhone
they must show "Not available" and nothing of Alpha's (the app reads only the caller's own booking, `my_booking`; a
private game is refused to a non-member).

### S1: authentication and player identity
**Start:** fixtures loaded; apps signed out. **Needs first:** step 5. **Evidence:** screenshot per row.

| Row | Phone | Do | Expected screen | Database | Fail if | Blocks |
|---|---|---|---|---|---|---|
| S1.1 | A17 | Sign-in screen → "Sign in with a password" → Alpha's email and the password | Home; Profile shows "Device Alpha" | — | another name, or a previous account's data | yes |
| S1.2 | iP | Sign in as Bravo | Home, name "Device Bravo" | — | as above | yes |
| S1.3 | A17 | Sign out; "Sign in with a password" with a wrong password | "Test sign-in failed: Invalid login credentials"; still signed out | — | signed in, or a crash | yes |
| S1.4 | A17 | Sign in as Alpha again → Profile | Alpha's name and level; no phone number shown that Alpha did not enter | — | another account's details | yes |

### S2: club browsing and court availability
**Start:** Alpha (A17), Bravo (iP). **Needs first:** S1.

| Row | Phone | Do | Expected screen | Database | Fail if | Blocks |
|---|---|---|---|---|---|---|
| S2.1 | both | Courts → Device Desk Club | 3 courts; today's free times; times outside opening hours are not offered | — | courts missing, or a time outside hours | yes |
| S2.2 | A17 | Change the day to tomorrow, then 3 days ahead | Times change with the day; Alpha's own 3-day booking time is not free | — | an occupied time shown free | yes |
| S2.3 | A17 + laptop | Compare tomorrow on the app with the website club page | Same free times | — | different times | yes |
| S2.4 | iP | Device Fee Club → a free time | "Reserve on the website"; no Pay button | no booking | a Pay button, or a booking | yes |

### S3: booking creation and price acceptance (C8 session 1)
**Start:** Alpha on the A17; Staff on the laptop. **Needs first:** S2.

| Row | Phone | Do | Expected screen | Database | Fail if | Blocks |
|---|---|---|---|---|---|---|
| S3.1 | A17 | Device Desk Club → a free time → Reserve | "$30, pay at the club" → Booked | 1 new confirmed booking at $30 | another amount; two bookings | yes |
| S3.2 | A17 | Tap Reserve twice quickly on another free time (record) | Booked once | 1 booking, not 2 | two bookings | yes |
| S3.3 | A17 | Open a free time and keep the panel open | — | — | — | — |
| S3.4 | laptop | Staff: change the Device Desk Club price to $35 | saved | — | — | — |
| S3.5 | A17 | Tap Reserve on the open panel | "The price has changed", $35; nothing booked until Accept; then Booked at $35 | 1 booking at $35 | booked at $30, or without Accept | yes |
| S3.6 | laptop | Staff: set the price back to $30 | saved | — | — | — |

### S4: competing reservations (C8 session 2)
**Start:** Alpha (A17), Bravo (iP). **Needs first:** S3.

| Row | Phone | Do | Expected screen | Database | Fail if | Blocks |
|---|---|---|---|---|---|---|
| S4.1 | both | Device Desk Club → **tomorrow 12:00, Device Court 2** → stop at Reserve | — | — | — | — |
| S4.2 | both | Count "3, 2, 1", both tap Reserve (record one phone) | One says Booked; the other "just taken" with other times | exactly 1 booking | two bookings, or both refused | yes |
| S4.3 | both | Pull to refresh Courts | 12:00 Court 2 no longer free on either phone | — | still free | yes |

### S5: lost booking answers and recovery after termination (test tools; C8 session 8)
**Start:** Alpha on the A17. **Needs first:** S3. **Evidence:** record S5.2 and S5.5.

| Row | Phone | Do | Expected screen | Database | Fail if | Blocks |
|---|---|---|---|---|---|---|
| S5.1 | A17 | Profile → Test tools → Reservation faults → **Answer lost** (a banner shows the fault) | banner "Answer lost" | — | no banner | yes |
| S5.2 | A17 | Courts → a free time → Reserve | "We couldn't confirm…" (unresolved); **no** "not booked"; Reserve elsewhere is blocked while unresolved | 1 booking exists | "nothing was booked"; a second attempt allowed | yes |
| S5.3 | A17 | Faults → **Off**; wait | The booking is found and shown once; Reserve works again | still 1 booking | two bookings; "not booked" | yes |
| S5.4 | A17 | Faults → **Request lost** → Reserve another free time → Faults Off | "couldn't confirm", then "not booked" once checked; the time stays free | no booking | a booking appears | yes |
| S5.5 | A17 | Faults → **Answer lost** → Reserve → **force-close** the app at once → reopen (fault is Off again) | The attempt is checked and the booking shown once | 1 booking | two bookings; booking missing | yes |
| S5.6 | A17 + iP (Alpha on both) | Reserve → airplane mode at once → 10 s → airplane off; on the iP pull Bookings | One booking on both; the A17 may say "couldn't confirm" first | 1 booking | "not booked" while it exists | yes |
| S5.7 | A17 | Reserve → airplane mode → force-close → airplane off → reopen | Found and shown once | 1 booking | two bookings | yes |

The damaged-record review added in candidate 9 cannot be produced on a phone (it needs a corrupted keystore entry);
it is proven automatically (§9).

### S6: account switching (C8 session 3)
**Start:** A17 with Alpha signed in. **Needs first:** S5 (so Alpha has several bookings).

| Row | Phone | Do | Expected screen | Fail if | Blocks |
|---|---|---|---|---|---|
| S6.1 | A17 | While Courts and Bookings are still loading, sign out Alpha and sign in Charlie | Only Charlie's one booking; nothing of Alpha's, not even for a moment (record) | any Alpha item | yes |
| S6.2 | A17 | Open Messages and the Bell | Charlie's own items only | Alpha's items | yes |
| S6.3 | A17 | Sign out Charlie, sign in Alpha | Alpha's bookings, games and chats are back; nothing of Charlie's | Charlie's items | yes |

### S7: booking cancellation (C8 session 4)
**Start:** Alpha (A17), Staff (laptop). **Needs first:** S1.

| Row | Phone | Do | Expected screen | Database | Fail if | Blocks |
|---|---|---|---|---|---|---|
| S7.1 | A17 | Bookings → the booking 3 days ahead at 20:00 → Cancel | asked first, then "Cancelled"; the time is free again | `cancelled` | no confirmation question; still booked | yes |
| S7.2 | A17 | The booking starting in about 2 hours | No Cancel; "Call the club" | unchanged | a Cancel button | no (note) |
| S7.3 | A17 | Bell → "cancelled by the club" | Opens **that** booking, "cancelled by the club" | — | another screen | yes |
| S7.4 | laptop → A17 | Staff cancels Alpha's S3.1 booking | Within a minute, without restarting: shows cancelled and a Bell notice arrives | `cancelled` by club | no change after a minute | yes |

### S8: matchmaking and join requests (C8 session 6)
**Start:** Alpha (A17), Bravo (iP). **Needs first:** S7.

| Row | Phone | Do | Expected screen | Database | Fail if | Blocks |
|---|---|---|---|---|---|---|
| S8.1 | A17 / iP | Alpha: booking 3 days ahead at 10:00 → Find players → 1 more player, approval → post. Bravo: Find a game → it → Request to join | Alpha sees Bravo's request | Bravo `pending` | no request | yes |
| S8.2 | A17 / iP | Alpha accepts; Bravo pulls | Bravo "Accepted" and the game chat | `accepted` | still pending | yes |
| S8.3 | A17 | Join requests: "Device approval game" → decline Charlie | Charlie removed from the list | Charlie gone | still listed | no |
| S8.4 | iP | Find a game | "Device full game" **Full**; "Device private game" not listed | — | private listed; full joinable | yes |
| S8.5 | both | "Device last place" → stop at Join; "3, 2, 1", both tap Join (record) | One is in; the other "just filled up" | exactly 1 accepted | two accepted | yes |
| S8.6 | A17 / iP | Alpha cancels the booking under "Device linked game"; Bravo opens the game | Bravo cannot request to join (paused) | no new request | a request goes through | yes |

### S9: chat (C8 session 7)
**Start:** Alpha (A17), Bravo (iP). **Needs first:** S8.

| Row | Phone | Do | Expected screen | Fail if | Blocks |
|---|---|---|---|---|---|
| S9.1 | both | "Device chat game" (24 messages): scroll to the top | Older messages load; no jump | a jump to the bottom | no |
| S9.2 | both | Tap the text box | Newest message and text box above the keyboard | hidden under the keyboard | no (note) |
| S9.3 | A17 | Airplane mode → type and send "offline S9.3" → airplane off | Sent once after reconnecting | sent twice; lost silently | yes |

### S10: notification Bell and message counts (C8 session 5)
**Start:** Bravo on the iP on **Home**; Alpha on the A17. **Needs first:** S1 (run before S8 changes the counts, see the
block table).

| Row | Phone | Do | Expected screen | Fail if | Blocks |
|---|---|---|---|---|---|
| S10.1 | iP | Open the app on Home | Bell: unread booking confirmed, club cancellation, join accepted; Messages: unread chats, separately | counts merged or missing | yes |
| S10.2 | iP | Bell → open each notice | Each opens its own booking or game; Bell falls by one each time; Messages unchanged | wrong screen; Messages changes | yes |
| S10.3 | A17 → iP | Alpha opens "Device notice game" and sends "test S10.3"; Bravo stays on Home | Messages on the iP +1 within a few seconds; Bell unchanged | Bell changes; no update | yes |
| S10.4 | A17 → iP | Alpha sends "test S10.4"; Bravo opens the **other** chat ("Device chat game") | "Device notice game" stays unread | marked read | yes |
| S10.5 | iP | Open "Device notice game" | both messages visible; Messages falls; Bell unchanged | counts wrong | yes |
| S10.6 | A17 → iP | Alpha sends "test S10.6"; Bravo backgrounds the app for 20 s, then returns | arrives, unread until opened; no "offline" banner | marked read; banner | yes |
| S10.7 | iP | Watch the counts through S10.1–S10.6 | never negative, never jumps back up after reading | a negative or stale count | yes |

### S11: profile and profile photos (C8 session 9)
| Row | Phone | Do | Expected screen | Fail if | Blocks |
|---|---|---|---|---|---|
| S11.1 | A17 | Profile → name "Device Alpha 2" → save; Bravo refreshes the game chat | saved; Bravo sees the new name | old name after refresh | no |
| S11.2 | A17 | Profile → photo | "photo uploads are paused"; nothing uploaded | an upload or a picker that uploads | yes |
| S11.3 | iP | Open the `matchslot-staging://` link Main gives to Alpha's booking or a private game | "Not available"; nothing of Alpha's | Alpha's data | yes |

### S12: offline recovery and network changes
| Row | Phone | Do | Expected screen | Fail if | Blocks |
|---|---|---|---|---|---|
| S12.1 | iP | Airplane mode → open Courts, Bookings, Messages | "Offline" / "Checked … ago", last data shown; never a blank list without a message | blank without message | yes |
| S12.2 | iP | Airplane off | Data refreshes by itself within a minute; banner goes | stays offline | yes |
| S12.3 | A17 | Move between Wi-Fi and mobile data; switch apps several times | no "offline" banner while connected | false banner | no |

### S13: push and payments are disabled (C8 session 10)
| Row | Phone | Do | Expected | Database | Blocks |
|---|---|---|---|---|---|
| S13.1 | A17 | Settings → Apps → MatchSlot Staging → Notifications | Not allowed, never asked | — | yes |
| S13.2 | iP | Settings → MatchSlot Staging | No "Notifications" entry | — | yes |
| S13.3 | both | Profile | No "Notifications" row | — | no |
| S13.4 | (Main) | — | — | no `push_devices` row for any fixture account | yes |

### S14: session retention, then sign out
| Row | Phone | Do | Expected screen | Fail if | Blocks |
|---|---|---|---|---|---|
| S14.1 | both | Force-close the app; reopen | Still signed in as the same account; data appears | signed out; another account | yes |
| S14.2 | both | Restart the phone; open the app | Still signed in | signed out | no (note) |
| S14.3 | both | Sign out | Signed out; Bookings and Messages empty until signing in again | anything remains | yes |

### S15: usability (not release-blocking; note it)
| Row | Do | Expected |
|---|---|---|
| S15.1 | TalkBack (A17), VoiceOver (iP): Home, Courts, the club panel, the price dialog, a game, a chat | every control named; reading order follows the screen |
| S15.2 | Largest system font: Courts and a club page | nothing cut off; Reserve visible |
| S15.3 | Weak mobile data: Courts, a club, Bookings | "Checked … ago" or "Couldn't refresh"; never blank |

## Stage 5: cleanup
Sign out of every fixture account on both phones. Main runs retire after `retire device fixture accounts on staging`,
prints the earliest removal time (≥ 65 min); then remove after `remove device fixtures on staging`. The apps stay
installed.

## 9. Proven automatically, not repeated on phones
| Area | Evidence |
|---|---|
| Damaged recovery record (candidate 9 change) | `recoveryFailClosed` 27 tests incl. queued confirmation, account switch and expiry; `recovery-run.sh` 5/5 with doors allowed and refused |
| Price, ownership, amounts | server authority SA-1–SA-7 |
| Overlap, double booking | exclusion constraint; stress ~8,000 invariant checks per seed |
| Push off | server PO-a–PO-e; app `pushOff` |
| Release bundle | test tools excluded from store builds (never in this staging build's scope) |
