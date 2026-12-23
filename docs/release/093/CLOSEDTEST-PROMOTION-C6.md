# c6 → Google Play closed testing for the 15 99tests testers (Aux, 23 Dec 2026)

**Nothing here starts without Paul's GO** ("GO PROMOTE closedtest c6"). The binary is the one already on internal
testing: EAS `d4be291c`, versionCode **2**, c6 `1f2adc83`. Nothing is rebuilt or re-uploaded; the same release is
promoted. Never to Production: this build uses the staging database.

## 1. Before the GO (gates)
| # | Gate | Owner | How to check |
|---|---|---|---|
| G1 | S1–S10 all pass on the Galaxy A17 (C6-SUBMISSION §5) | Paul | each row ticked |
| G2 | Play Console → **App content**: every page "Complete" (privacy `https://matchslot.app/privacy`; app access with the **reviewer** sign-in only; ads No; content rating; target audience 18+; Data safety per STORE-093 §5b incl. deletion URL `https://matchslot.app/delete-account`; government/financial/health No; advertising ID **No**) | Paul | Dashboard shows no open App-content task |
| G3 | **Main store listing** complete: name `MatchSlot: Book Courts & Play`, short and full description, 512 icon, 1024×500 feature graphic, ≥ 2 phone screenshots from the installed store build (test data only) | Paul | Store listing saves without warnings |
| G4 | Google sign-in for outside testers: Google Cloud → OAuth consent screen **In production** (not "Testing") | Paul | consent screen page shows "In production" |
| G5 | Staging email-code limit sized for a batch of 15 sign-ups (E1) | Paul decides; Main checks | — |
| G6 | ct-094 test data fresh: `ct_094_refresh` run within the last 7 days and verify PASS (14 days of free slots, games, coaches) | Main, Paul approves the run | run output on #517 |
| G6b | Paul's own c6 acceptance activity no longer reachable by a new player: leave today's S7 test game with both accounts (`6f4b0650`, `02111629`), then `exposure_audit` X5/X6 pass. Accepted temporarily by Paul 23 Dec on the condition it is resolved before testers are admitted | Paul (in the app), Main re-runs the audit after the c6.1 window |
| G7 | The 15 testers' **Google-account e-mails** from 99tests, and the bug-form link | 99tests → Paul | private sheet only, never in GitHub or chat |

## 2. Promote (Paul, Play Console, after the GO)
1. **Test and release → Testing → Closed testing.** If there's no track yet: **Create track** → name `99tests`.
2. Track `99tests` → **Countries / regions** → **Add countries** → **India** and **Lebanon** → Save.
3. **Testers** tab → **Create email list** → name `99tests` → paste the 15 e-mails, one per line → Save → tick the list.
   **Feedback URL or email:** `matchslot.contact@gmail.com` → Save.
4. **Create new release** → **Add from library** → choose **versionCode 2** (0.9.0). It must say 2; if it offers to
   upload a file, stop: nothing new is uploaded.
   - (The Internal testing page may instead show **Promote release → Closed testing → 99tests**: that is the same thing.)
5. Release name `CLOSED TEST staging - do not promote`. Release notes: `Test version. Test data only.`
6. **Next** → read the summary: **1 app bundle added, versionCode 2**, no errors. Yellow warnings: read them, tell me
   any you're unsure of. **Save** → **Start rollout to Closed testing**.
7. **Publishing overview** → **Send changes for review** (if managed publishing is on, also **Publish** after approval).
   Google reviews closed tracks: hours to a few days.
8. **Pre-launch report** (Testing → Pre-launch report → Settings): keep on, **without sign-in credentials**.

## 3. After Google approves
1. Track `99tests` → **Testers** → **Copy link** (the opt-in link). Open it yourself first: "You're invited to test".
2. Fill `<OPT-IN LINK>` and `<99TESTS BUG FORM>` in ONBOARDING-99TESTS-094 Part B and in the onboarding message
   (SUBMISSION-CHECKLISTS-094 §C). Send each tester Part B with **their own code and phone number** (T01–T15).
3. Day 1: each tester installs from the opt-in link with the same Google account, signs in, does the booking test.
4. **Continuity:** ≥ 12 of the 15 stay opted in and use the app for **14 consecutive days**. A replacement starts their
   own 14 days. Weekly: screenshot Testing → Closed testing → `99tests` → **Testers** (opt-in count) for the evidence file.
5. Reviewer, club-owner and admin credentials are **never** given to testers.

## 4. During the 14 days
- Feedback: in-app reports (staging admin Reports) + 99tests' form → Main files GitHub issues with tester **codes only**.
- A JavaScript fix for the closed test: **no OTA** to closedtest (D2); fixes wait for a new build with Paul's GO.
- Weekly `ct_094_refresh` (Main, Paul approves).
- Do not leave the program or delete accounts until Paul announces the end.

## 5. Not covered here
Production access (Google decides after the 14 days), external TestFlight testers (needs T1–T9 and a separate GO).
