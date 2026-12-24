# MatchSlot closed test (Android): 99tests tester package for c6.1 (Aux, 24 Dec 2026)

> **Superseded by CAMPAIGN-26DEC.md** (final handout, form, campaign plan). Kept for history.

This page supersedes the tester message in TESTER-PACKAGE-094 §1 and ONBOARDING-99TESTS-094 Part B §B2–B7, for the
binary now on Play internal testing (versionCode 2) running the **c6.1 update**. The coordinator part (Part A of
ONBOARDING-99TESTS-094) is unchanged. Nothing here is sent until Paul's GO and Google's approval of the closed track.

Placeholders Paul fills before sending: `<OPT-IN LINK>`, `<BUG FORM LINK>`, each tester's `<CODE>` (T01–T15) and
`<NN>` (the two digits of the code).

---

## Part 1. Tester handout (send as is, one copy per tester)

### Welcome
MatchSlot is an app to book sports courts, find games with other players and find a coach. You are testing a **test
version with invented data**:
- The clubs, games and coaches are not real.
- Nothing you book happens, and nobody pays anything.
- Times are **Lebanon time** (UTC+2), because the test clubs are in North Lebanon.

The test lasts **14 days**. Please stay in it for all 14 days and use MatchSlot on most days, about 10 minutes a day.

Your tester code: **`<CODE>`**. Your test phone number: **+91 00000 000`<NN>`**. Never enter your real phone number.

### 1. Join and install (day 1)
1. On your Android phone, open Play Store → tap your profile picture. Check that it is the **Google account whose
   email you gave to 99tests**.
2. On that phone, open **`<OPT-IN LINK>`** → tap **Become a tester**.
3. Tap **Download it on Google Play** → **Install** "MatchSlot: Book Courts & Play".
   - If it says the app is not available, wait 30 minutes and try again.

### 2. Get the latest test version (one time, 1 minute)
The app downloads a small update by itself the first time it opens.
1. Open MatchSlot and wait until the Home screen shows. Then **close it completely**: open recent apps and swipe
   MatchSlot away.
2. Open MatchSlot again.
3. Go to **Profile** → scroll to **About this app**. It must say:
   - **Version:** 0.9.0 (build 2)
   - **Code:** Update
   - **Update:** `01a2a4ff-c3ff-7a03-822f-2decd8a86dc5`
4. If it still says **Code: Built-in**, close and reopen once more with internet on. If it still says Built-in, report
   it with the form (it matters for the photo test).

### 3. Create your account
1. **Profile** → **Sign in**.
2. Tap **Continue with Google**. A notice that the app is "in testing" is expected: continue.
   - Or type your email → **Email me a code** → type the code from the email.
3. Confirm you are **18 or over** and accept the community rules.
4. In **Profile**, add your **first name** only.

### 4. What to test
Use only clubs with **"(test)"** in their name, the games at those clubs, and the listed test coaches.

**A. Courts**
1. **Courts**: switch between list and map; change town and sport.
2. Open a "(test)" club: look at free times on different days.

**B. Book and cancel**
1. **Courts** → a "(test)" club → **Book** tab.
2. Choose a day and a free time → **Reserve: you pay at the club**.
3. The first time, the app asks for your name and a **contact phone**. Enter **+91 00000 000`<NN>`**.
4. You should see **Confirmed**. **Bookings** shows it.
5. Open it → **Cancel booking**. **Always cancel what you book.**

**C. Games and chat**
1. **Games** → a game at a "(test)" club with a free place → **Join** (or **Ask to join**).
2. Open its chat and say hello. Send a second message; scroll up and down.
3. Leave the game when you're done.

**D. Coaching**
1. **Home** → **Find a coach** → choose a sport → open a test coach.
2. Look at the coach's page. Test coaches cannot be contacted or booked: that is expected.

**E. Profile photo**
1. **Profile** → tap the round picture → **Add photo** → choose a photo **of yourself or of an object**. Never a photo
   of another person, a child or anything private.
2. Adjust the square → **Use photo**. You should see that it was sent and is **waiting for approval**. It is checked
   before others can see it.
3. Later: **Change photo** with another picture, then **Remove photo**.
4. Report anything that says "not sure", "couldn't send", or that takes more than 30 seconds.

**F. Sign out and in**
**Profile** → **Sign out**, then sign in again: your bookings and games are still there.

### 5. Booking at the same time (optional, with another tester)
This checks that two people can never get the same court at the same time.
1. Agree with another tester (in the 99tests channel) on **one club, one day and one free time**, and a minute to tap.
2. Both open that club → **Book** → the same day → both select the **same time**.
3. At the agreed minute, both tap **Reserve** together.
4. Expected: **one** sees **Confirmed**, the other sees **"That slot was just taken."** (or the time disappears).
5. **Whoever got Confirmed cancels it at once.**
6. Report the result either way: both codes, the club, the time, and what each saw.

### 6. Report a problem
1. Use **`<BUG FORM LINK>`** for every problem (one report per problem).
2. If you can, also report it in the app: **Profile** → **Help & Feedback** → **Report an app problem**.
3. Say what you did, what you expected, and what happened.
4. Screenshots and recordings must **not show personal information, passwords, sign-in codes or other apps'
   notifications**. Crop or blur them first.

### 7. Rules
- Only test data: "(test)" clubs, their games, the listed test coaches.
- Never enter your real phone number, a password of another service, or anyone else's information.
- Never upload a photo of another person.
- Be polite in chats; they are visible to other testers.
- **Do not delete your MatchSlot account** until we confirm the test has ended. Ask first.
- **Do not leave the test** in Google Play and **do not uninstall** the app for the 14 days.

### 8. Suggested plan (about 10 minutes a day)
| Days | Try |
|---|---|
| 1 | Install, the update check (§2), sign in, first name |
| 2 | First booking and cancellation (B) |
| 3–4 | Courts list and map, towns, sports, free times (A) |
| 5–6 | Profile photo: add, change, remove (E) |
| 7–9 | Games and chat (C) |
| 10 | Coaches (D); sign out and in (F) |
| 11 | The same-time booking test (§5), if you have a partner |
| 12–13 | Book and cancel on other days; anything that felt confusing |
| 14 | Final look round, and your overall feedback |

---

## Part 2. Bug-report form (Paul creates it as a Google Form; fields in this order)

| # | Field | Type | Required | Notes / choices |
|---|---|---|---|---|
| 1 | Tester code | Short text, pattern `T[0-9]{2}` | yes | never the name or email |
| 2 | Date and time seen (Lebanon time) | Date + time | yes | |
| 3 | Phone model | Short text | yes | e.g. Galaxy A17 |
| 4 | Android version | Dropdown | yes | 12, 13, 14, 15, 16, other |
| 5 | App code shown in Profile → About | Dropdown | yes | `Update 01a2a4ff-c3ff…` / `Built-in` / didn't check |
| 6 | Area | Dropdown | yes | Install/update · Sign-in · Courts and map · Booking · Cancellation · Same-time booking · Games · Chat · Coaches · Profile photo · Notifications · Language/text · Other |
| 7 | Title (one line) | Short text | yes | |
| 8 | Steps (numbered) | Paragraph | yes | |
| 9 | Expected | Paragraph | yes | |
| 10 | What happened | Paragraph | yes | exact message text if any |
| 11 | How often | Dropdown | yes | Every time · Sometimes · Once |
| 12 | Severity (tester's view) | Dropdown | yes | Blocks me · Wrong result · Confusing · Cosmetic |
| 13 | Club / game name involved | Short text | no | test data only |
| 14 | Network | Dropdown | no | Wi-Fi · Mobile data · Changed during the step · Unknown |
| 15 | Screenshot or recording | File upload | no | reminder under the field: "No personal data, passwords, codes or notifications" |
| 16 | Also reported in the app? | Yes / No | no | |
| 17 | Confirmation | Checkbox | yes | "My report contains no personal information, password or sign-in code" |

Settings: collect emails **off**; responses to a private sheet visible to Paul and the 99tests coordinator only. Main
files GitHub issues from it with **tester codes only**.

---

## Part 3. Coordinator notes (additions to ONBOARDING-99TESTS-094 Part A)
- **Update check:** testers must see `01a2a4ff-c3ff…` in Profile → About (§2). A report from "Built-in" means the
  tester ran c6 without the photo fix: ask them to reopen the app with internet on.
- **Fixes during the 14 days:** JavaScript fixes can reach testers as closed-test updates (proven with c6.1), each one
  with Paul's GO. Native fixes need a new build.
- **Account deletion:** only after Paul's written OK, after the test ends.
- **Never share:** reviewer, club-owner or admin credentials; other testers' codes or numbers.
