# External Android test, 26–27 Dec: readiness, Play Console steps, tester package, form, campaign (Aux, 24 Dec)

Release under test: **versionCode 2 (c6, EAS d4be291c)** on Google Play, running the **c6.1 update** (Android
`01a2a4ff-c3ff-7a03-822f-2decd8a86dc5`, published 23 Dec 22:22Z; photo upload fixed, confirmed by Paul on both phones).
No new AAB. Nothing in this page is sent, submitted or promoted without Paul's GO.

**Status 24 Dec evening: FINAL.** The package contains no privileged account, password or other person's data. The staging candidate for builds 6/7 (`a9737e4b`, frozen) does not change the closed test: testers get c6 + c6.1. Only the four placeholders remain to fill: `<OPT-IN LINK>`, `<FORM LINK>`, `<CODE>`, `<NN>`.

### Release checklist (updated 24 Dec late, Paul's confirmations)
| Item | State |
|---|---|
| Google OAuth consent screen: In production | **DONE** (Paul). So A5 is no longer a gate: with basic scopes, any Google account signs in |
| Resend usage checked | **DONE** (Paul) |
| Staging e-mail limit | **DONE: 30 an hour already set. Do not change it** (Paul) |
| Photo upload on c6.1 (A17 and iPhone 11) | **DONE** (S8, T8a) |
| Staging data operations (E3a, E2, E3b, E4, E5, E6) | **DONE** (Main, 24 Dec 20:15–22:16Z): refresh verify 14/14; 6 test clubs, 260 walk-ins to 6 Jan, 36 open games; reviewer account and demo club OK; photo uploads ON |
| Exposure audit E4 (51675617052) | **DONE with one accepted exception** (Paul): 1 test message by Paul's account in the Koura Tennis Courts (test) game of Fri 25 Dec 19:00. No further cleanup |
| S2 no notification question | **verified in code** (c6.1 `1fd2cae6`): the closed-test channel turns push off (`lib/push/switch.ts`), and the only prompt paths (`lib/push/prompt.ts`, `app/notifications.tsx`) return before asking. Target API 36: Android never asks by itself |
| S9 legal links | **verified in code**: `lib/legal.ts` opens `https://matchslot.app/privacy` and `/delete-account`, live since 22 Dec 13:44Z |
| S10 still signed in after reopening | **verified in use**: the c6.1 update only starts after a full close and reopen, and Paul then uploaded photos while signed in |
| R1 reviewer sign-in in the closed-test app | **DONE** (Paul, 25 Dec) |
| External Google sign-in (an account outside the project) | **first-tester check** (WS3a): the consent screen being In production doesn't prove it; the first two testers prove it before the other 13 are invited |
| Play Console setup | **DONE** (Paul, 25 Dec): 11/11 complete; India and Lebanon; tester list saved with Paul's account. The 15 tester e-mails are added when 99tests sends them, and need no new review |
| `GO PROMOTE closedtest c6` | **GIVEN** (Paul, 25 Dec): existing versionCode 2, no rebuild. Paul does steps C4–C7, including the submission to Google |
| 99tests: opt-in link, form link, handout | outstanding, after the promotion |
| c6.1 / `release/closedtest` `1fd2cae6` | frozen |

---

## WS1. Acceptance items, classified

| Item | What | State | Class |
|---|---|---|---|
| S1 | Play install, name, icon, version | PASS 23 Dec | **done** |
| S3 | Courts shows the "(test)" clubs | PASS | **done** |
| S4 | Continue with Google (Paul's account) | PASS | **done** (but see A5 below) |
| S5 | Email me a code, new account, 18+ and rules | PASS | **done** |
| S6 | Reserve and cancel | PASS | **done** |
| S7 | Game chat message appears once | PASS | **done** |
| S8 | Photo from the library | PASS on c6.1 (A17 and iPhone 11) | **done** |
| S2 | No notification prompt in the first minute | not run | **mandatory before Android testing** (Data safety and listing say no notifications in this build) |
| S9 | Profile → Privacy policy, Deleting your account open the 22 Dec pages | partial | **mandatory before Android testing** (Play policy links) |
| S10 | Close from recent apps, reopen: still signed in, photo still there | not run | **mandatory before Android testing** (testers reopen daily) |
| R1 | Reviewer password sign-in in the closed-test app, then sign out | not run | **mandatory before Google's review** (App access must work) |
| A5 | Continue with Google with an account that is not a test user | consent screen In production (Paul, 24 Dec) | **done as a gate**; the first testers' sign-ins confirm it |
| S8b | "Take a photo" (camera) once | not run | optional (testers can use the library) |
| P2–P5, P7 | camera, replace/remove, large photo on mobile data, Wi-Fi off mid-upload, second account sees the photo | not run | optional quality checks |
| T1 | TestFlight install | PASS | **done** |
| T8a | iPhone photo from the library | PASS on c6.1 | **done** |
| T2–T7, T9 | iPhone: no prompt, test clubs, Apple and Google sign-in, reserve and cancel, chat, reopen | not run | **mandatory before wider iOS testing** |
| T8b, P1, P6 | iPhone HEIC and camera; app sent to the background mid-upload | not run | **mandatory before wider iOS testing** |

### Paul's one remaining phone check (Galaxy A17, about 2 minutes): R1
1. MatchSlot → **Profile** → **Sign out** (if signed in).
2. **Sign in** → the password sign-in link at the bottom → reviewer e-mail `matchslot.contact+demo-reviewer@gmail.com` and the password you keep.
3. You should land signed in; **Profile** shows the club entry **Cedars Sports Club (demo)**.
4. **Profile → Sign out.** Sign back in with your own account if you want.

If it fails, write down what you saw: Google's reviewer would hit the same, so the promotion waits.

---

## WS2. Google Play: what is done and what is left

| Item | State | Evidence or action |
|---|---|---|
| AAB in the library: versionCode 2 | **done** | uploaded 23 Dec to Internal testing; installed on the A17 |
| Privacy policy URL | **done** (page live) | `https://matchslot.app/privacy` (22 Dec). In the console: confirm it is entered |
| Account deletion URL | **done** (page live) | `https://matchslot.app/delete-account`. In the console: confirm it is entered in Data safety |
| App content: App access | **action** | "All or some functionality is restricted" → add the reviewer instructions (below) |
| App content: Ads | confirm | No |
| App content: Content rating | confirm | questionnaire done or to do; answers in STORE-093 |
| App content: Target audience | confirm | 18 and over |
| App content: Data safety | confirm | answers in STORE-093 §5b; unchanged by c6.1 (the photo still goes to the same server) |
| App content: Government, financial, health apps | confirm | No |
| App content: Advertising ID | confirm | No |
| Store listing | confirm | name, short and full description, 512 icon, 1024×500 graphic, ≥2 phone screenshots (test data only) |
| Countries: India and Lebanon (closed track) | **action** | at promotion, step C3 |
| Testers' e-mail list | **action** | waiting for 99tests (15 Google e-mails) |
| Release notes | ready | text below |
| Send for review | **action** | after your GO |
| Opt-in link | after review | copy from the track page |

### Exact sequence (Play Console, on a computer)

**A. Google Cloud consent screen: DONE (In production, Paul, 24 Dec).**

**B. Check App content (Play Console → MatchSlot → Policy and programs → App content)**
1. Every row should say **Completed** (green). Open any row that does not.
2. **App access** → **Manage** → "All or some functionality in my app is restricted" → **Add new instructions**:
   - Name: `Reviewer`
   - Username: `matchslot.contact+demo-reviewer@gmail.com`
   - Password: (paste the reviewer password you keep; never send it to anyone else)
   - Any other information: `Open Profile, tap "Sign in", then the password sign-in link at the bottom. All clubs marked "(test)" and "Cedars Sports Club (demo)" are fictional test data.`
   - **Save**.
3. **Data safety**: open it and check the "Delete account URL" field shows `https://matchslot.app/delete-account`. Do not change other answers.

**B2. Store listing (Grow → Store presence → Main store listing)**: name `MatchSlot: Book Courts & Play`; short description `Book courts, find players and coaches in Lebanon, and run your club or lessons.`; full description STORE-091 §4; icon `docs/release/090-expanded/play/MatchSlot_Play_Icon_512.png`; feature graphic `docs/release/090-expanded/play/MatchSlot_Play_Feature_1024x500.png`; category Sports; contact `matchslot.contact@gmail.com`.
- **Screenshots: 2 minimum (up to 8)**, PNG or JPEG, from the closed-test app on the A17 (1080×2340 fits Play's rules: sides 320–3840 px, at most 2.3:1). Take them with the volume-down + power buttons on: **Courts** (the "(test)" clubs) and a **club's day** with free times. Before uploading, check each: no real person's name or photo, no notifications in the status bar, nothing cut off.

**B3. Pre-launch report** (Test and release → Testing → Pre-launch report → Settings): leave it on, **without** sign-in credentials, so Google's robot stays signed out and creates nothing on staging.

**C. Promote versionCode 2 (only after your GO "GO PROMOTE closedtest c6")**
1. **Test and release → Testing → Closed testing** → **Create track** (if none) → name `99tests`.
2. Track `99tests` → **Testers** tab → **Create email list** → name `99tests` → paste the 15 e-mails, one per line → **Save** → tick the list → **Feedback URL or email**: `matchslot.contact@gmail.com` → **Save**.
3. **Countries / regions** tab → **Add countries / regions** → tick **India** and **Lebanon** → **Save**.
4. **Create new release** → **Add from library** → select **2 (0.9.0)** → **Add to release**. If the page offers to upload a file, stop: nothing is uploaded.
5. Release name: `0.9.0 (2) closed test`. Release notes (English):
   `Test version for invited testers. Uses test data only; nothing booked is real.`
6. **Next** → the summary must say **1 app bundle, version code 2**, no errors → **Save** → **Start rollout to Closed testing**.
7. **Publishing overview** → **Send changes for review**.

**D. After Google approves (hours to a few days)**
1. Track `99tests` → **Testers** → **Copy link**. Open it yourself on the A17: it says you are a tester.
2. Give the link to the 99tests coordinator with the handout (WS3) and the form link (WS4).

---

### What only Paul provides (nothing else is needed from him for the submission)
1. R1: the 2-minute reviewer sign-in check above.
2. Two screenshots (B2) and the Store listing / App content check (B, B2). The reviewer password goes only into App access.
3. The 15 testers' Google e-mails, from 99tests (C2).
4. **`GO PROMOTE closedtest c6`**: steps C1–C7. Nothing is uploaded; versionCode 2 is taken from the library.
5. After Google approves: the opt-in link and the form link to 99tests with the handout, inviting T01 and T02 first (WS3a).

## WS3. Tester handout (final text; send one copy per tester)

Replace `<OPT-IN LINK>`, `<FORM LINK>`, `<CODE>` (T01–T15) and `<NN>` (the two digits) before sending.

> **MatchSlot closed test, welcome**
>
> MatchSlot is an app to book sports courts, join games and find a coach. This is a **test version with invented
> data**: clubs, games and coaches marked "(test)" are not real, nothing you book happens, and nobody pays.
> Times are Lebanon time (UTC+2).
>
> Your tester code: **`<CODE>`**. Your test phone number: **+91 00000 000`<NN>`**. Never enter your real number.
>
> The test lasts **14 days**: please **stay opted in, keep the app installed, and open it every day or two**.
>
> **1. Install**
> 1. On your Android phone, make sure Google Play uses the Google account you gave 99tests.
> 2. Open **`<OPT-IN LINK>`** on that phone → **Become a tester** → **Download it on Google Play** → **Install**.
>
> **2. Get the latest test version**
> The first time MatchSlot opens, it may download an update in the background. **A downloaded update starts the next
> time the app is opened.** So: open MatchSlot, wait for the first screen, close it completely (recent apps → swipe it
> away), and open it again. Then go to **Profile → About this app**:
> - **Code: Update** and **Update: 01a2a4ff-c3ff-7a03-822f-2decd8a86dc5** → you have the current version.
> - **Code: Built-in** → the update has not started yet. Check your internet, then close and reopen MatchSlot again.
>   It can take a few tries. If it still says Built-in after a day, tell us (form area "Install / update").
>
> **3. Sign in**
> **Profile → Sign in → Continue with Google** (recommended), or type your e-mail → **Email me a code** → enter the
> code. If you see "Too many requests", try again an hour later or use Google. Confirm you are 18 or over and accept
> the rules. Add your **first name** only. When asked for a contact phone, enter **+91 00000 000`<NN>`**.
>
> **4. Your test plan**
> 99tests gives you your own list of tasks for each day (it differs between testers, so the whole app gets tested).
> Use only these test clubs, their games and the test coaches:
> North Coast Padel (test), Batroun · Mina Racquet Club (test), Tripoli · Koura Tennis Courts (test), Amioun ·
> Zgharta Five-a-side (test), Zgharta · Chekka Sports Hub (test), Chekka · Kousba Padel Garden (test), Kousba.
> Coaches (view only; they can't be messaged): Rami, Lina, Karim, Maya, Georges, Nour.
> Any club, game or person **without** "(test)" is outside the test: don't book, join or message it.
>
> **5. Rules**
> - Test data only. Never use your real phone number, other people's details, or a photo of another person.
> - Be polite in chats; other testers read them.
> - **Do not delete your MatchSlot account** and do not leave the test until we confirm it has ended.
> - Screenshots and videos must not show personal information, passwords, sign-in codes or other apps' notifications.
>
> **6. Report a problem**
> Use **`<FORM LINK>`** (one report per problem). You can also use **Profile → Help & Feedback** in the app.

The package contains no privileged account, password, secret, or other person's data. The reviewer, club-owner and
admin accounts are never given to testers.

---

## WS3b. Tester identity, accounts and the opt-in count
**Codes:** 99tests assigns T01–T15, one per person. The code appears in every form report and in the daily report. Aux and Main never use names or e-mails on #517.

**Test accounts:** each tester creates their own MatchSlot account in the app, with the Google account they gave 99tests (or an e-mail code):
- first name only;
- phone `+91 00000 000NN`, where NN = their code's number (T07 → 07).

No shared or pre-made account is handed out. The 14 fixture sign-ins, the reviewer, owner and admin accounts are never given to testers.

**Invited ≠ opted in ≠ active.** Three different numbers:
| Count | Source | Who reads it |
|---|---|---|
| Invited | the e-mail list on the closed track (15) | Paul, Play Console → Closed testing → Testers |
| **Opted in** (the one Google's production rule counts: 12 for 14 continuous days) | Play Console → **Dashboard → "Apply for production"** progress, which shows opted-in testers and days; plus each tester's own screenshot of the opt-in page saying "You are a tester" (form area "Install / update", day 1) | Paul reads the Dashboard; Aux tracks the screenshots per code |
| Active | the daily report: who opened the app and did the day's tasks | 99tests → Aux |

**Daily roster (Aux, in the daily report):** per code: invited date, opt-in screenshot (yes/no), installed, last active day.
- A tester who leaves the test or uninstalls is flagged the same day.
- 99tests replaces them early, because a replacement's 14 days start on its own opt-in day.
- The Dashboard's number is the authority. If it shows fewer than 12 opted in, Aux tells Paul and 99tests that day.

## WS3a. First-tester sign-in check (external Google accounts)
The consent screen is In production. That makes outside sign-in expected, not proven. So:
1. After the opt-in link exists, the 99tests coordinator invites **T01 and T02 only**, with the handout.
2. Each installs, opens MatchSlot twice (update), and signs in with **Continue with Google**. They report through the form, area "Sign-in", title `First sign-in OK` or the message they saw.
3. **Both reach the home screen → invite T03–T15.**
   **Either fails →** stop inviting. The two testers can use **Email me a code** meanwhile (limit 30 an hour, already set). Main and Aux look at the failure before anyone else is invited.

No real-person data is involved: the check uses the testers' own accounts, and nothing else is collected.

## WS4. Bug-report form (Google Form)

### Setup (Paul, forms.google.com, about 10 minutes)
1. **Blank form**. Title: `MatchSlot test: report a problem`.
2. ⚙ **Settings → Responses**: **Collect email addresses: Do not collect**. **Limit to 1 response: off**.
   **Allow response editing: off**.
3. **Settings → Presentation**: **Show progress bar: on**. Confirmation message:
   `Thank you. Your report reached the MatchSlot team.`
4. Add the questions below in order, using **Add section** where shown (one section per phone screen).
5. **Responses → Link to Sheets → Create a new spreadsheet**. Share the sheet only with yourself and the 99tests
   coordinator.
6. **Send → link (🔗) → Shorten URL → Copy**. That is `<FORM LINK>`. Do not share it until your approval.

Introduction (paste into the form description):
> One report per problem. It takes about two minutes. Never include passwords, sign-in codes, your real phone number
> or other people's details, including in screenshots.

### Questions
**Section 1: You and your phone**
| # | Question | Type | Required | Choices / hint |
|---|---|---|---|---|
| 1 | Tester code | Short answer, validation: Regular expression, Matches `T[0-9]{2}` | **yes** | e.g. T07 |
| 2 | Phone model | Short answer | **yes** | e.g. Galaxy A17 |
| 3 | Android version | Dropdown | **yes** | 12, 13, 14, 15, 16, Other |
| 4 | Profile → About this app → Code | Multiple choice | **yes** | Update (01a2a4ff-c3ff…), Built-in, I didn't check |

**Section 2: What happened**
| # | Question | Type | Required | Choices / hint |
|---|---|---|---|---|
| 5 | Area | Dropdown | **yes** | Install / update; Sign-in; Courts list or map; Booking; Cancellation; Same-time booking test; Games; Chat; Coaches; Profile photo; Text or language; Other |
| 6 | Title (one line) | Short answer | **yes** | |
| 7 | Steps (one per line) | Paragraph | **yes** | 1. … 2. … |
| 8 | What you expected | Paragraph | **yes** | |
| 9 | What happened instead | Paragraph | **yes** | copy any message exactly |
| 10 | Does it happen again if you repeat the steps? | Multiple choice | **yes** | Every time; Sometimes; Only once; Didn't try |
| 11 | How bad is it for you? | Multiple choice | **yes** | I can't continue; Wrong result; Confusing; Looks wrong |
| 12 | Date and time it happened (Lebanon time) | Date (include time) | **yes** | |

**Section 3: Extra details (optional)**
| # | Question | Type | Required | Choices / hint |
|---|---|---|---|---|
| 13 | Club, game or coach involved | Short answer | no | test names only |
| 14 | Connection | Multiple choice | no | Wi-Fi; Mobile data; Changed during the steps; Don't know |
| 15 | Screenshot or screen recording | File upload (max 3 files, 10 MB, images and video) | no | hint: "No personal data, codes or notifications" |

**Note on question 15:** a Google Forms file-upload question makes every respondent sign in to Google, and Google adds the respondent's Google name to each uploaded file's name in your Drive. If you'd rather not receive testers' names, delete question 15 and add to question 9: "Send screenshots to the 99tests coordinator, not here." Either choice works; nothing else changes.
| 16 | Did you also report it in the app (Help & Feedback)? | Multiple choice | no | Yes; No |
| 17 | I confirm my report contains no password, sign-in code or personal data | Checkbox | **yes** | |

Note: a File upload question makes Google ask respondents to sign in to Google. Testers already use a Google account
for Play, so this is acceptable; the form still does not collect e-mail addresses.

### Daily progress report (99tests coordinator → Paul, every evening, by e-mail or the agreed channel)
```
MatchSlot closed test, day N (date)
Testers opted in (Play Console count, if shared by Paul): __ / 15     Replacements started: __
Testers active today: __ (codes: T__, …)          Not seen 2+ days: T__, …
Scenarios done today: A__/B__/… (see plan)        Blocked: __ (why)
New reports today: __  (I can't continue: __, Wrong result: __, Confusing: __, Looks wrong: __)
Top 3 issues (title, codes, repeatable?):
1.
2.
3.
Same-time booking test: done/not done; pair T__ + T__; result: one Confirmed + one "taken"? winner cancelled?
Updates: testers on "Built-in" today: T__, …
Anything that needs MatchSlot today:
```

---

## WS5. Campaign plan (15 testers, 14 days)

Each tester has a **primary area** for the first week and swaps in week two, so every area is covered by at least
three different phones and Android versions. 99tests records each tester's phone model and Android version on day 1;
the coordinator spreads small (≤ 6.1"), medium and large screens, and Android 12–16, across the groups.

| Group | Testers | Week 1 focus | Week 2 focus |
|---|---|---|---|
| A Sign-in and session | T01, T02, T03 | A | D |
| B Courts and map | T04, T05, T06 | B | E |
| C Booking and cancellation | T07, T08, T09 | C | A |
| D Games and chat | T10, T11, T12 | D | B |
| E Coaches and photos | T13, T14, T15 | E | C |

Everyone, every test day: open the app, check Profile → About shows **Update**, do one task of their group.

### Scenarios and expected results
**A. Sign-in and session**
- A1 Sign in with Google → signed in, back in MatchSlot (never a browser page or "Unmatched route").
- A2 Sign out → Email me a code → code → signed in. A wrong code → a clear message, nothing else changes.
- A3 Close the app fully and reopen next day → still signed in.
- A4 Turn on airplane mode, open the app → an offline message, no crash; turn it off → content loads.
- A5 Restart the phone, open the app → still signed in.

**B. Courts and map**
- B1 Courts list: change town and sport → only matching "(test)" clubs.
- B2 Switch to Map → club pins; tap a pin → that club. With location **denied** → the map still works, no "near me" sorting.
- B3 Open a club → free times for today and 3 other days; past times are not offered.
- B4 Bad network (mobile data in a weak spot) → loading, then content or a retry message; never a blank screen.

**C. Booking and cancellation**
- C1 Reserve a free time → **Confirmed**; it appears in Bookings → **Cancel booking** → cancelled; the time is free again.
- C2 Tap **Reserve** twice quickly → only one booking.
- C3 Reserve with airplane mode switched on just after tapping → the app says it is not sure, then shows the real
  result when back online; never two bookings.
- C4 Close the app during a booking and reopen → Bookings shows the true state.
- **C5 Same-time booking (controlled, once per pair):** see below.

**D. Games and chat**
- D1 Join a game with a free place (or Ask to join) → you appear as joined (or requested).
- D2 Open its chat → send two messages → each appears **once**; scroll up and down; close and reopen → still there.
- D3 Leave the game → you are no longer listed; the chat closes for you.
- D4 Airplane mode while sending a message → it is not shown as sent twice when back online.

**E. Coaches and photos**
- E1 Home → Find a coach → a sport → a test coach → their page opens (test coaches cannot be contacted: expected).
- E2 Profile → add a photo **of yourself or an object** → crop → Use photo → "waiting for approval" (or saved).
- E3 Change the photo, then Remove it → each answer is clear; no "not sure" message on a good connection.
- E4 Add a photo on mobile data, then a large one (12 MP or more) → finishes or a clear message within ~30 s.
- E5 Close and reopen → your photo state is the same.

### C5. Controlled same-time booking (pairs: T07+T08 on day 3, T09+T01 on day 8)
1. The coordinator picks **one "(test)" club, one day at least 2 days ahead, one free time**, and a minute (Lebanon
   time). Only this pair uses that slot.
2. Both open that club → Book → that day → select **the same time**, and wait.
3. At the agreed minute both tap **Reserve** at once.
4. **Expected:** exactly **one** sees **Confirmed**. The other gets a message that the time is no longer available
   (or the time disappears from the list) and **no booking** in Bookings. Never two Confirmed. Each writes down the
   exact message they saw.
5. **The one who got Confirmed cancels it at once** (Bookings → the booking → Cancel booking) and checks the time is
   free again.
6. Both report the result in the form (area "Same-time booking test"), even if all went as expected.

### Never in this test
- No account deletion. No real clubs, coaches or people. No real phone numbers. No messages to the "(test)" fixture
  accounts outside the app's normal functions.
