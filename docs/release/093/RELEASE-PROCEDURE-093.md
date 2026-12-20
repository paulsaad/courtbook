# Closed-test release procedure — Android (Play closed testing, 99tests) and iOS (TestFlight)

> **SUPERSEDED 20 Dec 2026** for current instructions by READINESS-094.md §12–§15 and OPS-094.md §6. Kept as history; see INDEX-094.md.

**Frozen build source:** `release/closedtest` = `46adeeb8052f3d665a131fd456a089fdf8c13f28` (Main: ACCEPT; Paul's GO
19 Dec). Fingerprints (closedtest): Android `d86296ce…`, iOS `25230d0e…`. Version 0.9.0, runtime 0.9.0, channel
`closedtest`, staging database. EAS sets the build number (remote, auto-increment).
Every step waits for the one before. Each **GO** is Paul's, in chat.

## A. Shared steps (both platforms)
| # | Step | Who | Expected |
|---|---|---|---|
| A1 | Supabase staging → Apple → Client IDs: both IDs | iOS | **DONE (Paul, 19 Dec)** |
| A2 | Vercel courtbook-staging `APPLE_CLIENT_ID` = both IDs | iOS (deletion revokes Apple tokens) | **SET (Paul); deploy + verify in Main's next authorized staging deployment** |
| A3 | Apple Developer: the existing Sign in with Apple key is associated with `app.matchslot.mobile`; no capability changed (EAS profile still valid) | iOS | **DONE (Paul, 19 Dec)** |
| A4 | **Build GO** | Paul | — |
| A5 | Fresh `stage_attest`, after any other staging-db run (incl. `demo_093_refresh`) | Main dispatches; Paul approves | `staging=0161 … fe0a372e…`; builds within 24 h, no staging-db run in between |
| A6 | Real builds android + ios from `release/closedtest` | Aux dispatches; Paul approves `eas` ×2 | two build pages on expo.dev |
| A7 | Build verification: commit 46adeeb8, profile + channel closedtest, 0.9.0 + build number, fingerprint as above | Aux | posted on #517 |

## B. Android → Play closed testing (99tests)
1. expo.dev → courtbook → Builds → the closedtest Android build → **Download** (`.aab`).
2. Play Console → MatchSlot → Test and release → Testing → **Closed testing** → create a track (e.g. `99tests`) →
   **Create new release**. First upload only: accept **Play App Signing**.
3. Upload the `.aab`. Release name `CLOSED TEST staging - do not promote`. Release notes: "Test version. Test data only."
4. **Testers:** 99tests' Google accounts as an **email list** (or their Google Group). **Countries/regions:** include
   every country 99tests testers are in. If a tester's country isn't listed, Play says the app isn't available there.
5. **App content** (once, before the first review): privacy policy URL (A1); **App access** = the §8 reviewer sign-in
   (for Google's reviewers only, never for 99tests); Data safety (STORE-093 §5b); content rating; target audience 18+;
   ads: none. **Store listing**: STORE-093 §2, §6, §7.
6. **Send for review**. After approval, copy the **opt-in link** to 99tests with `TESTER-GUIDE-093.md`.
7. Never promote this release to production (staging database). A personal developer account needs ≥12 testers opted
   in for 14 consecutive days before applying for production; 99tests can count towards this if they stay opted in.

## C. iOS → TestFlight
1. Windows PowerShell, any clean checkout: `cd $HOME\CourtBook-iOS-signing\mobile`, then `$env:EAS_BUILD_PROFILE="closedtest"`.
2. `npx eas-cli@latest whoami` → `paulsaad`.
3. `npx eas-cli@latest submit --platform ios` → **Select a build from EAS** → the iOS build ID Aux posts on #517
   (closedtest, 0.9.0, commit 46adeeb8). Anything else: Ctrl+C.
4. App Store Connect API key: **reuse an existing one** (check Users and Access → Integrations → Team Keys, and
   expo.dev Credentials) before generating a new one. Never revoke a key here.
5. Expected: "Submitted your app to Apple App Store Connect!"; TestFlight shows the build after 10–15 min processing.
   Export compliance comes from the build (exempt encryption, STORE-093 §1a).
6. **Internal testing** (Paul's iPhone 11): add yourself, install from the TestFlight app. No Apple review.
7. **External testing** (later, if wanted): Test Information (What to Test, feedback email
   `matchslot.contact@gmail.com`, privacy URL, §8 sign-in for Apple's reviewer) → external group → **Beta App Review**.
8. **Never** "Submit for Review" on the App Store tab with this build. `npx eas-cli@latest logout` when done.

## D. During the test
- Weekly: `demo_093_refresh` (Paul approves). **Then** A5 again before any later build.
- Reports and feedback: Main reads the staging queues (see Main's answer on #517).
- Push stays off in the closed-test app; photos follow the staging switch `photo_uploads_paused`.
- After the test: remove the tester track, and Main's cleanup of tester accounts (to agree).

## E. Sign-in configuration (Paul 19 Dec: keep both email and Google for testers)
| # | Setting | Platform | State / evidence |
|---|---|---|---|
| G1 | Supabase staging → Redirect URLs: `matchslot://auth-callback` | Android + iOS (Google) | **DONE (Paul, 19 Dec)** |
| G2 | Google provider unchanged: browser PKCE, no native client, no SHA-1 | both | confirmed from code |
| G3 | Google consent screen stays in **Testing**: only `email` + `profile` requested, exempt from the test-user list; testers see an "in testing" notice | both | **DONE: verified live by Paul with an account outside the test list (19 Dec)** |
| E1 | Supabase staging email limit: **30/hour, unchanged** (Paul). Resend free = 100/day: a busy day can exhaust it after ~3–4 h; Google sign-in still works; testers spread sign-ups | both | **DECIDED (Paul, 19 Dec)** |
| A1 | Supabase staging → Apple → Client IDs: both IDs | iOS | **DONE (Paul, 19 Dec)** |
| A2 | Vercel courtbook-staging `APPLE_CLIENT_ID` = both IDs | iOS (deletion revokes Apple tokens) | **SET (Paul); deploy + verify in Main's next authorized staging deployment** |
| A3 | Apple Developer: the existing Sign in with Apple key is associated with `app.matchslot.mobile`; no capability changed (EAS profile still valid) | iOS | **DONE (Paul, 19 Dec)** |

## F. Credentials rule
The reviewer account (`matchslot.contact+demo-reviewer@…`), every demo club-owner, manager or reception sign-in and any
admin sign-in are **never** given to external testers; they go only into the Play "App access" and TestFlight
"Sign-in required" forms. Testers create ordinary player accounts.
