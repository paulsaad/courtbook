# MatchSlot 0.9.0 — device acceptance (WS14, revised 16 Dec night)

Paul's two phones, after the approved update of `cand/090-c3` reaches the **staging** apps:
- Galaxy A17: build Android 4;
- iPhone 11: build iOS 5.

**Nothing here is authorized yet.**

**Part A is mandatory and short (about 25 minutes).** It covers only what no automatic test can show: the real phones, real sign-in, the installed update and real screens. Do it first; stop and tell Aux at the first ✗.

Part B is the extended checklist, for when there is time. Screenshots come last (Part C).

**What the automatic tests cannot cover**, and why each check below exists:
- **The installed update and the native builds:** no emulator or phone here.
- **Real sign-in:** e-mail code, Apple, Google; the local API signs its own tokens.
- **Sessions surviving the update; push-free start:** only on the phones.
- **Maps:** tiles and the GPS position.
- **Keyboards, safe areas and touch on the A17 and iPhone 11:** code-level only here.
- **Real-time updates between two phones over the internet:** the journeys use one local server.
- **Behaviour with a real weak or lost signal:** faults are simulated here.

Everything else below is marked **AUTO**: already proven by the mobile suites (4003), the local-database suites, the native journeys (344 checks: 210 + 34 + 11 + 36 + 9 + 20 + onboarding-s9 24) and Main's 1517 website journey checks.

**You need:**
- the demo **player** and demo **owner** accounts (Main's staging setup);
- one **throwaway** e-mail for a new account.

## Part A — mandatory (≈ 25 min)

| # | Phone | Do | You should see | ✓/✗ |
|---|---|---|---|---|
| A1 | both | Close MatchSlot Staging fully, open it, close and open once more. Profile → About | Version **0.9.0**, Channel **staging**, Code **Update**, a Commit line (send Aux the Commit) | |
| A2 | both | Without signing in again: Bookings | you are still signed in; your earlier bookings are there | |
| A3 | A17 | Sign out → sign in with the **e-mail code** (player) | the code arrives; signed in | |
| A4 | iPhone | Sign out → **Sign in with Apple** (an account that already used Apple) | signed in, same account as before | |
| A5 | A17 | Courts → **Map** | map tiles of Lebanon, club pins, no error | |
| A6 | A17 | Book a free time at a demo club; then cancel it | price shown before booking → ticket → cancel → the time is free again | |
| A7 | both, same player | Book on the A17; on the iPhone pull Bookings down | the booking appears on the iPhone within a few seconds | |
| A8 | iPhone | Sign out → first screen → **Club Owner** → create an account with the throwaway e-mail → Register a club → fill the three parts, tick the declaration → Review → Send | "In review"; Profile shows no Club workspace yet | |
| A9 | A17 (owner) | Profile → Club workspace → Club information → cancellation notice **169** → Save | message: between 0 and 168 hours (7 days); nothing saved | |
| A10 | A17 (player) | Open a demo club → **Info** → **Report this club** → a reason → Send | "Report sent" | |
| A11 | iPhone | Sign in as the throwaway account → Profile → **Delete my account** → confirm | signed out; the account can no longer be used | |
| A12 | both | Turn on airplane mode; open Courts; try to book | a clear "No connection" message, never a ticket; airplane mode off → it recovers | |

If A1 fails, **stop**: the update did not arrive. Do not reinstall; tell Aux.

## Part B — extended (when there is time)

**Sign-in and sessions**
- B1 Google sign-in on both phones (staging app). It returns to the app and you are signed in.
- B2 Kill the app during sign-in, open it again. It shows the sign-in screen, never half signed in.

**Registration (AUTO: onboarding-s9 J1–J13, localdb suites; on the phone, the screens)**
- B3 Edit the A8 draft on the A17 (same account), save. Save the old screen on the iPhone. It says it changed on another device and shows the new version.
- B4 Change the address after ticking the declaration: the box unticks.
- B5 Withdraw a draft. Ask MatchSlot (Main) to reject one, then approve one.
  - Rejection shows "Not approved" with the reason.
  - "Set up your club" opens exactly that club.
- B6 Register as "I manage it with the owner's agreement". On approval, the text says the verified owner owns it and you are its manager.

**Club management (AUTO: native journeys 210, localdb WS4)**
- B7 Owner: add a court, set prices and hours, block a court for an hour then reopen it, take a walk-in booking, cancel a staff booking.
- B8 Owner: setup checklist complete → Publish → Hide (reason) → Publish again. The player sees the club appear, disappear and reappear.
- B9 Manager account: same set-up screens, but no Publish or Hide. Reception account: calendar and walk-ins only.

**Players and games (AUTO: suites and journeys)**
- B10 Start an open game; join it from the other phone; send chat messages both ways. The unread count clears when read.
- B11 Cancel the booking linked to a game. The game says the court is gone.

**Deletion and reports (AUTO: localdbStaffDeletion, onboarding-s9 J17–J24)**
- B12 Sole owner of a test club → Delete my account. It says MatchSlot hands the club over first; the workspace is no longer available.
- B13 As the club's own owner, the Report row is not on its Info tab.

**Screens (code-level only here)**
- B14 On both phones, in the main screens (Home, Courts, a club, booking, Bookings, Games, chat, Register a club, Club workspace), check:
  - nothing is cut off at the top (notch) or bottom (gesture bar);
  - the keyboard never covers the field you type in;
  - every button is easy to tap;
  - long Arabic club names show correctly and do not overlap.

## Part C — store screenshots (after Part A)

Follow `store/STORE-LISTING-090.md` §3. Shots 2–8 come from the staging app. Shot 1 (Home) waits for the closed-test build, because the staging app shows "STAGING" on Home.

## Closed-test acceptance (later, separate GO)

**Only after:**
- Main has added `matchslot://auth-callback` to staging auth (a configuration GO);
- the closed-test build exists (a build GO).

**Then, on the A17:**
- Google and e-mail sign-in;
- Home with no STAGING mark;
- Profile → About shows Channel **closedtest**;
- a booking against the staging demo clubs.

**AUTO for the closed test:** 125 tests in `closedTest.test.ts` on `aux/090-closedtest` (identity grid, database isolation, OAuth callback and PKCE, build pipeline).
