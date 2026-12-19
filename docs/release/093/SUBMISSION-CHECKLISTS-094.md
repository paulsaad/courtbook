# Final submission checklists — Android closed testing (99tests, 15 testers) and iOS TestFlight

**Build source:** `release/closedtest`, today `46adeeb8`. The successor `dd721601` (46adeeb8 + R14, staging 0162) is
pending Main's acceptance; it moves only on Paul's separate GO. Fingerprints (both): Android `d86296ce…`, iOS `25230d0e…`.
Every box is ticked by the person named. Nothing here is done before Paul's GO for that step.

## A. Before any build (shared)
- [ ] Main: verdict ACCEPT on `dd721601` (#517)
- [ ] Paul GO: `release/closedtest` 46adeeb8 → dd721601 (fast-forward) — Aux pushes, CI green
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
- [ ] Countries/regions: add **every country of the 15 testers** (ask 99tests for the list) and Lebanon
- [ ] Create new release → upload the `.aab` (first time: accept Play App Signing) → name `CLOSED TEST staging - do not promote`
      → notes "Test version. Test data only." → **Review release → Start rollout to Closed testing**
- [ ] Publishing overview → **Send changes for review**. Wait for approval (hours to a few days)
- [ ] After approval: Testers tab → **Copy link** (opt-in URL) → send it to 99tests with section C
- [ ] 15 testers ≥ 12 required; keep them opted in **14 consecutive days** if this account will later apply for production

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
> 4. Do the **booking test** below, then explore: **Games** (join a game, use its chat), **Home → Find a coach**
>    (coaches can be viewed, not contacted).
> 5. Report problems: **Profile → Help & Feedback → Report an app problem** (what you did, expected, got), plus the
>    test platform's bug form with screenshots.
> Do not enter real personal details beyond name and email, or upload photos of other people.
> At the end: **Profile → Delete my account**.

## D. Booking and cancellation test (each tester, ~10 minutes)
| # | Do | Expected |
|---|---|---|
| B1 | **Courts** → open any club with "(test)" in its name → **Book** tab | Day strip; free times shown |
| B2 | Pick a day 2+ days ahead and a free time → **Reserve: you pay at the club** | "Confirmed"; nothing to pay in the app |
| B3 | **Bookings** | The booking is listed with club, court, day and time (Lebanon time) |
| B4 | Back on the club's Book tab, same day | That time is no longer offered as free |
| B5 | Open the booking → **Cancel booking** → confirm | Cancelled; it leaves upcoming Bookings |
| B6 | Club's Book tab again | The time is free again |
| B7 (pairs, optional) | Two testers pick the **same** free time and tap Reserve together | One gets "Confirmed", the other "That slot was just taken." Never both |
Report any step that differs, with the club name, day and time.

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
