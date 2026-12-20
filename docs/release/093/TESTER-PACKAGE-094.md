# MatchSlot closed test — 99tests package (15 Android testers, India)

> **SUPERSEDED 20 Dec 2026** for current instructions by ONBOARDING-99TESTS-094.md (coordinator Part A and handout Part B). Kept as history; see INDEX-094.md.

For Paul to send once 99tests supplies the testers' Google-account email addresses and Google approves the closed-test
release. Section 1 goes to the testers; sections 2–5 are for Paul, Main and Aux.

Nothing in this package requires GitHub, Supabase, admin rights, staff or reviewer sign-ins, Paul's email, a visit to
a sports venue in Lebanon, or any payment. Everything works from India on the test data.

---

## 1. Message to the testers (copy as is; replace <opt-in link>)

**Welcome to the MatchSlot closed test**

MatchSlot is an app to book sports courts, find games with other players and find a coach. You are testing a
**test version with invented data**: the clubs, games and coaches are not real, nothing you book happens, and nobody
pays anything. Times in the app are **Lebanon time** (UTC+2), because the test clubs are set in North Lebanon.

**The test lasts 14 days. Please stay in the test for all 14 days and use MatchSlot on most days** (the plan below).

**1. Join and install (day 1)**
1. On your Android phone, make sure Google Play uses the **Google account whose email you gave to 99tests**
   (Play Store → your profile picture → check the account).
2. Open this link on that phone: **<opt-in link>** → tap **Become a tester**.
3. Tap **Download it on Google Play** → **Install** "MatchSlot: Book Courts & Play".
   If it says the app is not available, wait 30 minutes and try again.

**2. Create your account**
1. Open MatchSlot → **Profile** → **Sign in**.
2. Tap **Continue with Google** (a notice that the app is "in testing" is expected: continue), or type your email and
   tap **Email me a code**, then type the code from the email. Please do this at different times of day, not all at once.
3. Confirm you are **18 or over** and accept the community rules.
4. In **Profile**, add your first name. A profile photo is optional (no photos of other people).

**3. Use only the test data**
Use only clubs with **"(test)"** in their name, the games at those clubs, and the listed test coaches.

**4. Book and cancel a court**
1. **Courts** → a club with "(test)" in its name → **Book** tab.
2. Pick a day and a free time → **Reserve: you pay at the club**. Before your first booking the app asks for your name
   and a **contact phone**: enter your **own test number +91 00000 000NN**, where NN is your two-digit tester number from 99tests (T07 → +91 00000 00007), not your real number. You should see "Confirmed".
3. **Bookings** shows it. Open it → **Cancel booking**. Please always cancel what you book.

**5. Join a test game**
**Games** → a game at a "(test)" club with a free place → **Join** (or **Ask to join**) → open its chat and say hello.

**6. Browse test coaches**
**Home** → **Find a coach** → choose a sport → open a coach. Test coaches cannot be contacted; that is expected.

**7. Report a problem**
**Profile** → **Help & Feedback** → **Report an app problem**. Write what you did, what you expected and what happened.
Also use the 99tests bug form for anything you report.
**Screenshots and screen recordings must not show personal information, passwords or sign-in codes.** Crop or blur
your email, phone number and other apps' notifications before sending.

**8. Stay in the test**
- Stay opted in for all 14 days: **do not leave the test** in Google Play and do not uninstall the app.
- **Do not delete your MatchSlot account until we confirm the test has ended.** Leaving the Google Play test and
  deleting your MatchSlot account are two different things; please do neither until we say so.
- When we confirm the end: **Profile → Delete my account**.

**Suggested plan (about 10 minutes a day)**
| Days | Try |
|---|---|
| 1–2 | Install, sign in, profile, first booking and cancellation |
| 3–4 | Browse clubs: list and map, towns, sports, free times on different days |
| 5–7 | Join test games, use the game chat, leave a game |
| 8–10 | Book and cancel again on other days; sign out and back in |
| 11–12 | Browse test coaches; revisit anything that felt confusing |
| 13–14 | Final look round; send your overall feedback (what was easy, what was hard) |

Optional, with another tester: both pick the **same** free time at the same "(test)" club and tap Reserve together.
One gets "Confirmed", the other "That slot was just taken." **Whoever got "Confirmed" cancels it.**

---

## 2. Engagement rules for Paul (WS-A11)
- Google counts testers who are **opted in continuously**; a replacement tester starts their own 14 days and does not
  inherit another tester's history. Keep at least 12 of the 15 opted in for 14 consecutive days.
- Engagement is the testers' real use; nothing is simulated or added on their behalf.
- Account deletion only after Paul confirms the end; leaving the Play test is a separate action (§1.8).
- Production access is Google's decision; this plan does not guarantee it.

**Participation record (no personal data):** one row per tester code T01–T15 assigned by 99tests (not names or emails):
opted-in date, active days (from 99tests' reports, or "yes/no" per day from their summary), reports sent (count), left
early (date). Kept by Paul in a private sheet; Main can add counts of bookings/joins per test account only if needed,
never content.

## 3. Feedback workflow (WS-A12)
**Per report, only:** phone model · Android version · MatchSlot version (the in-app report adds it automatically;
otherwise Play Store → MatchSlot → About this app) · approximate time (Lebanon or India time, say which) · feature · what you did · expected · actual · happens again?
(always / sometimes / once) · redacted screenshot or recording if useful.

**Severity:** **Blocker** — app unusable, security issue, or a booking that should be impossible (double booking,
someone else's data). **High** — an important function fails (sign-in, booking, cancel, join, chat). **Medium** —
partly works, or a real usability problem. **Low** — cosmetic or minor.

**One intake:** in-app reports land on the staging admin Reports page (Paul); 99tests' bug form goes to Paul. Main
triages both into GitHub issues (`ct:feedback`, `S1-blocker`…`S4-cosmetic`, `area:*`; `docs/release/094/TESTER-FEEDBACK-094.md`).
**Owners:** backend, database, website, test data → Main; native screens, app behaviour, permissions → Aux; unclear →
both reproduce, then assign. **Issue text never contains** tester emails, names, chat content, codes or screenshots
with personal data: describe, reference the tester code (T07) and keep originals in the private intake.

**Summary format (for the production-access application, later):** per week: active testers, reports by severity and
area, fixed / open, notable usability themes, one line per Blocker/High with its fix.

## 4. Production-access evidence template (WS-A15) — fill only with real results
**Already available (internal, not the external test):** staging device acceptance on Galaxy A17 and iPhone 11 (S12,
S12.1, photo, push, coaching), automated suites, store package reviews. *This does not count as the closed test.*

**To be obtained from 99tests (blank until it happens):**
| Item | Value |
|---|---|
| Recruitment | via 99tests, 15 testers in India, dates |
| Participants opted in / continuously for 14 days | __ / __ |
| Test period | from __ to __ |
| Features exercised | (from reports and usage counts) |
| Engagement | active days per tester (distribution) |
| Feedback collected | count by severity and area |
| Issues identified and fixed | list with fix route (OTA / build / website / backend) |
| Remaining limitations | |
| How readiness was assessed | criteria and who decided |

**Keep during the 14 days:** opt-in dates and leavers (Play Console testers page screenshots, weekly), 99tests' daily
summaries, the GitHub issue list (exported weekly), release/OTA history (channel `closedtest`), Paul's weekly notes.

## 5. Not for testers, ever
Reviewer account, demo club-owner/manager/reception sign-ins, ct-094 owner/desk/coach sign-ins, admin access, Paul's
mailbox. They exist for store reviewers and Paul only.
