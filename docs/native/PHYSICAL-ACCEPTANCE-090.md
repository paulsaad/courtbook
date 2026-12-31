# MatchSlot 0.9.0: phone tests for Paul (Galaxy A17 and iPhone 11), revision 5 (15 Dec)

**Revision 5 (WS13): corrected times.** Revision 4 said "3 h 20 min" for sessions 1–6; the sessions add up to 3 h.

| # | Session | Minutes | Group |
|---|---|---|---|
| 1 | Installation and smoke test | 25 | **first** |
| 3 | Running a club from the phone | 40 | **first** |
| 2 | Booking, done properly | 35 | core |
| 4 | Map | 30 | core |
| 5 | Screen reader, large text, keyboard | 35 | core |
| 6 | Arabic | 15 | core |
| 7 | Notifications | 40 | only after push is authorized |
| 8 | Profile photos | 20 | only after photos are authorized |

- **Core acceptance (1–6): 3 h 00 min.** Start with **1 then 3: 65 min**, the two that matter most.
- **Notifications and photos (7–8): 1 h 00 min**, each after its own authorization.
- **Everything: 4 h 00 min.**

Not combined further:
- Session 6 (Arabic) could run inside 5, but 5 changes the text size and screen reader, which would hide Arabic layout faults. It stays a separate 15 min.
- Nothing asks you to repeat what the computer already proved (concurrent bookings, permissions, database rules).

**If a row fails:**
1. Take a screenshot of the screen as it is (and of the other phone if the row uses both).
2. Note the row ID (for example 3.7), the time, and the account.
3. Take a screenshot of Profile's bottom rows (version, build, commit) once per session.
4. Stop that session at its stopping point and send the screenshots. Do not retry the same row more than once; a second attempt can hide what went wrong.

Revision 4 (WS49–WS51): eight short **resumable** sessions. Each one ends at a clear stopping point and leaves nothing
half-done on the phones, so they can be spread over several evenings. Nothing here repeats an automated database test:
each row checks something only a real phone, a real network or a real person can show. Sessions 1–6 together take
**3 h 00 min** (corrected in revision 5); 7 and 8 come only after their own authorization (1 h 00 min).

**Start only after:** staging promoted to 0149, the staging website deployed, builds Android 4 and iOS 5 installed, the
fixtures below loaded. Nothing in this plan is authorized yet. ⇄ = both phones; 1 = one phone.

## Accounts and fixtures (WS37; synthetic, loaded on staging only after authorization)

| Key | Account | Role | Used for |
|---|---|---|---|
| P-A | player A (A17) | player, organiser of one game | booking, games, push |
| P-I | player I (iPhone) | player, participant | cross-phone, races, chat |
| O | owner of Fixture Cedars **and** Fixture Tripoli | owner (two clubs) | club switching, money, reopen |
| M | manager of Cedars | manager | moves, weekly closures, reports |
| R | receptionist of Cedars | receptionist | walk-ins, close and reopen (approved 14 Dec), payments |
| X | receptionist of Cedars, to be suspended | revoked staff | revocation |

Fixture content: Cedars with 3 courts (padel, tennis), logo; Tripoli with 2 courts, **no logo** (initials); prices
$20/h; tomorrow 10:00–12:00 on Cedars Court 1 kept free for chains A and C; one open game by P-A tomorrow 18:00 with
one spot; one booking by P-I tomorrow 16:00 (to be moved); a weekly closure Mondays 08:00–09:00 on Court 3; R's drawer
closed. Loading (each run authorized separately): the Staging database workflow, actions `device_fixtures_load`
(player and staff accounts) and `club_fixture_090_load` with `g<N> <YYYY-MM-DD HH:00>` (the 0.9.0 club fixture
dfx-090-club.1, generation and session start in club time), then `club_fixture_090_verify`; after B5, before the
builds finish. Removal afterwards: `club_fixture_090_retire`, `device_fixtures_retire`, `device_fixtures_remove`. Where
the content above differs from Main's fixture (e.g. a weekly closure, the suspended receptionist), Main adds it to the
fixture or Paul creates it from the website in the session. The ids and emails are Main's; passwords are typed into
the sign-in card, never written here.

## Session 1 — Is it working? (first evening, 25 min, ⇄) — WS50

Stop after this session if anything fails: report the row and stop; nothing else is worth testing until it passes.

| ID | Phone | Do | Expected | PASS if |
|---|---|---|---|---|
| 1.1 | each | Open the app → Profile, scroll to the bottom | "MatchSlot Staging (test database)", version **0.9.0**, build **4** (A17) / **5** (iPhone), channel **staging**; STAGING badge on the logo | all match |
| 1.2 | each | Sign in: A17 as P-A, iPhone as P-I (if 0.8.0 kept you signed in, stay) | Home with the logo, FIND • BOOK • PLAY, today's date | signed in |
| 1.3 | each | Courts → Fixture Cedars | its courts and today's times; logo | the club opens |
| 1.4 | A17 | Tomorrow → Court 1 → 10:00, 1 h → read the panel → **Reserve** | panel: court, date, 10:00–11:00, $20, "Reserve: you pay at the club"; then "Court booked" and the ticket | one booking |
| 1.5 | iPhone | Cedars → tomorrow → pull down | 10:00 Court 1 "Not free" | agrees |
| 1.6 | iPhone, then back | Sign out; sign in as **R**; Profile → Club workspace → Calendar → tomorrow (A17 stays as P-A) | P-A's booking at 10:00, Court 1 | same court and time |
| 1.7 | A17 | Bookings → the booking → Cancel → Yes | CANCELLED | cancelled |
| 1.8 | iPhone (R) | Watch the calendar (no tap) | 10:00 frees by itself within a few seconds | freed |
| 1.9 | iPhone | More → Back to player mode → Cedars → tomorrow → pull down | 10:00 is free | available again |

**Stopping point:** no booking left on either phone. Both apps proved: right build, right database, booking, cross-phone
visibility, staff calendar, cancellation, release of availability.

## Session 2 — Booking, done properly (35 min, ⇄)

| ID | Phone | Do | Expected | PASS if |
|---|---|---|---|---|
| 2.1 | ⇄ | Both tap Reserve on the same free hour within a second | one "Court booked", the other "just taken" with fresh times | one booking |
| 2.2 | A17 | Airplane on → Reserve → wait 20 s → airplane off | "couldn't confirm yet", then booked once or "didn't go through", matching Bookings | never two |
| 2.3 | iPhone | Reserve, then **force-quit** the app at once; reopen | the outcome is shown (booked once, or nothing) and matches Bookings | no duplicate |
| 2.4 | A17 | Book, background 1 min, return | outcome shown | one booking |
| 2.5 | iPhone | Open a booking → Games tab → back → Cancel | cancels **that** booking (time and court on the confirmation) | right booking |
| 2.6 | A17 | Club page: change date, then sport, then back to the first date → book | the panel shows the court, date and price of what you tapped last | right court, date, price |

**Stopping point:** cancel what you booked (Bookings).

## Session 3 — Running a club from the phone (40 min, 1 + website) — WS51

Owner on the iPhone, receptionist on the A17. Players are not needed; the A17 switches back for 3.6.

| ID | Phone | Do | Expected | PASS if |
|---|---|---|---|---|
| 3.1 | iPhone (O) | Profile → Club workspace | "Choose a club": Fixture Cedars (Owner), Fixture Tripoli (Owner), each with logo or initials | both listed |
| 3.2 | iPhone (O) | Cedars → Calendar → tomorrow | dark green header; courts as columns | right club |
| 3.3 | A17 (R) | Calendar → a free time → walk-in "Test Guest" | the walk-in appears on the owner's phone within seconds | one walk-in |
| 3.4 | A17 (R) | More → Close a court → Court 2 tomorrow 14:00–15:00 → Maintenance | "Court 2 is closed 14:00–15:00"; grey stripe with **›** in the calendar | closed |
| 3.5 | A17 | Back to player mode → Cedars → tomorrow | 14:00 Court 2 "Not free" | unavailable |
| 3.6 | A17 (R again) | Calendar → tap the closure (**›**) | the **Closure** screen: Court 2, date, 14:00–15:00, Maintenance; **Reopen this time** | details first |
| 3.7 | A17 (R) | Reopen this time → **Reopen** | "Court 2 is open again"; back: the stripe is gone | reopened |
| 3.8 | iPhone (O) | Calendar (no tap) | 14:00 Court 2 free within seconds | restored |
| 3.9 | A17 (R) | Open the walk-in → mark the arrival → Take a payment → Card received $20 | "Paid"; Money entries: one line, recorded by you | one payment |
| 3.10 | iPhone (O) | Money / Reports → today | the $20 card payment, under the receptionist's name | the server's figure |
| 3.11 | A17 (R) | The payment → Void this payment → reason "test" | owed back to $20; two lines in the history | one void |
| 3.12 | iPhone (O) | More → Switch club → Tripoli | Tripoli's day; nothing from Cedars | no mixed data |
| 3.13 | iPhone (O) | More → Back to player mode | player tabs | clean |
| 3.14 | website | staff calendar for Cedars tomorrow | the walk-in; no closure at 14:00 | same as the phones |

**Stopping point:** cancel the walk-in (club cancelled). Close the receptionist's drawer if one was opened.

## Session 4 — Map (30 min, 1 per phone, outdoors in North Lebanon if possible)

| ID | Phone | Do | Expected | PASS if |
|---|---|---|---|---|
| 4.1 | each | Courts → Map | streets within 20 s; "© OpenStreetMap contributors", "© OpenMapTiles", "OpenFreeMap" credits; club markers | drawn |
| 4.2 | each | Zoom into Tripoli, Al Mina, Batroun, Byblos | street names readable at the closest zoom; markers at the real clubs | matches reality |
| 4.3 | each | Tap a marker → See times and book; back | the right club; back returns to the map where it was | right club |
| 4.4 | each | Near me → Allow; then deny it in system settings and try again | allowed: centred near you; denied: area chooser, no repeated prompt; nothing asks for "always" | as described |
| 4.5 | each | Airplane on → Courts → Map | the List with a note; booking still possible from the List | list usable |
| 4.6 | each | Map open → background 5 min → return | no crash; the map redraws | redraws |
| 4.7 | each | On the map, change the sport (Padel, Tennis, …) | markers change to that sport's clubs; the List shows the same clubs | same clubs |
| 4.8 | each | Look at the markers | each club's own logo where it has one, a plain marker otherwise; grey = no free times (explained on the map) | as described |
| 4.9 | iPhone | Settings → Developer → Network Link Conditioner "Very Bad Network" → Courts → Map | tiles arrive slowly, or after 20 s the List with a note; nothing freezes | list or map, never stuck |
| 4.10 | iPhone | Network Link Conditioner "100% Loss" with the app already open → Map | the List at once or within 20 s, with "Try the map again"; turning it off and tapping it brings the map back | recovers |
| 4.11 | each | Scroll under the map | clubs without a map point are listed under the map ("not on the map"); each opens its club page | listed |
| 4.12 | each | Tap each credit under the map | opens its source in the in-app browser (OSM: copyright page) | opens |
| 4.13 | each | Book a court from the List while the map has failed (4.10) | the booking works normally | booked |

The map is not approved until 4.1–4.13 pass on both phones. Map failure must never block 4.13. Before installation,
nothing about the native map is claimed: the screenshots are web renderings, and the map in them is a schematic.

**Stopping point:** none needed.

## Session 5 — Screen reader, large text, keyboard (35 min, 1 per phone)

| ID | Phone | Do | Expected | PASS if |
|---|---|---|---|---|
| 5.1 | each | TalkBack (A17) / VoiceOver (iPhone): Home, a booking panel, the tab bar | each control says what it does; selected tab and day are announced | spoken |
| 5.2 | each | Same, in the club workspace: a closure ("…Closure details"), the Closure screen, a payment void | names and the confirmation dialog are read; focus goes to the dialog | spoken |
| 5.3 | each | Largest text: Home, booking panel, confirmation, coach card WhatsApp, calendar, money screen, the club picker | nothing cut or overlapping; the logo keeps its size | readable |
| 5.4 | each | Game chat: type a long message; staff: Find a customer; walk-in name and phone; payment amount; Edit profile | the keyboard never covers the field being typed in or the Send button | never covered |

**Stopping point:** turn the screen reader off.

## Session 6 — Arabic (15 min, 1 per phone)

| ID | Phone | Do | Expected | PASS if |
|---|---|---|---|---|
| 6.1 | each | Phone language Arabic → open the app | still English, left to right; tab bar not mirrored; prices and dates in Western digits | no mirroring |
| 6.2 | each | Game chat in Arabic, and a message mixing Arabic and English | each message reads in its own direction inside its bubble | correct |
| 6.3 | each | Coaches; a club with an Arabic name | names correct; initials from the name's own letters | correct |

**Stopping point:** phone language back.

## Session 7 — Notifications (after push is authorized; 40 min, ⇄)

The card under the booking details ("Stay in the loop", **Enable notifications**, **Not now**); Not now does not come
back by itself, and **Enable notifications** stays available later on the Activity screen (Profile → Activity, the
bell); no system prompt before the card's button. A
cancellation by R arrives as "You have a booking update." with icon C on the A17 (Bookings channel); game request,
acceptance and a message in their channels; each tap opens the right screen; a notification about a deleted game or
someone else's booking opens a safe screen, never their data; signing out stops them; badges: iPhone number, A17 per
launcher (record what you see).

## Session 8 — Profile photos (after photos are authorized; 20 min, 1 per phone)

Add (the system picker shows only the chosen photo), waiting for approval, shown; rejected; replaced; removed → initials;
airplane mode during upload → nothing half-saved; another account cannot change or remove yours (Main's server test,
watched once).

## Cross-platform synchronisation (WS38)

| Operation (where) | Authoritative result | Other phone (player) | Staff phone | Website |
|---|---|---|---|---|
| Booking created (app) | `bookings` row, confirmed | refresh the club's day: "Not free" | calendar updates within ~3 s (live poll) | refresh |
| Booking cancelled | status cancelled | refresh: free | ~3 s | refresh |
| Court closed / reopened (app or website) | `blocks` row added / removed | refresh: Not free / free | ~3 s | refresh |
| Booking moved (staff) | new times, audit row | My bookings refreshes on opening and every 60 s | ~3 s | refresh |
| Arrival, payment, void | `desk_marks`, `club_ledger` | the player's booking shows paid after refresh | marks within 60 s; money on opening the booking | refresh |
| Staff role changed or removed | `club_staff` | — | next action refused, workspace re-reads memberships | next page load |
| Game join / accept | `match_players` | opening the game; counts every 30 s | — | refresh |
| Chat message | `match_messages` | every 4 s while the chat is open | — | refresh |
| Unread counts | server counts | every 30 s and on returning to the app | — | on load |

Nothing in 0.9.0 is pushed live to a screen except by these polls; "refresh" means pull down or reopen the screen.
