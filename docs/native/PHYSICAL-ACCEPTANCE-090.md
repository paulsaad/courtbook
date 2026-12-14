# MatchSlot 0.9.0: phone tests for Paul (Galaxy A17 and iPhone 11), revision 2 (14 Dec)

These are six sessions, in Paul's order. Each test gives the account, the starting point, what to do, what you should
see, and when it fails. Nothing here starts before Paul authorizes it.

**Needed first:**
- staging promoted, with the fixtures loaded;
- the 0.9.0 staging builds installed on both phones;
- Main's fixture account list.

**Not repeated here.** Everything the automated suites prove on the exact code: the 57 database suites, 210 staff journeys, 166 player journeys, owner journeys A, B and D (33), revocation (11), the races and money checks, and the 72 + 9 + 6 broken versions. These sessions check only what needs a real phone, network, screen or person.

**Accounts** (Main's fixture list):

| Key | Who |
|---|---|
| P-A / P-I | players, on the A17 / the iPhone |
| R | receptionist at Fixture Cedars |
| M | manager of Cedars and owner of Fixture Tripoli |
| X | a receptionist Main will suspend |

**Recording a result.** Write the ID, then pass, or fail plus what you saw, plus a screenshot (power + volume down). Send a fail to me before trying it again.

## Session 1: core player experience (about 1 h)

| ID | Account / start | Do | Expected | PASS if |
|---|---|---|---|---|
| 1.1 | none, app just installed | Open the app; Profile → About | Version 0.9.0, channel staging | both values match |
| 1.2 | P-A | Sign in with the fixture account | Home: emblem, "MatchSlot", FIND • BOOK • PLAY; the greeting; three buttons; your next booking as a green ticket | everything legible, nothing overlapped |
| 1.3 | P-A, A17 font size largest; iPhone Larger Text 1.3× or more | Open Home | the logo and slogan keep their size; other text grows and wraps; the bell and messages stay at the top right | no overlap, nothing cut |
| 1.4 | P-A | Courts → a club → tomorrow → a time → look at the panel before Reserve | court, date, time, length, price, "pay at the club", the free-cancellation line | all six shown before you tap |
| 1.5 | P-A | Tap **Reserve: you pay at the club** | "Court booked", the ticket with the club logo and Confirmed; Booking fee: none anywhere | one booking, price as shown |
| 1.6 | P-A and P-I, same court and time | Both tap Reserve within a second | one phone booked, the other "just taken" with fresh times | never two bookings |
| 1.7 | P-A | Airplane mode → Reserve → wait → airplane off | "couldn't confirm yet", then the booking once (or "didn't go through"), matching My bookings | message and My bookings agree |
| 1.8 | P-A | Bookings → the booking → Cancel booking → Yes | the booking shows CANCELLED in its Status row; My bookings moves it to Past and cancelled | cancelled once, no error |
| 1.9 | P-A | Tap each tab, then open a booking from Home and go back; open the app from the background | the right tab stays green and filled; back returns where you were | never the wrong tab or a blank screen |

## Session 2: games, chat, coaches (about 45 min)

| ID | Account / start | Do | Expected | PASS if |
|---|---|---|---|---|
| 2.1 | P-A | Games → a game → Ask to join | "Request sent"; the organiser sees it | one request |
| 2.2 | P-I (organiser) | Accept the request | P-A becomes a player; "1 spot left" changes | counts match on both phones |
| 2.3 | P-A, P-I | Game chat: send an English, an Arabic and an emoji message; turn off wifi, send, turn it back on | messages in order; Arabic reads correctly inside the English layout; a failed message offers Try again and is sent once | the keyboard never covers the text box |
| 2.4 | P-A | Game → flag at the top, or "Report this game" at the bottom | the same report sheet; sent | report confirmed |
| 2.5 | P-A | Coaches → a coach → Message on WhatsApp | WhatsApp opens on the coach's number; the button is never under the phone's bar | opens, fully visible at the largest text |

## Session 3: club management on a phone (about 1 h)

| ID | Account / start | Do | Expected | PASS if |
|---|---|---|---|---|
| 3.1 | M | Profile → Club workspace → choose Cedars | dark green header with the club name; the club logo and "Manager" on the overview | the right club |
| 3.2 | M | Switch club → Fixture Tripoli → back to Cedars | each club's own day; nothing from the other | no mixed data |
| 3.3 | R | Calendar → tap a free time → walk-in with a name and phone | the booking appears on the calendar | once |
| 3.4 | M | Close a court → Maintenance → a free 1-hour period | the calendar shows "▨ Closed"; a player cannot book it (try with P-A) | refused for the player |
| 3.5 | M | Calendar → tap that closure → Reopen (needs the 14 Dec correction G1) | "open again"; P-A can now see and book the time | reopens once |
| 3.6 | R | Open the walk-in → Arrived → record $10 cash; then void it with a reason | the amount owed returns; both lines appear in the history | balances add up |
| 3.7 | R | More → Close the day | totals by person; differences need a note | the close is saved |
| 3.8 | M | Bookings → find P-A's booking by name → move it 1 hour → cancel it | P-A's phone shows the new time, then Cancelled | both phones agree |
| 3.9 | M | Back to the player app | the player tabs return; Profile is green | no staff screen left open |

## Session 4: map (about 30 min, outdoors in North Lebanon if possible)

| ID | Account / start | Do | Expected | PASS if |
|---|---|---|---|---|
| 4.1 | P-A | Courts → Map | real streets drawn (OpenFreeMap), the credit line under the map, club markers | streets visible within 20 s |
| 4.2 | P-A | Zoom to Batroun, then Tripoli | street names readable at the closest zoom (MAP-9) | streets match reality |
| 4.3 | P-A | Tap a marker | a card with the club logo, free times, "See times and book" | the right club opens |
| 4.4 | P-A | Pick a sport with no clubs | no map, the words "No clubs match these choices"; List agrees | the same in List |
| 4.5 | P-A | Near me → Allow; then deny it (system settings) and try again | allowed: the map centres near you; denied: the area chooser, no repeated asking | no crash, no loop |
| 4.6 | P-A | Airplane mode → Map | the List with a note; booking from the List still works when back online | the List is always usable |

## Session 5: notifications and photos (ONLY after separately authorized staging activation)

| ID | Account / start | Do | Expected | PASS if |
|---|---|---|---|---|
| 5.1 | P-A, fresh install | Book a court | under the booking details: "Stay in the loop", with **Enable notifications** and **Not now**; no system prompt before a tap | prompt only after Enable |
| 5.2 | P-I | Not now; then Profile → Notifications → Enable notifications | the card does not return; the Profile button opens the system question | as described |
| 5.3 | P-A | Lock the phone; M cancels P-A's booking | a notification "You have a booking update." with the MatchSlot icon C (A17) on the Bookings channel; no names on the lock screen | the tap opens the booking |
| 5.4 | P-A and P-I | Join request; acceptance; a chat message | the Games and Messages channels; one tap opens the right screen; the in-app counts match | counts never double |
| 5.5 | P-A | Look at the app icon | iPhone: a red number; A17: a dot or number depending on One UI | not identical across launchers: record what each shows |
| 5.6 | P-A | Profile → photo → add, change, remove | only after activation: "waiting for approval", then shown; remove returns the initials | never visible before approval |

## Session 6: accessibility and resilience (about 45 min)

| ID | Account / start | Do | Expected | PASS if |
|---|---|---|---|---|
| 6.1 | P-A, phone language Arabic | Open the app | still English, left to right; digits 0–9; Arabic names read correctly | no mirrored screens |
| 6.2 | P-A, Arabic keyboard | Search a club by an Arabic name; type Arabic in chat | found; text right-aligned inside its own box only | layout stays left to right |
| 6.3 | P-A, TalkBack (A17) / VoiceOver (iPhone) | Home, a booking, the tab bar, Report, Close | each button says what it does ("Notifications, 3 unread", "Report this game") | no unnamed button |
| 6.4 | P-A | Slow network (bad signal) → book, cancel, chat | clear "Loading…", then the result or "couldn't confirm"; never a spinner that never ends | no false success |
| 6.5 | P-A | During a booking, send the app to the background for 1 minute, then return | the outcome is shown and matches My bookings | one booking or none, said clearly |
| 6.6 | X | Main suspends X while X has the calendar open | within seconds: "no longer has access"; no further action works | blocked online; already sent actions are the agreed limit |
