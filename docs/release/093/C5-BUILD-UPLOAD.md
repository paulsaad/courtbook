# c5 closed test: builds, artifact checks, Play and TestFlight uploads (Aux, 22 Dec 2026)

One page for the remaining steps. It replaces the commit, stage and order in STORE-093 §9a/§10, IOS-094 §3 and
PLAY-CONSOLE-094 §4–§5; the console field values in those documents still apply. The order and GO phrases are Main's
BUILD-AUTHORIZATIONS (22 Dec). **Nothing here runs without Paul's explicit GO.**

- **What is built:** `release/closedtest` = c5 `bc699b09`, frozen. Profile `closedtest`, channel `closedtest`, version 0.9.0,
  package and bundle `app.matchslot.mobile`, staging database at 0162. Native fingerprints: Android `d86296ce`, iOS `25230d0e`.
- **Not in it:** the staging candidate `17491309` (frozen separately, builds 6/7), Arabic, lesson requests, s14.

## 0. Done
- Legal pages live 22 Dec 13:44Z (Main): `/privacy`, `/terms`, `/delete-account`, `/support`.
- **A. Free checks-only runs, both green on `bc699b09`:** Android #41 (51073050949) and iOS #42 (51073079396).
  - Target check and app identity passed. Signing credentials are in EAS (read only), and the iOS profile fits the app.
  - The database stage is PROVEN by its attestation: staging=0162, 154 migrations, `4c4124b4…`.
  - Every app call works at 0162: 51 table calls and 207 RPC calls, with 0 missing, 0 regressions and 0 refused.
  - Type-check, unit tests, and release bundling as EAS runs it all passed.
  - Legal pages: "ready" in fail mode.
  - The website APIs the app calls answer at its origin, and the icon and splash are the approved artwork.
  - Migrations are numbered, and the approved features reach only their apps: photos are on for closedtest; push and payments are not.

## 1. Before the GO (read only)
| # | Item | Expected | Who |
|---|---|---|---|
| C1 | GitHub → repo → Settings → Secrets and variables → Actions → **Variables** → `LIVE_CRASH_REPORTING` | absent, or any value other than `on` | Paul |
| C6 | Supabase (staging) → Authentication → URL Configuration → Redirect URLs | contains `matchslot://auth-callback` | Paul |
| C8 | Supabase (staging) → Rate Limits → emails | 30/hour | Paul |
| C15 | expo.dev → account → Billing → Usage | **at least 4 builds left** (2 now + 2 for builds 6/7), plus 1 spare if possible | Paul |
| C12 | Actions → Staging database: nothing queued or running | none | Main |
| — | Play Console app exists for `app.matchslot.mobile`; App Store Connect app "MatchSlot: Book Courts & Play" exists | both exist (created earlier) | Paul |

C2–C5, C9–C11 were proven by run A.

## 2. The GO, and what follows (Main and Aux, in this order)

**Who dispatches (Paul, 22 Dec):** only Aux starts `mobile-build.yml` runs, including checks-only runs. Aux posts on #517 the run IDs to expect before dispatching. Main runs database attestations (`staging-db`) and backend operations. Paul approves only the run IDs Aux names.

**Update 22 Dec:** the release is now c6 `1f2adc83`, which is c5 plus the workflow identity fix. The builds are #48 (Android) and #49 (iOS). EAS build `72753683` was signed with the staging key: never upload it.
Paul can send all three phrases in one message:
`GO stage_attest closedtest; GO BUILD closedtest android bc699b09; GO BUILD closedtest ios bc699b09`

| Step | Who | What | Pass |
|---|---|---|---|
| B | Main dispatches; **Paul approves `staging-db`** | read-only `stage_attest` at int `9201bb0c` | staging=0162, 154 applied, `4c4124b4…`. **From here, no staging-db run until both builds finish.** |
| C | Aux posts on #517, then dispatches `gh workflow run mobile-build.yml --ref release/closedtest -f app=closedtest -f platform=android -f checks_only=false`; **Paul approves `eas`** | Android build (1 EAS build, ≈ 15–25 min) | every gate green again and the build page on expo.dev shows commit `bc699b09`, profile closedtest, channel closedtest |
| D | the same with `-f platform=ios`, **within 24 h of B** | iOS build (1 EAS build) | as C |
| E | after both: Main, with `GO int refresh-balance` | int refresh-balance, ct-094 refresh, read-only checks | never between C and D |

**Stop rule:** any red gate means nothing more is dispatched. A retry needs a new GO, and B again if it is older than 24 h.

## 3. Artifact checks before any upload (Aux)
The sandbox cannot reach expo.dev, so the files come through Paul's computer:
1. **Paul:** expo.dev → courtbook → Builds → the closedtest Android build (commit `bc699b09`) → **Download** (`.aab`).
   Then the same for iOS (`.ipa`). Save both in a folder connected to this chat, unrenamed.
2. **Paul:** expo.dev → Credentials → Android → `app.matchslot.mobile` → copy the **upload certificate SHA-256** into
   the chat. It is a fingerprint, not a secret.
3. **Aux:** stage the files and run
   - `verify_aab.py <aab> --cert-sha256 <…> --manifest-out android.json`. 27 checks: package, version, target API ≥ 36, exact permissions, no AD_ID or ad SDK, channel and runtime, staging-only database, not debuggable, no cleartext, the `matchslot` scheme only, 16 KB-aligned libraries, no secrets, upload certificate = EAS's.
   - `verify_ipa.py <ipa> --team-id <Paul's team ID> --manifest-out ios.json`. Bundle ID and version, `Expo.plist` runtime 0.9.0 and channel `closedtest`, the privacy manifest, usage texts, staging-only bundle, no secrets.
   - Tools: branch `aux/094-aab-verify` `9e26bab4`. Self-tests pass today: 15/15 and 14/14.
4. **Aux** posts each file's sha256, version code or build number, and result on #517. **Exit 0 is the condition for
   uploading;** anything else stops and is reported.

## 4. Android → Play (Paul; field values in PLAY-CONSOLE-094)
1. **Internal testing first** (PLAY-CONSOLE §4):
   - Testers → list `MatchSlot owner` (your Google account) → copy the join link.
   - Create new release → upload **the verified `.aab`**.
   - First upload only: accept **Play App Signing**.
   - Release name `0.9.0 closedtest (<versionCode>)`, notes STORE-093 §2 → **Start rollout to Internal testing**.
2. **Gate before promoting** (Aux records each item on #517):
   - App bundle explorer: the versionCode is the verified one, and the upload certificate under App integrity equals `verify_aab`'s;
   - your phone session on the Play-installed app passes (DEVICE-ACCEPTANCE-093 §0, including A17b Google sign-in and A18 Lebanon time);
   - the pre-launch report shows no crash.
3. **Promote the same release to Closed testing.** No new upload. Countries India and Lebanon. Testers: the 99tests list. Feedback: `matchslot.contact@gmail.com`. Release name `CLOSED TEST staging - do not promote`.
4. **App content and listing:**
   - privacy URL `https://matchslot.app/privacy`; deletion URL `https://matchslot.app/delete-account`;
   - Data safety as STORE-093 §5b; reviewer access as §8;
   - the day before the review, Main runs `demo_093_refresh` (with your approval).
   - Then **Send for review**.
5. **Never** promote this build to Production. It uses the staging database.

## 5. iOS → TestFlight (Paul, on Windows; STORE-093 §10 steps 1–10)
1. PowerShell in your signing checkout: `cd $HOME\CourtBook-iOS-signing\mobile`, `git fetch`, `git checkout bc699b09`, then
   `$env:EAS_BUILD_PROFILE="closedtest"`.
2. `npx eas-cli@latest whoami` → `paulsaad`.
3. `npx eas-cli@latest submit --platform ios` → **Select a build from EAS** → **only the build whose ID Aux posted on
   #517** (closedtest, 0.9.0, `bc699b09`). Any other build: Ctrl+C.
4. App Store Connect API key: **reuse an existing one** if EAS offers it; generate a new one only if none exists. Never revoke a key here.
5. Expected: "Submitted your app to Apple App Store Connect!". The build appears in TestFlight after processing (≈ 10–15 min). Export compliance is answered by the build (exempt).
6. **Internal group** (you) → install from the TestFlight app on the iPhone 11 → IOS-094 §5 session.
7. External testers only after your session passes. Fill in Test Information (What to Test STORE-093 §2, feedback e-mail, privacy URL, §8 sign-in), then **Submit for Beta App Review**.
8. **Never** use "Submit for Review" on the App Store tab with this build.
9. `npx eas-cli@latest logout`.

## 6. What stays unchanged
- `release/closedtest` = `bc699b09`. `aux/097-staging-ota` = `17491309`, frozen.
- No OTA update is published to `closedtest`.
- No staging-db run between B and D.
- Credentials are never regenerated. The reviewer, owner and admin credentials never go to testers.
