# MatchSlot closed test — onboarding package for 99tests (planned start 26 Dec 2026)

Part A is for the **testing coordinator** (Paul, with 99tests' coordinator). Part B is the **tester handout**, to be
sent to each tester with their own number. Anything in `<ANGLE BRACKETS>` is a placeholder that does not exist yet and
must be filled before sending; nothing here is invented. The start date is **26 December 2026, subject to Google Play
availability** (Google's review of the closed-testing release decides when the opt-in link works).

---

# PART A — Coordinator

## A0. Message Paul sends to the 99tests coordinator (not sent; Paul sends it when items A1.1–A1.9 are done)
> Subject: MatchSlot – Android closed test from 26 December (14 days)
>
> Hello <coordinator name>,
>
> Thank you for running the MatchSlot closed test. Summary:
> - App: MatchSlot (court booking, finding players and games, finding coaches), Android, installed from Google Play
>   as a closed test. Android 7.0 or newer.
> - Start: 26 December 2026 if Google Play has approved the test by then; otherwise the day it does. Duration: 14
>   consecutive days. Testers: 15–20 (at least 12 must stay opted in for all 14 days).
> - Environment: invented test data only (clubs, games, coaches). No real bookings, no payments, no visits.
> - What we need from you: the testers' Google-account emails (the account used on their Android phone) by
>   <date>, and a tester code T01–T20 per tester. Please keep the mapping code → person on your side only.
> - Each tester gets the attached handout with their own code and test phone number.
> - Feedback: the in-app "Report an app problem" and your bug form. Severity and template are in the handout.
> - Please do not share any account other than the tester's own, and do not forward this app outside the test group.
>
> Opt-in link: <OPT-IN LINK> (sent when Google publishes the test).
> Contact: matchslot.contact@gmail.com
>
> Paul Saad

## A0b. Facts for the coordinator
| Item | Value |
|---|---|
| Application | MatchSlot: Book Courts & Play (`app.matchslot.mobile`), Android only |
| Devices | any Android phone with Android 7.0 (API 24) or newer and Google Play; tablets work but are not targeted |
| Install | Google Play closed test: opt-in link, then install from Play |
| Duration | 14 consecutive days opted in; ~10 minutes of real use on most days |
| Testers | 15–20; minimum 12 for the full 14 days |
| Environment | MatchSlot test database with six invented clubs, six test coaches, invented games and walk-in customers |
| Support | matchslot.contact@gmail.com; answers within one working day over the holidays (Main/Aux triage, Paul for decisions) |
| Completion | 14 days opted in + the scenarios of B6 done + at least the final feedback (day 14) |

## A1. Readiness checklist before 26 Dec
| # | Item | Owner | State |
|---|---|---|---|
| 1 | Legal pages published at matchslot.app (privacy, terms, delete-account) | Paul + Main | open |
| 2 | ct-094 test clubs, coaches and games created and verified; exposure check passed | Main, Paul's GO | **done**: setup #428 PASS (verify 14/14) and exposure_audit #429 PASS, both at int `9201bb0c`, 20 Dec |
| 2b | `ct_094_refresh` R1 after the builds (≈24–26 Dec), R2 ≈2 Jan (keeps 14 days of slots, walk-ins and games) | Main, Paul's approval each time | planned. **Proven safe for testers' data:** `fix/094-ct-refresh-balance` `df44d41d`, preservation rehearsal 33/33 (byte-identical tester footprint through T, T, T+7, T+14 and an interrupted run; races with bookings, cancellations, game posts/joins; a second concurrent refresh adds nothing) |
| 3 | F1 (closed-test app uses the staging website) accepted by Main, consolidated candidate accepted, `release/closedtest` moved | Main, Aux, Paul's GO | F1 accepted; c3 accepted by Main (09:58Z); final candidate c4 `614a0665` (c3 + crash-report fix F4) **accepted by Main 10:30Z, frozen**; waiting for Paul's GO |
| 4 | Free checks-only, build GO, **fresh** database attestation right before the build (READINESS-094 §2a), Android build, artifact check | Aux, Main, Paul | open |
| 5 | Play Console: app content, closed-testing track, tester email list, countries **India + Lebanon**, release reviewed by Google | Paul | open (Google decides the review time) |
| 6 | Paul's Galaxy A17 acceptance (DEVICE-ACCEPTANCE-093, rows A1–A12) | Paul | open |
| 7 | 99tests sends the testers' **Google-account emails** and assigns codes T01–T20 | 99tests | open |
| 8 | Phone numbers T01–T20 cleared | Main | **done**: Main confirmed 20 Dec 09:58Z that #427's check matched `+91 00000 00000…99` (0 in use) and setup #428 set no phone on any test account |
| 9 | Fill the remaining placeholders in Part B: `<OPT-IN LINK>` (from Play Console after Google's review) and `<99TESTS BUG FORM>` | Paul | open |
| 10 | Send each tester Part B with their own code and number (B0) | Paul / 99tests | after 1–9 |

## A2. Phone numbers (synthetic, closed test only)
Each tester enters **their own** number when the app asks for a contact phone before the first court booking. A number
can belong to only one MatchSlot account, so numbers must never be shared. These numbers are not real subscribers
(Indian numbers starting `+91 0` are not allocated), nothing is ever sent to them, and they are used only in this test.

| Code | Number | Code | Number |
|---|---|---|---|
| T01 | +91 00000 00001 | T11 | +91 00000 00011 |
| T02 | +91 00000 00002 | T12 | +91 00000 00012 |
| T03 | +91 00000 00003 | T13 | +91 00000 00013 |
| T04 | +91 00000 00004 | T14 | +91 00000 00014 |
| T05 | +91 00000 00005 | T15 | +91 00000 00015 |
| T06 | +91 00000 00006 | T16 | +91 00000 00016 |
| T07 | +91 00000 00007 | T17 | +91 00000 00017 |
| T08 | +91 00000 00008 | T18 | +91 00000 00018 |
| T09 | +91 00000 00009 | T19 | +91 00000 00019 |
| T10 | +91 00000 00010 | T20 | +91 00000 00020 |

All twenty numbers are cleared for use (item 8). If a tester ever sees "number already used", tell Main; nothing is
sent to these numbers (MatchSlot has no SMS sender).

Keep the mapping code → tester (name/email) **only** in 99tests' or Paul's private sheet; MatchSlot documents and GitHub
issues use the code only.

## A3. Google Play participation rules (for the coordinator)
- Testers join by opting in with the Google account whose email is on the closed-testing email list.
- **Continuity:** Google counts testers who stay opted in continuously. Keep at least 12 opted in for 14 consecutive
  days. A replacement tester starts their own 14 days; they do not inherit another tester's history. With 20 testers
  there is margin for drop-outs.
- Leaving the Play test (Play Store → MatchSlot → "Leave the program") and deleting a MatchSlot account are different
  things; neither is allowed before Paul confirms the end.
- Weekly: screenshot Play Console → Testing → Closed testing → Testers (opt-in count) for the evidence file
  (TESTER-PACKAGE-094 §4). Google's production-access decision is Google's; nothing here guarantees it.

## A4. Feedback triage (one intake)
In-app reports reach the staging admin Reports page; 99tests' form reaches Paul. Main files them as GitHub issues
(`ct:feedback`, `S1-blocker`…`S4-cosmetic`, `area:*`) with the tester **code only**: no names, emails, chat text,
codes or unredacted screenshots in issues. Owners: backend/website/test data → Main; app screens and behaviour → Aux.

## A5. Why lesson booking and coach contact are not in this test
| What | Why | Kind |
|---|---|---|
| **Players booking a lesson in the app** | Does not exist by design. In MatchSlot a player and a coach agree a lesson directly (WhatsApp); the coach then records it in the app for that client, and the player sees it in My lessons with its lesson chat. There is no "book a lesson" button to test. | Product design, not unfinished work |
| **Contacting a test coach** | Test-data choice (decision C1): the six test coaches have **no WhatsApp number**, so the button shows "This coach has not shared a contact number yet." Giving them a number would send testers' messages to a real phone. The button itself works for coaches with a number. | Intentional closed-test restriction |
| **The coach side (clients, recorded lessons, lesson chat)** | Testers can't become coaches: coach applications go to the real admin review queue, and the fixture deliberately gives the test coaches no clients or lessons (verify check 11), so no tester data is linked to them. | Intentional closed-test restriction |
| **Push notifications** | Switched off for the closed-test build by Paul's decision (18 Dec); the app never asks for permission. Enforced in the app (`pushOn` is false on the `closedtest` channel) and by the build's feature-scope check. | Intentional closed-test restriction |
| **Payments** | No real payments until the booking workflow is stable (project rule); the clubs are "pay at the club". | Intentional release restriction |
Optional later (C1): give one test coach a WhatsApp number Paul controls, so the contact button can be tried. Not planned for 26 Dec.

---

# PART B — Tester handout (send with the tester's code and number)

## B0. Your details
- Your tester code: **`<T__>`**
- Your MatchSlot test phone number: **`<+91 00000 000__>`** (from the table; not your real number)
- Test start: **26 December 2026** (if Google Play is not ready that day, we tell you the new date), for **14 days**
- Join link: **`<OPT-IN LINK>`**

## B1. What MatchSlot is, and what this test is
MatchSlot is an app for booking sports courts, finding other players and games, and finding coaches. You are testing a
**test version with invented data**. The clubs, games and coaches are not real. **No booking is real, nobody pays, and
you never go anywhere.** Times in the app are **Lebanon time** (3½ hours behind India), because the test clubs are set
in North Lebanon.

## B2. Install (day 1, about 5 minutes)
1. On your Android phone, open the **Play Store**, tap your profile picture, and make sure the Google account shown is
   the **one whose email you gave to 99tests**. If not, switch to it.
2. On that phone, open **`<OPT-IN LINK>`** and tap **Become a tester**.
3. Tap **Download it on Google Play** (or search Play for "MatchSlot: Book Courts & Play") and tap **Install**.
   If it says the app is not available, wait 30 minutes and try again.
4. Open **MatchSlot**. You should see the name "MatchSlot" and the green MatchSlot icon.

## B3. Create your account (about 5 minutes)
1. Tap **Profile** (bottom right) → **Sign in**.
2. Tap **Continue with Google** and choose your account. A Google notice that the app is "in testing" is expected:
   continue. (Or type your email, tap **Email me a code**, and type the code from the email; if no code arrives in
   2 minutes, check spam, then use Google instead.)
3. Confirm that you are **18 or over**, and accept the community rules.
4. In **Profile**, add your **first name**. A profile photo is optional (no photos of other people).
5. Before your first booking the app asks for a **contact phone**: type **your test number from B0**, exactly as given.

## B3b. If something goes wrong at the start
| Problem | What to do |
|---|---|
| The link says "not available" or "you are not a tester" | Check you are signed in to Play with the email you gave 99tests (Play → profile picture). Wait 30 minutes after joining. Still failing: tell your coordinator the email you used |
| Play says "Your device isn't compatible" | Note your phone model and Android version (Settings → About phone) and tell your coordinator; do not sideload the app from elsewhere |
| No sign-in code by email | Wait 2 minutes, check Spam/Promotions; or use Continue with Google. Never forward the code to anyone |
| "Number already used" when entering your test phone | Check you typed your own number from B0; if it is right, tell your coordinator (you will get a spare number) |
| The app closes on start | Open it again once; if it closes again, report "Blocker" with your phone model and Android version |
| You see no clubs | Courts → clear the "Club or town" search and choose "All sports"; check your internet; report it if still empty |

## B4. What you can test
**Turned on in this test — please try these:**
| Area | Where |
|---|---|
| Browse clubs (list and map), sports, towns, free times | **Courts** |
| Book a court and cancel it | **Courts** → a club → **Book**; then **Bookings** |
| Find players for a booking | **Bookings** → your booking → **Find players** (posts a game) |
| Find and join games | **Games** → a game → **Join** / **Ask to join** |
| Game chat | inside a game you joined |
| Your activity (requests, messages, changes) | the bell on **Home**, or **Profile** → **Activity** |
| Browse coaches (lessons, prices, qualifications) | **Home** → **Find a coach** |
| Profile photo (choose, take with the camera, crop, change, remove) | **Profile** → tap your photo |
| Report a problem / report a message, game or coach | **Profile** → **Help & Feedback**; **Report** buttons |

**Not in this test (please don't expect them):**
- **Push notifications** are switched off: the app never asks to send notifications. Use the bell/Activity instead.
- **Booking a lesson**: players don't book lessons in MatchSlot (you agree them with the coach directly), and the test
  coaches have no contact number. You can look at coaches; you can't contact them.
- **Payments**: there are none. "Reserve: you pay at the club" means nothing is paid in the app.
- **Registering a club or applying as a coach**: please don't; these go to a real review queue.

## B5. Use only the test data
Use only these six invented clubs (all marked "(test)", address "Test club, not a real venue"), their games and the six
test coaches. Clubs are in North Lebanon; nobody goes there.

| Club | Town | Courts | Cancel up to |
|---|---|---|---|
| North Coast Padel (test) | Batroun | Padel ×3 | 6 h before |
| Mina Racquet Club (test) | Tripoli | Padel ×2, Tennis ×2 | 12 h before |
| Koura Tennis Courts (test) | Amioun | Tennis ×3 | 24 h before |
| Zgharta Five-a-side (test) | Zgharta | Football ×2 | 24 h before |
| Chekka Sports Hub (test) | Chekka | Padel ×2, Squash, Football | 6 h before |
| Kousba Padel Garden (test) | Kousba | Padel ×2 | 6 h before |

All clubs: book 60–120 minutes, up to 14 days ahead; at most 3 upcoming bookings each (2 at the football club). Some
evening times are already taken by invented customers; most are free. Each club has open games posted by test players;
you can join them at once.

Test coaches (in **Find a coach**): Rami (padel, Batroun), Lina (tennis, Amioun), Karim (football, Zgharta), Maya
(padel and tennis, Tripoli), Georges (squash, Chekka), Nour (padel, Kousba).

You may also see "Batroun Padel & Tennis Club", marked "Demo club, not a real venue": a demo club, also invented. Please
leave it alone. If you see any other club without "(test)" in its name, **do not book or join there**; tell us its name.

## B6. The 14-day programme (about 10 minutes a day)
Each day has a short task list. Please report what is confusing or broken, not only crashes. Your coordinator tells you
your **group (A, B or C)**; groups use different clubs on busy days so you don't all chase the same courts.

| Group | Main clubs |
|---|---|
| A | North Coast Padel (test), Kousba Padel Garden (test) |
| B | Mina Racquet Club (test), Koura Tennis Courts (test) |
| C | Zgharta Five-a-side (test), Chekka Sports Hub (test) |

| Day | Tasks | You should see |
|---|---|---|
| 1 | Install, sign in, profile (B2–B3). Look around every tab: Home, Courts, Games, Bookings, Profile | each tab opens; your first name on Profile |
| 2 | **Courts:** list and map; change sport and town; search; open each club of your group | clubs, prices and free times |
| 3 | **Book:** one court at a group club, 60 minutes, 2+ days ahead → Reserve: you pay at the club | "Confirmed"; the booking in Bookings |
| 4 | **Bookings:** open yesterday's booking → Cancel booking. Then look at that day again in Courts | it leaves upcoming bookings; the time is free again |
| 5 | **Games:** join an open game at a group club (Join / Ask to join); then book a court and use Find players to post your own game | you are in the game; your game is listed |
| 6 | **Chat:** in a game you joined, send two messages; then **Leave game** on one game | messages in order; you are out of the game |
| 7 | **Profile photo:** add one from the gallery, crop, Use photo; then Take a photo (the camera is asked for now); then Remove photo | photo, then initials. Only a photo of yourself or an object |
| 8 | **Coaches:** Home → Find a coach; filter by sport and level; open two coaches | lessons, prices, hours; "has not shared a contact number yet" |
| 9 | **Activity:** open the bell and the chat icon on Home after days 5–6; read items | counts go down when read |
| 10 | **Weak network:** turn on flight mode, open Courts and a game, then turn it off; leave the app in the background for 10 minutes and return | clear "offline"/retry messages; data comes back; nothing duplicated |
| 11 | **Variety:** book a different sport or a 90/120-minute slot at another group club, then cancel it | durations offered as the club allows |
| 12 | **Safety and privacy:** report one game message from a test player (choose "Something else", write "test report"); Profile → Account and privacy: read the options (do not delete) | report sent; settings readable |
| 13 | **Re-check** anything you reported earlier (has it changed?) and repeat any task that felt confusing | — |
| 14 | **Final:** sign out and in again (bookings still there); cancel every remaining booking; send the final feedback (what you liked, what was hard, what was missing) | — |

**Optional exploring (any day):** try anything else in the app that is turned on (B4), with test data only.
Optional race test with another tester: both pick the **same** free time at the same "(test)" club and tap Reserve
together; one sees "Confirmed", the other "That slot was just taken". **Whoever got "Confirmed" cancels it.**

**Not part of the test:** push notifications (off), payments (none), contacting a coach or booking a lesson (not
possible here), registering a club or applying as a coach (real review queue).

**Rules:**
- The clubs, games and coaches are invented: never go to a club, never call or message any number shown, never pay.
- Never upload another person's photo or personal details, and never share passwords or sign-in codes.
- Don't delete your account and don't leave the test before day 14 unless your coordinator says so.
- Don't contact people outside the test through the app; reports go to MatchSlot only.

## B7. Reporting a problem
Report in the app (**Profile** → **Help & Feedback** → **Report an app problem**) **and** in `<99TESTS BUG FORM>`:

```
Tester code:            T__
Phone model:            (e.g. Samsung Galaxy A15)
Android version:        (Settings → About phone → Software information)
MatchSlot version:      (Play Store → MatchSlot → About this app)
When:                   date and time, and whether India or Lebanon time
Where in the app:       (e.g. Courts → club → Book)
Steps:                  1. … 2. … 3. …
Expected:               what should have happened
Actual:                 what happened
How often:              always / sometimes / once
Severity:               Blocker / High / Medium / Low
Screenshot/recording:   attached, redacted (see below)
```
**Severity:** **Blocker** — the app can't be used, something looks unsafe, or a booking happened that shouldn't
(two people on the same time, someone else's data). **High** — an important thing fails (sign-in, booking, cancel,
joining, chat). **Medium** — partly works, or confusing. **Low** — looks wrong but works.
**Never include** passwords, sign-in codes, your email address, your real phone number, other people's names or
messages, or other apps' notifications. Crop or blur them before sending.

## B8. Staying in the test for 14 days
- Stay opted in: **don't leave the program** in Google Play and **don't uninstall** the app during the 14 days.
- Open MatchSlot on most days and do the day's scenario.
- **Don't delete your MatchSlot account** until we tell you the test has ended. Then: **Profile** → **Account and
  privacy** → **Delete my account**.
