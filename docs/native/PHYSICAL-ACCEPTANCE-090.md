# MatchSlot 0.9.0: phone tests for Paul (Galaxy A17 and iPhone 11)

Six sittings, in this order. Each test says where to start, what to do, what you should see, and when it fails.

**Before sitting 1, all of these must exist:**
- the 0.9.0 staging builds, installed on both phones (`FINAL-SEQUENCE-090.md` A9–A11);
- the staging database promoted, and the fixtures loaded;
- Main's account list for the fixtures.

**What is not repeated here.** Everything the automated suites already prove on the exact code is left out. That covers the 57 database suites, 210 staff journeys, 166 player journeys, the races and money checks, and the 84 deliberately broken versions that were caught. These sittings check only what needs a real phone, a real network, a real screen or a real person.

**Accounts.** They come from Main's fixture list (`DEVICE-ACCEPTANCE-090.md` §1.2):

| Key | Who | Usually on |
|---|---|---|
| P-A, P-I | players | A17, iPhone |
| R-A, R-I | receptionists at Fixture Cedars | A17, iPhone |
| M | manager of Cedars, owner of Fixture Tripoli | either phone |
| X-A | a receptionist Main will suspend | A17 |
| K | a coach | — |

**Recording a result.** Write the test ID, then **pass**, or **fail** plus what you saw, plus a screenshot (power + volume down on both phones). A fail is never retried silently: send it to me first.

---

## Sitting 1: install, booking safety, the look (about 1 h 15)

| ID | Start | Do | You should see | Fail if |
|---|---|---|---|---|
| 1.1 | Both phones, apps just installed | Profile → scroll to About | `0.9.0`, runtime `0.9.0`, channel `staging`, Code: Built-in | any other value |
| 1.2 | A17 as P-A, iPhone as P-I, same club and day open | Both tap the **same** free time on the **same** court, then Reserve within a second of each other | One phone says "Court booked"; the other says the time was just taken and shows fresh times | both booked, or neither, or a booking that later disappears |
| 1.3 | A17 as P-A | On a free time, tap Reserve twice quickly | One booking only; My bookings shows it once | two bookings |
| 1.4 | A17 as P-A | Turn on airplane mode → tap Reserve → wait for the message → airplane mode off | The app says it couldn't confirm yet, then shows the booking **once**, or says it didn't go through. What it says matches My bookings | the message and My bookings disagree |
| 1.5 | A17 as a fixture player (`df09…`), Profile → Test tools | "Answer lost" on → reserve → switch Off | "We couldn't confirm your booking yet", then the booking appears once. As an ordinary account, the switch is refused with a reason | two bookings, or the switch works for a non-fixture account |
| 1.6 | Both phones, Settings → Display → font size **largest** (A17); Accessibility → Display & Text Size → Larger Text **1.3× or more** (iPhone) | Open Home | The MatchSlot emblem is **centred, with the name and slogan under it**; the message and bell icons sit in a row above; nothing overlaps or is cut | overlap, cut text, or the icons covering the name |
| 1.7 | Same, normal text size | Open Home | The emblem is small beside "MatchSlot" and "FIND • BOOK • PLAY"; the "Book a court" card starts in the top fifth of the screen | the brand fills the first screen |
| 1.8 | Normal text | Courts, then a club with a logo, then one without | A logo or the club's initials on each card and in the club header; sports shown as small equipment icons | a blank box, or a broken image |

Tests 1.7 and 1.8 apply only if Paul approves Direction A. Otherwise check that the Home screen looks as it does today.

## Sitting 2: cancellation and money (about 1 h 15)

| ID | Start | Do | You should see | Fail if |
|---|---|---|---|---|
| 2.1 | iPhone as P-I, a booking more than 6 h ahead | Booking → Cancel booking → confirm | "Cancelled"; the time is free again on the club page | the time stays taken |
| 2.2 | P-I, a booking **less** than 6 h ahead | Open it | The late-cancellation sentence is shown before the button, and the button does what the sentence says | the sentence and the result differ |
| 2.3 | P-I, a booking that has started | Open it | No Cancel button; a sentence says it has started | Cancel offered |
| 2.4 | A17 as R-A, desk → Calendar | Pick an owing booking → Record payment (card, the exact amount) | Payment recorded; the amount owing is 0 | wrong amount, or recorded twice |
| 2.5 | R-A | Record payment → airplane mode **at** the moment of tapping → airplane mode off | "Not confirmed yet", then "Recorded" **once**, after checking | "failed" while it was recorded, or two payments |
| 2.6 | R-A | Open drawer → take cash → close drawer | The closing total equals the cash taken | totals differ |
| 2.7 | M on the iPhone, desk → Money | Today's totals | Equal to the website's money page for the same day | any difference |

## Sitting 3: staff revocation, coaching, privacy (about 1 h 15)

| ID | Start | Do | You should see | Fail if |
|---|---|---|---|---|
| 3.1 | A17 as X-A, desk Calendar open | Ask Main to suspend X-A; wait 10 s without touching | Within a few seconds the desk closes and shows no club | club data still on screen after 30 s |
| 3.2 | Right after 3.1 | Press Back several times | No customer, money or booking screen comes back | any club screen reappears |
| 3.3 | X-A again (Main lifts the suspension) | Pull down on the desk | The club opens normally | still refused |
| 3.4 | A17 as X-A, airplane mode on, Calendar open | Main suspends X-A → wait 1 min → airplane mode off | Nothing changes while offline; within seconds of reconnecting the desk closes | the desk stays open after reconnecting |
| 3.5 | X-A | Ask Main to start closing X-A's account | Same as 3.1 | as 3.1 |
| 3.6 | iPhone as P-I | Home → Find a coach → a coach at two clubs | The coach's clubs, the next 7 days per club, the price | missing club, or wrong days |
| 3.7 | P-I, a coach with a WhatsApp number | Message on WhatsApp | WhatsApp opens on that number with a prefilled line naming the club | nothing opens, or the wrong number |
| 3.8 | P-I, the coach without a number | Open the page | A sentence that there is no number, no button | a button that does nothing |
| 3.9 | P-I, Larger Text at maximum | A coach page, scroll to the bottom | "Report this coach" is reachable above the WhatsApp button, and the button is fully visible | anything hidden under the button |
| 3.10 | Main blocks coach K, then unblocks | P-I refreshes the coach list after each step | K gone, then back | K still listed while blocked |
| 3.11 | A17 as R-A | Desk → Find → search another club's customer | Nothing from the other club | any other club's data |

## Sitting 4: games and messaging, a receptionist's day (about 1 h 15)

| ID | Start | Do | You should see | Fail if |
|---|---|---|---|---|
| 4.1 | A17 P-A posts a game needing 2 players | iPhone P-I joins | Both phones show 2 of 3; P-A sees P-I in Players | counts differ |
| 4.2 | P-A's game in approval mode | P-I requests; P-A accepts | Requests (1), then P-I in Players | the request is lost |
| 4.3 | Both in the game chat | Send 3 messages each, then airplane mode on one phone, send 2 more, airplane off | Every message once, in order, on both phones | a message missing or doubled |
| 4.4 | P-I blocks P-A from the game's player list | P-A sends a chat message | P-I does not see it; the Report and Block menus are labelled | message shown |
| 4.5 | A17 as R-A, desk | New booking for a walk-in (name, phone) at 18:00 | On the calendar at 18:00; the player's own app (if a player) shows it | wrong time or court |
| 4.6 | R-A | Mark arrival, then a no-show on another booking, then undo it | States change and undo as shown | a state that does not undo |
| 4.7 | M | Close a court for one hour | The time disappears for players on that court | still bookable |

## Sitting 5: notifications and icon badges (about 1 h; only after Paul authorizes staging push)

The preconditions are in `PUSH-ACTIVATION-SEQUENCE-090.md`: X1–X11 done, a new staging build with push installed. The rows below are the shortest set; the full list is PQ-1 to PQ-26.

| ID | Start | Do | You should see | Fail if |
|---|---|---|---|---|
| 5.1 | A17, fresh install, P-A | Book a court | Under the confirmation, the card "Know when something changes" → Turn on notifications → the system question once | the system question before the card, or twice |
| 5.2 | iPhone, fresh install, P-I | Book → card → **Not now** | The card goes and never comes back; no system question | asked anyway |
| 5.3 | iPhone after 5.2 | Settings → MatchSlot Staging → Notifications on → back to the app; P-A messages P-I | A notification arrives; the icon shows 1 | nothing |
| 5.4 | A17 app in front on Home | P-I messages P-A | No banner; the Messages count goes up | a banner while in the chat |
| 5.5 | A17 app in the background, then closed | P-I messages, then requests to join a game | Two notifications; tapping each opens the chat and the game | wrong screen |
| 5.6 | A17 | Read the chat on the A17 | The icon number drops; on Samsung the number shows only while notifications are in the tray (normal) | the number grows after reading |
| 5.7 | P-A signed in on both phones | Read on the iPhone | The A17's badge and that tray item go within about a minute | it stays |
| 5.8 | A17 | Sign out P-A, sign in R-A (any other account), P-I messages P-A | Nothing for P-A on the A17 | P-A's notification appears |
| 5.9 | A17 as P-A | Main suspends P-A; P-I messages P-A; Main lifts it; P-I messages again | Nothing while suspended; the second arrives | delivered while suspended |
| 5.10 | A17 | Settings → Apps → MatchSlot Staging → Notifications → **Messages** off; P-I messages, then requests to join | No message notification; the game notification arrives | message notification shown (channel defect) |
| 5.11 | Locked phones | P-I messages | Only "You have a new message." (no names or text unless the phone shows previews) | message text on the lock screen |

## Sitting 6: map, accessibility, Arabic phone (about 1 h 30)

| ID | Start | Do | You should see | Fail if |
|---|---|---|---|---|
| 6.1 | Both, Courts → Map, on mobile data | Wait | Streets and club markers within 5 s, or the List after 20 s with a note | a blank map left on screen |
| 6.2 | Map | Zoom to a pilot club in Tripoli, Batroun or Jbeil | Streets and labels usable around it | record "usable" or "too sparse" |
| 6.3 | Map | Read the line under the map; tap each credit | "© OpenStreetMap contributors · © OpenMapTiles · OpenFreeMap"; each opens its page | missing or not tappable |
| 6.4 | Map | Filters → a sport no club offers | No map; "No clubs match these choices…" | empty map without words |
| 6.5 | Map | Tap a marker → See times and book → back | The club page with the same day; back returns to the map | lost place |
| 6.6 | Map, airplane mode on, then off | — | The List with an offline note; the map returns when online | a frozen map |
| 6.7 | Courts → Near me, first time | Refuse the permission | An area chooser; the app keeps working | stuck, or asked again at once |
| 6.8 | A17 TalkBack on | Rows AX-1 to AX-13 (`ACCESSIBILITY-090.md`) | As the rows say | any row fails |
| 6.9 | iPhone VoiceOver on | AX-1 to AX-13 | As the rows say | any row fails |
| 6.10 | A17, Settings → General management → Language → add **العربية** first; open MatchSlot | Home, Courts, a club, a booking, the tab bar, Back | The app stays left to right in English; Arabic club names read correctly; dates in English digits | tab bar reversed, back arrows on the right, English text right-aligned |
| 6.11 | Same | Profile → My details → type a name in Arabic, then mixed "Rami الحلو" | The text appears as typed, cursor follows; saved and shown correctly | jumbled order |
| 6.12 | Same, close the app fully and reopen | — | Still left to right | changes after restart |
| 6.13 | iPhone, Settings → General → Language & Region → Arabic first | 6.10–6.12 | Same | as 6.10 |
| 6.14 | Both, back to English | A cold start | Normal | — |

Tests 6.10–6.14 apply only if the left-to-right correction (`aux/090-arabic-ltr`) is in the build. Without it, 6.10 records that the A17 mirrors the app.
