# c6 closed test: submission readiness (Aux, overnight 22–23 Dec 2026)

Supersedes the artifact and commit details in C5-BUILD-UPLOAD.md. **Nothing is uploaded or submitted without Paul's
upload GO**, which is asked only after Main reviews the verifier corrections (`aux/094-aab-verify` `ccf7e051`).


## 0. Status (23 Dec 2026)
| Step | State | Evidence |
|---|---|---|
| Upload GO | **given** by Paul ("GO UPLOAD closedtest c6", 23 Dec) | chat |
| Android `d4be291c` (versionCode 2) to Play **internal testing** | **done**; installed from Play on the Galaxy A17 | Paul, 23 Dec: "Android build 2 is verified" |
| iOS `54b9f3e0` (0.9.0 (1)) to **TestFlight** | **done**; installed from TestFlight (internal) on the iPhone 11, launches. The interactive Apple login failed twice (eas-cli "first argument must be of type string… Received undefined"). Upload done with an **App Store Connect API key (Developer role)**, non-interactive: Apple app ID **6849520164**, EAS submission **`137f17d1-7f5f-4ec5-a522-7a78a2a89790`**. This is now the standard iOS method: `IOS-SUBMIT.md` | Paul, 23 Dec |
| Focused acceptance S1–S10 / T1–T9 (§5) | **open**, Paul | — |
| Closed testing for 99tests (Android) | **not started**; needs S1–S10 passed and Paul's GO. Procedure: `CLOSEDTEST-PROMOTION-C6.md` | — |
| External TestFlight testers | **not started**; needs T1–T9 passed and Paul's GO | — |

c6 stays frozen: `release/closedtest` = `1f2adc83`. No other build of the closedtest profile may be uploaded (EAS `72753683` is staging-signed and is never uploaded).

## 1. The two files (the only ones to upload)
| | Android | iOS |
|---|---|---|
| Release | `release/closedtest` = c6 `1f2adc83` | same |
| EAS build | `d4be291c-134d-46f4-ac54-c35482d6e97b` | `54b9f3e0-fd5e-4cdf-b68d-1035dd5c0c0a` |
| File | `application-d4be291c-….aab` | `application-54b9f3e0-….ipa` |
| sha256 | `fe01d86188ff4ae72b32c73456fe08ff9d226eb136abd87fc1ca28117dddc1dc` | `28d36329bb6156fc136a5dbb37a2d5af0110459db7c0863d91672d3836d865d6` |
| Version | 0.9.0, versionCode **2** | 0.9.0, build **1** |
| Identity | `app.matchslot.mobile`, channel `closedtest`, runtime 0.9.0, staging database only | same |
| Signing | upload certificate SHA-256 `B6:20:7E:48:32:B5:27:92:84:C4:1B:7F:F4:10:CF:A0:1A:DD:AF:49:D0:48:A1:DB:E0:B4:8A:66:96:3B:DA:ED`, SHA-1 `11:56:FF:E7:6F:7E:D5:30:D8:11:5D:92:A4:4F:DA:85:C7:59:64:F4`, serial `998d88650ca1627b`, 19 Dec 2026 – 6 May 2054 ("Build Credentials GxONz1HLpq") | App Store profile, team `28GH75WDR6`, distribution certificate serial `550F18A0…7CC4`, valid until 13 Nov 2027; push `production`, Sign in with Apple |
| Verifier (`ccf7e051`) | 31/31 PASS | 26/26 PASS |

**Never upload:** EAS build `72753683` (c5 Android, signed with the staging key "MatchSlot Staging Android", versionCode 5 of the staging package).

## 2. Declarations checked against the files
| Declaration | What the file contains | Match |
|---|---|---|
| Play: Advertising ID = **No** | no `AD_ID` permission, no ad SDK in the dex files | ✓ |
| Play: target audience **18 and over** | the app enforces 18+ in the database before any booking, game or lesson | ✓ (unchanged) |
| Play permissions | requested: INTERNET, VIBRATE, ACCESS_COARSE_LOCATION, POST_NOTIFICATIONS, CAMERA + 5 system/library + 20 reviewed library ones; none on Play's restricted list, so no permissions declaration form | ✓ |
| Play Data safety (STORE-093 §5b) | camera → Photos (optional); coarse location: the phone uses it on tap only, never sent (Approximate location is declared for Sentry's country/city); crash reports to the EU Sentry project `o4512435376160768.ingest.de.sentry.io` → Crash logs, Diagnostics; device IDs (expo-updates client ID, Sentry installation ID) → Device or other IDs | ✓ |
| Push | `closedtest`: push off; no token request (push-on builds declare the token) | ✓ |
| Apple App Privacy (STORE-093 §5b) | `PrivacyInfo.xcprivacy` lists exactly the 14 types: Name, Email, Phone, Emails/Text Messages, Other User Content, Photos/Videos, Customer Support, User ID, Purchase History, Payment Info (linked); Device ID, Crash Data, Coarse Location (not linked); Other Data Types (linked); tracking: none | ✓ |
| iOS purpose strings | camera: "MatchSlot uses the camera only when you choose to take your profile photo."; location when in use: the approved text (no storage, not sent; map provider sees the area). No other usage string | ✓ |
| Encryption | `ITSAppUsesNonExemptEncryption = false` (no export-compliance question in TestFlight) | ✓ |
| Privacy policy URL | `https://matchslot.app/privacy` (live, dated 22 Dec) | ✓ |
| Account deletion URL | `https://matchslot.app/delete-account`, "Delete your MatchSlot account", dated 22 Dec, no draft notice; in-app deletion also present | ✓ |

Note: the bundle also contains `o447951.ingest.sentry.io`, the address of the Sentry SDK's own `diagnoseSdkConnectivity` helper (`@sentry/browser`). The app never calls that helper; crash reports go only to the EU project.

## 3. Android: Google Play (Paul)
**3a. Internal testing (you only).**
1. Play Console → MatchSlot → Test and release → Testing → **Internal testing** → Testers: email list `MatchSlot owner` with your Google account → Save → copy the **join link**.
2. Create new release → upload **`application-d4be291c-….aab`** (check the name). First upload only: accept **Play App Signing** (Google keeps the app-signing key; your upload key stays the one above).
3. Release name `0.9.0 closedtest (2)`; notes from STORE-093 §2 → Next → Save → **Start rollout to Internal testing**.
4. On the Galaxy A17: open the join link with the same Google account → Accept → install from Play → run WS4's Android sequence.
5. Report back:
   - App bundle explorer: versionCode **2**;
   - App integrity → **Upload key certificate** SHA-256 = the value in §1.
   - Pre-launch report: no crash, when it appears.

**3b. Promote to closed testing (the same bundle; no new upload).**
1. Internal testing → this release → **Promote release → Closed testing** (create the track "Closed testing" if asked).
2. Countries: **India, Lebanon**. Testers: email list `99tests closed test` (the testers' Google-account emails from 99tests), or the Google Group 99tests manages. Feedback: `matchslot.contact@gmail.com`.
3. Release name `CLOSED TEST staging - do not promote`. Then App content complete (STORE-093 §4–§5b, reviewer access §8). **Send for review.**
4. The day before Google's review, Main runs the demo-club refresh (with your approval).
5. **Testers' opt-in:** after Google publishes the closed track, Testers tab → copy the **opt-in link** → ONBOARDING Part B. Each tester opens it with the Google account on the list → "Become a tester" → install from Play.
6. A personal developer account needs **at least 12 testers opted in for 14 consecutive days** before Production access can be requested.
7. **Never** promote this build to Production: it uses the staging database.

## 4. iOS: TestFlight from your Windows computer (Paul)
PowerShell:
```
cd $HOME\CourtBook-iOS-signing\mobile
git fetch
git checkout 1f2adc83
$env:EAS_BUILD_PROFILE="closedtest"
npx eas-cli@latest whoami           # expected: paulsaad
npx eas-cli@latest submit --platform ios
```
Prompts you may see, and the safe answer:
| Prompt | Answer |
|---|---|
| "What would you like to submit?" | **Select a build from EAS** |
| the list of builds | only **`54b9f3e0…`**, 0.9.0 (1), closedtest. Anything else: Ctrl+C |
| "Log in to your Apple account?" / Apple ID and two-factor code | your own Apple ID; type the password and code yourself |
| "Select a team" | **28GH75WDR6 (Paul Saad, Individual)** |
| App Store Connect API key: "Use existing key …" | **use the existing key** |
| "Generate a new App Store Connect API key?" (only if none exists) | yes: this is an upload key for App Store Connect, not a signing certificate, and replaces nothing. Never revoke a key here |
| "App not found / create the app on App Store Connect?" | **stop (Ctrl+C) and tell me**: the app "MatchSlot: Book Courts & Play" should already exist |
| any question about certificates or provisioning profiles | **stop (Ctrl+C) and tell me**: submit needs none of them |

Expected: "Submitted your app to Apple App Store Connect!". After ≈ 10–15 min (processing), App Store Connect → TestFlight shows 0.9.0 (1).
- **Internal group** (you): install the TestFlight app on the iPhone 11 → accept the invitation → install → run WS4's iOS sequence.
- External testers only after your session passes: fill Test Information (What to Test from STORE-093 §2, feedback e-mail, privacy URL, §8 sign-in) → **Submit for Beta App Review**.
- **Never** "Submit for Review" on the App Store tab with this build.
- Finish with `npx eas-cli@latest logout`.

## 5. Focused store-install acceptance (WS4): about 20 minutes per phone
This is only what changed since the accepted phone sessions: a store-installed c6 binary, under the real app identity and signing. The full DEVICE-ACCEPTANCE-093 campaign is **not** repeated. Use the "(test)" clubs only.

**Galaxy A17 (from the internal-testing join link)**
| # | Do | Expected |
|---|---|---|
| S1 | Install from the join link; open; Play Store → MatchSlot → About this app | name **MatchSlot**, the MatchSlot icon, version 0.9.0. If MatchSlot Staging is also installed, both coexist (different apps) |
| S2 | Watch the first minute | no notification permission prompt, now or later |
| S3 | Courts | the "(test)" clubs are listed. That is the staging data, so this proves the staging environment. No real club with live bookings |
| S4 | Profile → Sign in → **Continue with Google** | back in MatchSlot, signed in; never an "Unmatched Route" screen |
| S5 | Sign out → **Email me a code** (throwaway address) → code | signed in; 18+ question and rules for a new account |
| S6 | A "(test)" club → Book → a free time → Reserve → Bookings → **Cancel booking** | confirmed, listed, cancelled; the time is free again |
| S7 | Games → a game at a "(test)" club → open its chat → send "c6 test" | the message appears once |
| S8 | Profile → Add photo → choose → crop → Use photo; then **Take a photo** once | saved and shown; the camera permission is asked only now, with the approved text |
| S9 | Profile → bottom links: Privacy policy, Deleting your account | `matchslot.app` pages, dated 22 December 2026, no "draft" |
| S10 | Close from recent apps, reopen | still signed in; photo as left; still no notification |

**iPhone 11 (TestFlight internal)**
| # | Do | Expected |
|---|---|---|
| T1 | TestFlight → MatchSlot → Install; open | **MatchSlot** 0.9.0 (1) |
| T2 | First minute | no notification prompt |
| T3 | Courts | "(test)" clubs (staging) |
| T4 | **Sign in with Apple** | signed in |
| T5 | Sign out → **Continue with Google** | back in MatchSlot (not Safari, not MatchSlot Staging), signed in |
| T6 | Reserve and cancel at a "(test)" club | as S6 |
| T7 | A game → chat → send a message | as S7 |
| T8 | Add a recent camera photo (HEIC) → crop → Use photo; then Take a photo once | upright and saved; camera asked only now |
| T9 | Close and reopen | still signed in; no notification |

**Pass rule:**
- Every Android row passes before promoting to closed testing.
- Every iPhone row passes before external TestFlight testers.

Report a failure with the row number and a screenshot. Nothing gets fixed on the phone side by hand.
