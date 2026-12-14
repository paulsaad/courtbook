# MatchSlot 0.9.0: phone tests for Paul (Galaxy A17 and iPhone 11), revision 3 (15 Dec)

Revision 3 (WS36–WS38): the six sessions are regrouped into **chains**, where one booking or one closure serves several
checks, so nothing automated is repeated by hand. Each row says whether it needs **both phones** (⇄) or **one** (1).
Android-only and iPhone-only checks stay. About 4 h 15 min in total instead of 5 h, plus the two separately authorized
sessions.

**Start only after:** staging promoted to 0149, the staging website deployed, builds Android 4 and iOS 5 installed, the
fixtures below loaded. Nothing in this plan is authorized yet.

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

## Session 0: install and first run (20 min, 1 per phone)

| ID | Phone | Do | Expected | PASS if |
|---|---|---|---|---|
| 0.1 | 1 each | Install over 0.8.0 from the EAS page | Profile, bottom: "MatchSlot Staging (test database)", 0.9.0, build 4 (A17) / 5 (iPhone), channel staging; STAGING badge on the logo | all values match |
| 0.2 | 1 each | Still signed in from 0.8.0? Open Bookings | your 0.8.0 bookings are there; no sign-in needed | nothing lost |
| 0.3 | 1 (A17) | Uninstall, reinstall, open | welcome; no permission question until you ask for one | no system prompt at start |

## Chain A: one booking, everywhere (60 min, ⇄)

| ID | Phone | Do | Expected | PASS if |
|---|---|---|---|---|
| A1 | 1 P-A | Home at normal and largest text | emblem, MatchSlot, FIND • BOOK • PLAY at fixed size; other text wraps | nothing cut |
| A2 | 1 P-A | Courts → Cedars → tomorrow → 10:00, 1 h → read the panel | court, date, time, length, $20, "Reserve: you pay at the club"; no booking fee | all shown |
| A3 | ⇄ P-A + P-I | Both tap Reserve on 10:00 within a second | one phone: "Court booked" + ticket; the other: "just taken", fresh times | one booking only |
| A4 | ⇄ P-I | Cedars → tomorrow (pull down to refresh) | 10:00 Court 1 now "Not free" | agrees |
| A5 | ⇄ R | Club workspace → Calendar → tomorrow | the booking at 10:00 with P-A's name (updates by itself within a few seconds) | same court and time |
| A6 | ⇄ website | staging site → staff calendar (R) and P-A's My bookings | the same booking | same |
| A7 | 1 R | Open it → mark the arrival → Take a payment → Cash received $20 (Open my drawer first) | "Paid"; P-A's booking shows paid at the club after refresh | one payment |
| A8 | 1 R | Void that payment with a reason | owed back to $20; both lines in the history | exactly one void |
| A9 | ⇄ M | Find P-A by name → move to 11:00 (quote shown first) | P-A's phone shows 11:00 after refresh; the website too | same everywhere |
| A10 | ⇄ P-A | Cancel the booking → Yes | CANCELLED; R's calendar frees 11:00 within a few seconds; P-I sees it free after refresh | freed everywhere |
| A11 | 1 P-A | Airplane on → book 12:00 → wait 20 s → airplane off | "couldn't confirm yet", then booked once or "didn't go through", matching My bookings | never two |
| A12 | 1 P-A | Book, send the app to the background 1 min, return | outcome shown, matches My bookings | one booking |

## Chain B: closures and reopening (25 min, ⇄)

| ID | Phone | Do | Expected | PASS if |
|---|---|---|---|---|
| B1 | 1 R | More → Close a court → Court 2 tomorrow 14:00–15:00 → Maintenance | "Court 2 is closed 14:00–15:00"; calendar shows it | closed |
| B2 | ⇄ P-I | Cedars → tomorrow | 14:00 Court 2 "Not free" (players never see the reason) | cannot book |
| B3 | 1 R | Walk-in at 14:00 Court 2 | refused | refused |
| B4 | 1 R | Calendar → tap the closure → Reopen → Reopen | "Court 2 is open again"; tap Reopen again on a stale screen if you can | reopened once; a second try says already reopened |
| B5 | ⇄ P-I | refresh → book 14:00 Court 2 | booked | one booking |
| B6 | 1 O | Calendar → Monday 08:00 Court 3 (weekly closure) → Reopen that day only | that Monday reopens; the next Monday is still closed | one date only |
| B7 | ⇄ X then Main | X opens the calendar on a closure; Main suspends X; X taps Reopen | "no longer has access"; the closure stays (O sees it) | blocked |

## Chain C: the owner's remote day and several clubs (30 min, 1 + website)

| ID | Phone | Do | Expected | PASS if |
|---|---|---|---|---|
| C1 | 1 O | Club workspace → Cedars | dark green header; logo and "Owner" | right club |
| C2 | 1 O | Switch to Tripoli → back | Tripoli: initials instead of a logo, its own day; nothing from Cedars | no mixed data |
| C3 | 1 O | Hours → special date next week closed → dry run | bookings that day listed first; saving keeps them | listed and kept |
| C4 | 1 R | Money → Close my drawer with the right count (tap the confirm twice) | difference 0; closed once | one close |
| C5 | 1 O | Reports → today | totals by person, the server's figures | matches the website's report |
| C6 | 1 O | Back to the player app | player tabs; no staff screen left | clean |

## Session D: games, chat, coaches (35 min, ⇄)

| ID | Phone | Do | Expected | PASS if |
|---|---|---|---|---|
| D1 | ⇄ P-I | P-A's game → Ask to join; P-A accepts | P-I is a player; "spots left" agrees on both | counts match |
| D2 | ⇄ both | Game chat: English, Arabic, emoji; wifi off on one, send, wifi on | order kept; Arabic right-aligned in its bubble; delivered once (chat polls every few seconds) | once, in order |
| D3 | 1 P-A | Report the game (flag) | the report sheet; sent | confirmed |
| D4 | 1 P-I | Coaches → a coach → WhatsApp | opens on the coach's number; button above the phone's bar | opens |

## Session E: map (30 min, outdoors in North Lebanon if possible; 1 per phone: platform map engines differ)

| ID | Phone | Do | Expected | PASS if |
|---|---|---|---|---|
| E1 | 1 each | Courts → Map | streets within 20 s; the credit line; markers | streets drawn |
| E2 | 1 each | Zoom to Batroun, Al Mina, Tripoli | street names readable at the closest zoom; markers at the real clubs | matches reality |
| E3 | 1 each | Tap a marker → See times and book | the right club | right club |
| E4 | 1 each | Near me → Allow; then deny in system settings and retry | allowed: centred near you; denied: area chooser, no repeated prompt | as described |
| E5 | 1 each | Airplane on → Map; background 5 min → return | the List with a note; return: no crash, map redraws | List usable |

## Session F: accessibility and resilience (35 min, 1 per phone)

| ID | Phone | Do | Expected | PASS if |
|---|---|---|---|---|
| F1 | 1 each | Phone language Arabic → open | still English, left to right; Arabic names correct | no mirroring |
| F2 | 1 each | TalkBack (A17) / VoiceOver (iPhone): Home, a booking, tab bar, close-court and reopen dialogs, a payment void | each control says what it does; dialogs take focus | all spoken |
| F3 | 1 each | Largest text: booking panel, workspace calendar, money screen | nothing cut or overlapping; keyboard never covers the chat box | readable |
| F4 | 1 A17 | Slow network (one bar): book, cancel, chat | "Loading…", then the result or "couldn't confirm"; no endless spinner | ends |

## Sessions G and H: only after separate authorization

G (push, ⇄, 40 min): the card under the booking details ("Stay in the loop", **Enable notifications**, **Not now**);
Not now does not come back; a cancellation by R arrives as "You have a booking update." with icon C on the A17 in the
Bookings channel; game request, acceptance and a message in their channels; each tap opens the right screen; a
notification about a deleted game or someone else's booking opens a safe screen, never their data; sign out → no more
notifications; badge: iPhone number, A17 per launcher (record what you see). H (photos, 1 per phone, 20 min): add,
waiting for approval, shown; rejected; replace; remove → initials; the system picker shows only the photo you choose.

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
