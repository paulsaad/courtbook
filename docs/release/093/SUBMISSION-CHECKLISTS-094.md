# Final submission checklists — Android closed testing (99tests, 15 testers) and iOS TestFlight

> **SUPERSEDED 20 Dec 2026** for current instructions by OWNER-ACTIONS-094.md (order), PLAY-CONSOLE-094.md (Play), IOS-094.md (TestFlight). Kept as history; see INDEX-094.md.

**Build source:** `release/closedtest` = `dd721601` (46adeeb8 + R14, staging 0162; Main ACCEPT, moved on Paul's GO
19 Dec, CI green). Fingerprints (both): Android `d86296ce…`, iOS `25230d0e…`.
Every box is ticked by the person named. Nothing here is done before Paul's GO for that step.

## A. Before any build (shared)
- [x] Main: verdict ACCEPT on `dd721601` (#517, 19 Dec)
- [x] Paul GO: `release/closedtest` 46adeeb8 → dd721601 (fast-forward, 19 Dec) — fingerprints unchanged, CI green
- [ ] Main: "legal pages ready" (privacy, terms, delete-account final, live at matchslot.app, gate output 3 × ready)
- [ ] Paul GO: checks-only android + ios — Aux dispatches, Paul approves `eas` ×2, every step green
- [ ] Main: ct-094 test clubs created (Paul's GO) and `ct_094_verify` PASS; `demo_093_refresh` current
- [ ] Paul **build GO** → Main: fresh `stage_attest` (after every other staging-db run) → Aux: real builds android + ios
      within 24 h, no staging-db run in between
- [ ] Aux: build verification posted (commit, profile/channel `closedtest`, 0.9.0 + build number, fingerprint)

## B. Android — Play closed testing (Paul in Play Console)
**App content (once; each page must show "Complete")**
- [ ] Privacy policy: `https://matchslot.app/privacy`
- [ ] App access: "All or some functionality is restricted" → the reviewer sign-in (STORE-093 §8). **Reviewer only, never 99tests**
- [ ] Ads: No · Content rating questionnaire (STORE-093 §4) · Target audience: 18+ · News app: No
- [ ] Data safety (STORE-093 §5b): Purchase history **Yes**, User payment info **No**, Device or other IDs as §5b;
      account deletion URL `https://matchslot.app/delete-account`
- [ ] Government apps: No · Financial features: none · Health: none
**Store listing:** name, short and full description (§2), icon 512, feature graphic 1024×500, ≥2 phone screenshots (§6–§7)
**Testers and track**
- [ ] Testing → Closed testing → **Create track** `99tests`
- [ ] Testers tab → **Create email list** `99tests` → paste the 15 Google-account emails 99tests sends (one per line) → Save
- [ ] Countries/regions: **India** (all 15 testers are in India) and Lebanon
- [ ] Create new release → upload the `.aab` (first time: accept Play App Signing) → name `CLOSED TEST staging - do not promote`
      → notes "Test version. Test data only." → **Review release → Start rollout to Closed testing**
- [ ] Publishing overview → **Send changes for review**. Wait for approval (hours to a few days)
- [ ] Before sending: Main runs `ct_094_check` (read only, Paul approves) → **0 profiles already use +9100000000NN**; assign T01–T15 their numbers (Main confirmed 20 Dec: no format check beyond `unique`, nothing sends to a profile phone)
- [ ] After approval: Testers tab → **Copy link** (opt-in URL) → send it to 99tests with section C
- [ ] 15 testers ≥ 12 required; they stay opted in and **actively use the app for 14 consecutive days** (Paul's rule; also what Google expects before a production application)

## C. Onboarding message for the 15 testers (send with the opt-in link)
> **MatchSlot — closed test (Android)**
> MatchSlot books sports courts, finds games and coaches. This is a **test version with test data**: nothing is real,
> nothing is paid. Times are Lebanon time.
> 1. On your Android phone, signed in to Google with the **same email you gave us**, open: **<opt-in link>** →
>    **Become a tester** → **Download it on Google Play** → install **MatchSlot: Book Courts & Play**.
>    (Says "not available"? wait 30 minutes and retry.)
> 2. Open the app → **Profile → Sign in** → **Continue with Google** (a note that the app is "in testing" is expected),
>    or type your email → **Email me a code**. Please sign up at different times of day, not all at once.
> 3. Confirm you are 18 or over; accept the community rules; add your first name in Profile.
>    Before your first booking the app asks for a contact phone: enter your **own test number +91 00000 000NN**, where NN is your two-digit tester number from 99tests (T07 → +91 00000 00007), not your real number.
> 4. Do the **booking test** below on day 1. Then **use MatchSlot actively throughout the 14-day test**, not just
>    once: book and cancel courts, join games and use their chat, browse **Home → Find a coach** (coaches can be
>    viewed, not contacted), and report what you find. Please open the app on most days.
> 5. **Use only the test data:** clubs with "(test)" in the name, their games and the listed test coaches.
> 6. Report problems: **Profile → Help & Feedback → Report an app problem** (what you did, expected, got), plus the
>    test platform's bug form with screenshots.
> **Screenshots and recordings must not show personal information, passwords or sign-in codes**: crop or blur
> them first (your email, phone number, notifications from other apps).
> Do not enter real personal details beyond name and email, or upload photos of other people.
> **Do not delete your account until we confirm the test has ended**; we will tell you when (then: **Profile →
> Delete my account**).

## D. Booking and cancellation test (each tester, ~10 minutes)
| # | Do | Expected |
|---|---|---|
| B1 | **Courts** → open a club with "(test)" in its name (only test clubs) → **Book** tab | Day strip; free times shown |
| B2 | Pick a day 2+ days ahead and a free time → **Reserve: you pay at the club** | "Confirmed"; nothing to pay in the app |
| B3 | **Bookings** | The booking is listed with club, court, day and time (Lebanon time) |
| B4 | Back on the club's Book tab, same day | That time is no longer offered as free |
| B5 | Open the booking → **Cancel booking** → confirm | Cancelled; it leaves upcoming Bookings |
| B6 | Club's Book tab again | The time is free again |
| B7 (pairs, optional) | Two testers pick the **same** free time at the same "(test)" club and tap Reserve together | One gets "Confirmed", the other "That slot was just taken." Never both. **The tester who got "Confirmed" then cancels it** (B5) |
Report any step that differs, with the club name, day and time. Repeat bookings and cancellations on other days during the 14 days.

## E. iOS — TestFlight (Paul)
- [ ] EAS Submit from Windows (RELEASE-PROCEDURE §C): select the iOS build Aux posts; **reuse** the existing ASC API key
- [ ] TestFlight shows the build (10–15 min); export compliance answered by the build (exempt, STORE-093 §1a)
- [ ] **Internal testing:** add yourself → install from the TestFlight app on the iPhone 11 → DEVICE-ACCEPTANCE-093
      (C1, C3–C5, D1–D6) + section D above
- [ ] External testing later (separate GO): Test Information (What to Test = section D; feedback email
      `matchslot.contact@gmail.com`; privacy URL; reviewer sign-in) → external group → Beta App Review
- [ ] Never "Submit for Review" on the App Store tab with this build

## F. Paul's device acceptance before sending the link to 99tests
Galaxy A17 (Play opt-in, as a tester would) and iPhone 11 (TestFlight internal): `DEVICE-ACCEPTANCE-093.md` plus
section D. Any ✗ → Aux; the link waits.
