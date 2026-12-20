# MatchSlot closed test — onboarding package for 99tests (target start 26 Dec)

Part A is for the **testing coordinator** (Paul, with 99tests' coordinator). Part B is the **tester handout**, to be
sent to each tester with their own number. Anything in `<ANGLE BRACKETS>` is a placeholder that does not exist yet and
must be filled before sending; nothing here is invented.

---

# PART A — Coordinator

## A1. Readiness checklist before 26 Dec
| # | Item | Owner | State |
|---|---|---|---|
| 1 | Legal pages published at matchslot.app (privacy, terms, delete-account) | Paul + Main | open |
| 2 | ct-094 test clubs, coaches and games created and verified; exposure check passed (incl. "Batroun Padel & Tennis Club") | Main, Paul's GO | open (setup #428 waiting for Paul's approval; then the exposure check; #427: 0 phone collisions) |
| 3 | F1 (closed-test app uses the staging website) accepted by Main, consolidated candidate accepted, `release/closedtest` moved | Main, Aux, Paul's GO | F1 **ACCEPTED** by Main (20 Dec 09:33Z); consolidated candidate after the exposure check; int expected `9201bb0c` |
| 4 | Free checks-only, build GO, database proof, Android build, artifact check | Aux, Main, Paul | open |
| 5 | Play Console: app content, closed-testing track, tester email list, countries **India + Lebanon**, release reviewed by Google | Paul | open (Google decides the review time) |
| 6 | Paul's Galaxy A17 acceptance (DEVICE-ACCEPTANCE-093, rows A1–A12) | Paul | open |
| 7 | 99tests sends the testers' **Google-account emails** and assigns codes T01–T20 | 99tests | open |
| 8 | Phone numbers T16–T20: confirm no existing use of `+91 00000 00016…20` (the 20 Dec check covered the `+91 00000 000NN` range; Main to confirm 16–20 were included) | Main | open |
| 9 | Fill the placeholders in Part B: `<OPT-IN LINK>`, `<TEST CLUB NAMES>`, `<99TESTS BUG FORM>`, `<START DATE>` | Paul | open |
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

---

# PART B — Tester handout (send with the tester's code and number)

## B0. Your details
- Your tester code: **`<T__>`**
- Your MatchSlot test phone number: **`<+91 00000 000__>`** (from the table; not your real number)
- Test start: **`<START DATE>`**, for **14 days**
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
- **Booking a lesson** with a coach is not something players do in the app, and the test coaches have no contact
  number: you can look at coaches but not contact or book them.
- **Payments**: there are none. "Reserve: you pay at the club" means nothing is paid in the app.
- **Registering a club or applying as a coach**: please don't; these go to a real review queue.

## B5. Use only the test data
Use only clubs with **"(test)"** in their name — `<TEST CLUB NAMES>` — the games at those clubs and the listed test
coaches. A club marked "Demo club, not a real venue" may also appear; please leave it alone. If you see any other club
without "(test)" in its name, **do not book or join there**; tell us its name.

## B6. Scenarios (about 10 minutes a day)
| Day | Do | You should see |
|---|---|---|
| 1 | B2, B3. Then **Courts** → a "(test)" club → **Book** → a day 2+ days ahead → a free time → **Reserve: you pay at the club** | "Confirmed" |
| 1 | **Bookings** → open it → **Cancel booking** | it leaves your upcoming bookings; the time is free again |
| 2 | Book again → open the booking → **Find players** → post the game | your game appears in **Games** |
| 3–4 | **Courts**: list and map, change sport and town, look at different days | free times change by day |
| 5–6 | **Games** → join a game at a "(test)" club → open its chat → send a message | your message appears |
| 7 | Leave a game you joined (**Leave game**) | you are no longer in it |
| 8 | **Profile** → photo → choose a photo → crop → **Use photo**; later **Change photo** and **Remove photo** | photo shown, then initials |
| 9 | **Take a photo** the first time | the app asks for the camera only now |
| 10 | **Home** → **Find a coach** → filter by sport → open a coach | lessons and prices; "has not shared a contact number" |
| 11–12 | Check the bell / **Activity** after joining or leaving games | your requests and changes are listed |
| 13 | Sign out and sign in again | your bookings and games are still there |
| 14 | Anything that felt confusing again; send overall feedback | — |
Optional, with another tester: both choose the **same** free time at the same "(test)" club and tap Reserve together.
One sees "Confirmed", the other "That slot was just taken." **Whoever got "Confirmed" cancels it.**
Please cancel every booking you make before the end of the test.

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
