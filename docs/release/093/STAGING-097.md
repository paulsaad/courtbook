# Next staging release: new staging native builds (Paul's option A, 21 Dec 2026)

One shared codebase. Environments differ only by build profile and EAS environment. Never a staging-only line.
This page covers preparation only. Every build, database change and publication needs Paul's separate GO.

## 1. Order (nothing overtakes the closed test)
1. **Closed-test joint window** (READINESS §12b):
   - legal verified, then the two free checks-only runs;
   - Paul's build GOs;
   - one `stage_attest`;
   - the Android and iOS closed-test builds from c5 `bc699b09`;
   - no database change in between.
2. **Main:** refresh fix `df44d41d` onto int ("GO int refresh-balance"), then R1.
3. **Main:**
   - s14 = 0163 lesson requests + CR-3 (`aux/096-cr3`, after his review) + final hardening, numbered;
   - website words (CR-3, 40P01) and privacy and deletion wording (DI-3);
   - the consolidated candidate merged into int.
   **Aux:** `mobile/release/requirements.json` moved to s14, so the stage, inventory and OTA guards go green.
4. **Joint acceptance:**
   - CI on the int head;
   - stage-compat at s14 for the new app **and for c5**;
   - localdb;
   - website journeys at s14;
   - Main's ACCEPT.
5. **Paul's GOs, in order:**
   - staging-db backup, then apply s14;
   - website deploy;
   - checks-only for staging Android and iOS (free);
   - "GO build staging android+ios <int sha>";
   - a `stage_attest` within 24 h before the builds.
6. **Aux:** verify the artifacts (`verify_aab`-style checks for the staging APK, `verify_ipa`). Then Paul installs on the Galaxy A17 and the iPhone 11.
7. **Later fixes:** staging OTAs on these builds, gated by the fingerprint check as usual.

## 2. EAS allowance (Paul, OWNER-ACTIONS B3 / READINESS C15)
| Builds | Count |
|---|---|
| Closed test: Android + iOS (c5) | 2 |
| New staging: Android + iOS | 2 |
| **Total needed** | **4** |
| Recommended spare for one rebuild | +1–2 |

Checks-only runs and OTA updates use no build allowance.

## 3. Candidate
- **Branch:** `aux/097-staging-ota`. It contains:
  - c5;
  - the next-version fixes;
  - coaching (app, website, server 0163);
  - CR-3 and its follow-ups;
  - the OTA safeguard;
  - Main's refusal words `be564891`;
  - Main's `dev/096-coach-requests-all` `9e534228` (0163 as adopted, 0164 s14 hardening, website coaching words), merged in `245c8726`;
  - the Arabic-ready native layer and `requirements.json` at s14 (provisional), `d9d2de77`.
- **Not frozen.** It freezes when Main's s14 manifest (schema fingerprint), DI-3 and his final review are in, and every release guard passes (Paul, 21 Dec).
- **Staging fingerprints** (`d9d2de77`): `b75e0f9f` (Android), `ff96333f` (iOS). They differ from builds 4/5, which is why new builds are needed.

## 4. Native configuration checked locally on the candidate (21 Dec)
| Area | Result |
|---|---|
| Identity | MatchSlot Staging, `app.matchslot.mobile.staging`, scheme `matchslot-staging`, runtime 0.9.0, channel `staging`, EAS env `development` (release-doctor PASS) |
| Native dependencies | one new native module since builds 4/5: **expo-localization ~58.0.5** (SDK-matched; linked without its config plugin). Everything else identical to int |
| Screen direction (new) | Android `supportsRtl` **true** again (withLtrLayout removed); JavaScript keeps the English interface left to right (`lib/direction.ts`): one restart on the first start of an Arabic-language Android phone, never a loop. See §4a |
| Camera (new vs builds 4/5) | Android `CAMERA` no longer blocked; iOS camera text "MatchSlot uses the camera only when you choose to take your profile photo." (image-picker plugin); `RECORD_AUDIO` still blocked. Prebuild check PASS |
| Location | coarse + fine (approximate by default), when in use only |
| Privacy manifest (staging) | Photos/Videos linked; Device ID **linked** (push is on in staging); Payment Info linked; prebuild check PASS |
| Notifications | expo-notifications ~58.1.9 and expo-task-manager as SDK; POST_NOTIFICATIONS allowed; no background fetch; aps-environment and Sign in with Apple entitlements PASS |
| Push credentials | Firebase staging file (EAS secret), FCM v1 and APNs: reported by Paul, validated only by an authorized build. The iOS provisioning push capability is re-synced at the first iOS build |
| Authentication | Google return `matchslot-staging://auth-callback` (already in staging Redirect URLs); D5 return fix included; Apple client hint per bundle |
| Database stage | **FAIL until s14** (the request functions are not in s13's client list): this is the intended guard |
| Closed-test profile from the same tree | now `7e1ee52c` / `93aff695` (screen direction + expo-localization), so different from c5 (`d86296ce` / `25230d0e`). No effect on c5: closed-test builds and updates come only from `release/closedtest`. The next closed-test or production build comes from this line |

## 4a. Native requirements: FROZEN for builds 6/7 (Aux, 22 Dec, candidate `b81af4fa`)

Whatever is in builds 6/7 can change by update afterwards; nothing below needs builds 8/9. No speculative dependency was added: the only new native module since builds 4/5 is `expo-localization` (SDK-matched ~58.0.5).

| Area | In builds 6/7 (staging) | Production build (later, new anyway) |
|---|---|---|
| Camera ("Take a photo") | Android `CAMERA` allowed, `RECORD_AUDIO` blocked; iOS camera text (English + Arabic) | same |
| Photo picker / uploads | expo-image-picker (no photo-library permission: the system picker), expo-image-manipulator; uploads switched by channel | production photo project (Main) |
| Privacy manifest / declarations | staging manifest = store answers (Photos, Device ID linked, Payment Info) | production values; closed test keeps Device ID not linked |
| Android permissions | location coarse+fine (approximate by default), POST_NOTIFICATIONS, CAMERA; no background location, no microphone | same |
| iOS permission texts | camera, location when in use: **English and Arabic** (`locales/ar.json` → ar.lproj, checked by prebuild) | same texts; Paul approves the Arabic |
| Arabic / RTL | Android `supportsRtl` true; direction chosen in JavaScript with a one-restart guard | none |
| Device language | `expo-localization` (phone languages on iOS) | none |
| Push | expo-notifications, Firebase staging file (EAS), APNs key; staging channel only | production bundle IDs + production FCM file and APNs in EAS, production push secret and tables (J1) |
| Notification icon | staging notification icon (release doctor: approved artwork PASS) | production icon |
| Badges | count = Bell + Messages; iOS asks `allowBadge`; Android: number or dot depends on the launcher | nothing more |
| Google sign-in | return `matchslot-staging://auth-callback` (D5 fix) | production redirect URL |
| Apple sign-in | entitlement, per-bundle client hint | Apple revocation configuration (A3) |
| Deep links | scheme `matchslot-staging`, `+native-intent` | scheme `matchslot` |
| Secure storage | expo-secure-store (session, choices, language) | same |
| Map | MapLibre native + OpenFreeMap; list fallback | same |
| Crash reporting | Sentry native SDK, no sessions, no native breadcrumbs, JS scrubbing | production DSN/environment |
| Account deletion | in app (JavaScript) | production deletion schedule (I1) |
| OTA | runtime 0.9.0, channel `staging`, update identity gate | channel `production` |

**Fingerprints of the frozen layer (`b81af4fa`, staging):** Android `c14379de`, iOS `364683a9`. Builds 4/5: `858f6a5a` / `36abc53a` (different, as expected for option A).

**Release doctor (staging, on the committed tree):** every local check PASS (identity, runtime 0.9.0, channel and environment, separation, notification capability and modules, artwork, prebuild native configuration, iOS entitlements, type check, **database stage s14 complete through 0165**). "BLOCKED" lines are external facts a local check cannot see (Firebase file in EAS, provisioning, server push) and a stale blocker list from 0.9.0 (staging "at 0135", push "off"): to be refreshed, not a defect of the candidate.

**Arabic release control:** offered only on the `staging` channel; the closed-test and production binaries stay English until Paul approves (a reviewed one-line change, by update).

## 5. c5 against the new database (independent check, 21 Dec)
- **0164 added since:** it only revokes 9 internal helpers from client roles (8 new in 0163, plus `push_category`, already revoked since 0124). c5 calls none of them, so 0164 changes nothing for c5. The new app passes every database suite at s14 with 0164 (localdb 84/84).
- **stage-compat** `bc699b09:0163:0162`: 0 missing, 0 regressions, 0 refused.
- **c5's whole test suite** (4379 tests, including every localdb suite) with 0150–0162 **+ 0163 with CR-3** applied: **4371 passed**.
  - The 8 failures are the inventory guards, which fail only because an unreviewed 0163 file sits in the tree. The same suites pass, 123/123, without it.
- **Still Main's** on a staging copy, before applying:
  - a read-only count of existing player overlaps;
  - the ct-094 fixtures check;
  - the website journeys.

## 6. Device checks on the new staging builds (Paul)
- **Camera:** first "Take a photo" asks for the camera; refuse it, then allow it in Settings; the photo saves.
- **Push:** a notification arrives, and its tap opens the right screen.
- **Sign-in:** Google and Apple return to the app, signed in.
- **Coaching:**
  - request, accept, decline, withdraw;
  - the limits;
  - a CR-3 conflict between two coaches;
  - the Lebanon-time line with the phone set to India;
  - A17b and A18.
- **Language (new):** Profile → Language → العربية: one restart, the app is in Arabic, right to left (tabs, arrows, back). Switch back to English: one restart, all English. Then set the phone itself to Arabic with the app on English: it stays English; close and reopen: still English, no restart loop.
- **Arabic phone, no choice made (new):** reinstall-free check: a phone set to Arabic that never chose opens in Arabic.
- **iPhone permission texts (new):** with the iPhone in Arabic, the camera and location questions are in Arabic.
- **Phone numbers in Arabic (new):** a club's phone shows "+961 …" with the + in front.
- **Badge:** the app icon shows the unread count (Bell + Messages) on both phones; it clears when read.

## 7. Qualification of the shared candidate `8ae85736` for staging builds 6/7 (Aux, overnight 22–23 Dec)
`prep/097-staging-candidate-2` = `aux/097-staging-ota` = `8ae85736`: frozen; c6 workflow fix included.

**Native fingerprints (staging, computed locally):** Android `d8e9b5fe`, iOS `166227eb`.
- These are unchanged by the workflow-only commit. They differ from staging builds 4/5 (`858f6a5a` / `36abc53a`) and from c6 (`d86296ce` / `25230d0e`).
- So no update from this line can reach either installed build: `mobile-update.yml` publishes only to a finished build with the same fingerprint on the same channel.
- **The Arabic interface therefore cannot reach c6 by an update.** The closed-test channel also only accepts updates published from `release/closedtest`.

**Database prerequisite, proven with the stage checker (local scratch databases):**
| App code | Database stage | Missing / regression / refused |
|---|---|---|
| candidate `8ae85736` | 0165 (s14) | **0 / 0 / 0** (51 table, 216 RPC calls) |
| candidate `8ae85736` | 0162 (today's staging) | **5 / 5 / 0**: `my_lesson_requests`, `request_lesson`, `withdraw_lesson_request`, `decide_lesson_request`, `coach_free_times`. **s14 is required before builds 6/7.** |
| c6 `1f2adc83` (closed testers) | 0165 | **0 / 0 / 0**: applying s14 on staging does not break the closed test |
| staging installs (S12.1, R13 `326c5127`) | 0165 | **0 / 0 / 0**: builds 4/5 keep working after s14 |

**Order for builds 6/7 (each step with Paul's GO):**
1. Main applies s14 (0163–0165) on staging with its backup, then runs `stage_attest` showing staging=0165.
2. Main records the stage in `.github/tests/website-stage-compat/deployed-stages.txt` (staging=0165, run id, applied sha) on the candidate line. **The build's database gate reads this file; at 0162 it refuses the candidate**, as the table shows.
3. Aux posts on #517 the run numbers to expect, then dispatches checks-only. The new identity gate must print `app.matchslot.mobile.staging` twice:
   `gh workflow run mobile-build.yml --ref prep/097-staging-candidate-2 -f app=staging -f platform=android -f checks_only=true` (and `-f platform=ios`).
4. With Paul's build GO: the same commands with `checks_only=false`. 2 EAS builds; versionCode 6 and buildNumber 7 continue the staging counters.
5. Device acceptance: PREP-098 §5 (Arabic), coaching journeys, then Paul's phones.

**Channels:**
| Channel | App | Database | Updates published from |
|---|---|---|---|
| `staging` | MatchSlot Staging (`app.matchslot.mobile.staging`) | staging | any branch, fingerprint-matched |
| `closedtest` | MatchSlot (`app.matchslot.mobile`) | staging | `release/closedtest` only |

- The app refuses at run time any database that doesn't match its identity and channel (`checkConnection`).
- The closed-test update workflow sets `EAS_BUILD_PROFILE=closedtest` (since 20 Dec), so `eas update` already resolved the right identity. The build workflow lacked this until c6.

**Native dependencies and permissions:**
- Nothing new since the native freeze (§4a): `expo-localization` (no plugin, no permission), the `ar` locale file, and `supportsRtl`.
- The Android permission set is c6's plus nothing. A verifier profile for staging is not needed for internal builds.

## 8. Builds 6/7 from the bilingual candidate (Aux, night 23–24 Dec): ready except Paul's GOs
Supersedes the ref in §7 step 3. Nothing has been built.

**Candidate:** `aux/102-tab-avatar` = **`39220439`**. Main may re-cut it as a `prep/` branch, with the same tree.
- Contents:
  - int `ad7b8b25` (= Main's candidate `6c17cfa0` + the s14 stage record R15, staging=0165, X 51437965159);
  - the photo upload fix `7ff8ae6b` (the c6.1 transport, reviewed by Main);
  - the Profile-tab avatar `03ae5ad7` (WS2);
  - the photo quality suite `39220439` (WS3).
- English and Arabic (IBM Plex Sans Arabic, Inter for English), persistent language switch, RTL, club management and coaching as in `6c17cfa0`.
- Since `6c17cfa0`, JS only: no new native module, permission or plugin.
- Tests: full jest **4538 passed / 0 failed** (87 skipped as before), tsc 0, check:shared ok, script tests 98/0.
- CI on `39220439`: Workflow ✓, Website ✓, Mobile (see #517).

**Identity and native layer (unchanged since the freeze, §4a):**
| | Android | iOS |
|---|---|---|
| App | MatchSlot Staging, `app.matchslot.mobile.staging` | same |
| Scheme / channel / runtime | `matchslot-staging` / `staging` / `0.9.0` | same |
| EAS profile | `staging`: internal distribution, APK, env `development`, `autoIncrement`, remote version source | `staging`: internal (ad hoc), same env |
| Staging fingerprint | **`d8e9b5fe`** (= `6c17cfa0`) | **`166227eb`** (= `6c17cfa0`) |
| Expected number | **versionCode 6** | **buildNumber 7** |
| Signing | existing EAS staging keystore, unchanged | existing ad hoc provisioning (registered devices), unchanged |

These fingerprints differ from builds 4/5 (`858f6a5a` / `36abc53a`) and from c6 (`d86296ce` / `25230d0e`). No update can cross between these lines.

**Database:**
- Staging is at 0165 (AUTH-S14), and the candidate's `deployed-stages.txt` records staging=0165, so the build gate accepts it.
- If Main runs `ct_094_refresh` (D2) first, X (51437965159) no longer covers the build. One fresh `stage_attest` is then needed within 24 h before the builds (Main's run, Paul's GO).

**Sequence (each step on #517 first, run IDs announced):**
1. Free checks-only runs (no credit). The identity gate must print `app.matchslot.mobile.staging`:
   ```
   gh workflow run mobile-build.yml --ref <candidate> -f app=staging -f platform=android -f checks_only=true
   gh workflow run mobile-build.yml --ref <candidate> -f app=staging -f platform=ios -f checks_only=true
   ```
2. Paul: **`GO build staging android+ios <sha>`**. Then the same commands with `checks_only=false`.
3. Aux verifies the artifacts before install:
   - APK: package, versionCode 6, signer = staging keystore, fingerprint, channel, runtime, no extra permission;
   - IPA: bundle ID, build 7, provisioning profile, entitlements.

**Credit use:** 2 EAS builds (1 Android, 1 iOS). Allow 1 spare for a rebuild.

**Install and acceptance (Paul):**
- Android: install the APK from the EAS build page on the A17. It installs alongside the store app (separate ID).
- iPhone: install via the EAS internal link (device already registered).
- Then the §6 checks, plus:
  - **Language:** switch to العربية, one restart, all screens right to left in IBM Plex. Back to English. Persistence after closing the app.
  - **Profile tab avatar (new):** no photo → person icon; add a photo → after approval it appears in the tab (selected: emerald ring). Remove it → icon at once. Sign out → icon. Sign in as another account → never the previous face.
  - **Photos:** P1–P7 of C61-OTA.md, on the staging app.
  - **Club management and coaching:** the §6 coaching rows, and the club workspace (calendar, walk-in, cancellation, money).

## 9. Combined candidate and the OTA question (Aux, 24 Dec): **new builds are required**
**Candidate:** `prep/102-combined` = **`52daed1c`**. It contains:
- Aux `e5136f35`: Arabic audit A1–A8, the Profile-tab avatar, the photo fix and suite, `place_unavailable` words;
- Main's W16 website line `2499f3a9`: published legal text, Arabic tablet and desktop, notices live region;
- int `ad7b8b25` (R15 staging=0165).

`mobile/` = `e5136f35`.

**CI on `52daed1c`:** Mobile 51546897795 ✓, Website 51546897717 ✓; Database checks requested from Main. Locally: jest 4552/0, tsc 0, check:shared ok, LOCAL_DB 87/87.
(The earlier failure on `32cc9484`, Website 51470167436, was `lessonRequests.test` "the website's words are the app's": `place_unavailable` existed in the app only. Fixed on both sides in `870bd09e`; the parity tests were made stricter, not weaker. Main ACCEPTED it.)

### Can a staging update reach the installed staging apps instead of new builds? No.
| | Installed staging builds 4/5 | Candidate `52daed1c` (staging) |
|---|---|---|
| Android fingerprint | `858f6a5a` | **`d8e9b5fe`** |
| iOS fingerprint | `36abc53a` | **`166227eb`** |
| Native modules since builds 4/5 (§4a) | — | `expo-localization` (new native module), the RTL setting (`supportsRtl`), the camera permission and plugin, iOS Arabic permission texts, the privacy manifest entries |

- The fingerprint is a hash of the native project (modules, plugins, permissions, app config). It differs here because real native changes were added (listed above), not only because of a hash rule.
- An update with a different fingerprint would run JS that calls a native module (`expo-localization`) the installed binary doesn't contain. That would be a crash at start, which is exactly why `mobile-update.yml` refuses to publish unless a finished build with the same fingerprint exists on the same channel.
- **Proof without a hash argument:** a free `mobile-update` check run (`app=staging`, `approved_builds=<builds 4/5 IDs>`) would stop at step "The update matches the approved, installed builds" with "no matching build". It can be run on request, with Paul's approval of the `eas` gate, costing no credit.

### Neither a staging update nor a staging build can touch the closed test
- **Different app:** staging is `app.matchslot.mobile.staging`; the closed test is `app.matchslot.mobile`. They are installed side by side; a build of one can't replace the other.
- **Different channel:** `staging` vs `closedtest`. `mobile-update.yml` publishes `app=closedtest` only from `release/closedtest` (B′ rule), and that branch is unchanged at `1fd2cae6`.
- **Different fingerprint:** the candidate under the closed-test profile is Android `461f3fbb` / iOS `1b6036d3`, not c6's `d86296ce` / `25230d0e`. So even a mistaken closed-test publish from this tree is refused by the fingerprint step.

### Builds 6/7: evidence and order (each paid step on Paul's GO)
| Item | Value |
|---|---|
| Ref | `prep/102-combined` `52daed1c` (or Main's next re-cut with the same `mobile/` tree) |
| Runtime | `0.9.0` (appVersion policy) |
| App / scheme / channel | MatchSlot Staging `app.matchslot.mobile.staging` / `matchslot-staging` / `staging` |
| EAS profile | `staging`: internal distribution, Android APK, env `development`, `autoIncrement`, remote version source |
| Expected numbers | Android **versionCode 6**, iOS **buildNumber 7** |
| Signing | Android: the existing EAS staging keystore (not the live upload key; Main's safeguard refuses the live key on staging). iOS: the existing ad hoc profile with the registered iPhone 11 |
| Database stage | staging 0165 recorded (R15); **after Main's ct-094 refresh, one fresh `stage_attest` within 24 h before the builds** |
| Credits | 2 builds (+1 spare) |

1. Main: refresh → audits → **`stage_attest`** (Paul's GOs).
2. Aux posts the run IDs, then the two **free** checks-only runs: `gh workflow run mobile-build.yml --ref prep/102-combined -f app=staging -f platform=android -f checks_only=true`, and the same with `-f platform=ios`. Paul approves the gates. Expect identity `app.matchslot.mobile.staging` and a database gate PASS.
3. Paul: **`GO build staging android+ios 52daed1c`**. The same two commands with `checks_only=false`.
4. Aux verifies the APK and IPA (identity, numbers, signer, channel, runtime, permissions).
5. **Install:**
   - **A17:** open the EAS build link on the phone → Download → Install. It installs next to the store MatchSlot.
   - **iPhone 11:** open the EAS internal link in Safari → Install.

   Then the §6/§8 checks.

## 10. Final staging candidate for builds 6/7 (Aux, 24 Dec evening): `aux/109-staging-candidate` = **`a9737e4b`**
Supersedes §9's ref. Nothing built; every paid or hosted step waits for Paul's GO.

**Contents** (merges only, fast-forward-able from int):
| Part | Commit | What |
|---|---|---|
| Main's combined candidate | `prep/102-combined` `fb849d26` | Aux `e5136f35` (Arabic A1–A8, Profile-tab avatar, photo fix and suite, `place_unavailable` words) + W16 website line + website Arabic fixes |
| Club management | `aux/105-club-parity` (G1 cancel after check-in incl. after the end, G3 cancelled bookings in the List, G5 player preview; screen test) | existing RPCs only (0142, 0125, 0138) |
| Arabic | `aux/108-arabic-2` `c2723d17` | A9 About rows, A10 hour unit (Main's rule) |
| int | `int/pilot-26nov-staging` `a7cc723e` | exposure-detail audit (supabase/staging only) |
| Build safeguards | `dev/101-build-safeguards` `5b4bf583` (Main) | keystore required, live upload key pinned, staging refused with the live key, one build per signing identity |

**Left out on purpose:** `aux/104` deletion code (server not deployed; off), `aux/106` lesson-sheet `place_unavailable` handling and `aux/107` chat deleted-author (both wait for drafts 0173/0171), G2 money corrections (after the campaign), G6 closure (website-only), optional photo tests P1–P7 (deferred). The no-show procedure for ended bookings without check-in is unchanged.

**Evidence on `a9737e4b`** (mobile/ identical to `dc99a86a`):
- jest 4588/0 (87 skipped), tsc 0, check:shared ok, nodetest 98/98, LOCAL_DB 87/87, no ar.json/ar-web.json duplicates.
- Workflow tests run locally: eas-credentials-check 71/0, build-safeguards 7/0, checks-only, credential-environments, secret-guard-cases 54/0.
- CI: Mobile 51671783050 ✓, Website 51671782942 ✓, Workflow 51671783105 ✓. **Database checks: Main to dispatch.**
- Fingerprints: staging Android **`d8e9b5fe`**, iOS **`166227eb`** (= §9; JS-only changes since). Under the closed-test profile `461f3fbb` / `1b6036d3` ≠ c6 `d86296ce` / `25230d0e`, so nothing from this tree can be published to the installed closed-test apps.

**Branch for the builds.** The `eas` environment allows exact named branches only. `int/pilot-26nov-staging` `a7cc723e` is an ancestor of `a9737e4b`, so the clean route needs no settings change:
1. Main: independent acceptance of `a9737e4b`; Database checks green.
2. Paul: `GO int a9737e4b` → Main fast-forwards int (no force).
3. Main: `stage_attest` within 24 h before the builds (Paul approves the gate).
4. Aux posts the run IDs on #517, then two **free** checks-only runs from int: `gh workflow run mobile-build.yml --ref int/pilot-26nov-staging -f app=staging -f platform=android -f checks_only=true`, and the same with `-f platform=ios`. Paul approves each `eas` gate. Expect: stage PROVEN, credentials check passes (staging keystore, not the live key), the EAS build step skipped, and no new build in the expo.dev list.
5. Paul: **`GO build staging android+ios a9737e4b`** → the same two commands with `checks_only=false`. Expected numbers Android versionCode 6, iOS buildNumber 7; 2 credits.
6. Aux verifies APK and IPA (identity `app.matchslot.mobile.staging`, channel `staging`, runtime 0.9.0, signer = staging key, permissions incl. Arabic iOS texts), then install as §9 step 5.

## 11. Builds 6/7: complete procedure and focused phone acceptance (Aux, 25 Dec night)
Candidate **frozen at `5c04bff9`** (= `a9737e4b` + A7-1 `fb01444d`, Paul's GO 25 Dec; **ACCEPTED by Main**, #517 8069088381). CI: Database 51797959782 ✓ (5/5), Mobile 51794294511 ✓, Website 51794294482 ✓; Workflow unchanged (no `.github` diff; 51671783105). The builds come from Main's stage-record commit on top of it: the record line only, revdiff = record.

**Procedure. Every step waits for the one before it.**
1. **Main's independent acceptance** of `a9737e4b`: **ACCEPTED** (Main, 25 Dec handover; Database checks 51679023376, all 5 green).
2. **Paul `GO int 5c04bff9`: DONE** (Main, 25 Dec 14:54Z; int `a7cc723e` → `5c04bff9`, fast-forward).
3. **Fresh attestation.** All six staging operations are done (newest run 51676538425). Main starts `stage_attest` from int at `a9737e4b`; Paul approves the gate. It must stay the newest staging-db run until the builds.
4. **Paul `GO stage-record`.** Main commits `staging_attested_run_id` and moves int to that commit in one step. That commit is called **B** below.
5. **Free checks.** Aux posts the two run IDs on #517 first, then dispatches `mobile-build.yml --ref int/pilot-26nov-staging -f app=staging -f checks_only=true`, once with `platform=android` and once with `platform=ios`. Paul approves each `eas` gate. Expect:
   - stage PROVEN, naming the step 3 run;
   - the credentials check passes with the staging keystore (the live upload key is refused for staging);
   - the build step skipped, and no new build in expo.dev.
6. **Paul `GO build staging android+ios B`.** The same two runs with `checks_only=false`, within 24 h of step 3's read time. Expect Android versionCode 6 and iOS buildNumber 7: 2 credits.
7. **Artifact verification (Aux, before any install):**
   - Android: package `app.matchslot.mobile.staging`, versionCode 6, versionName 0.9.0, signer = the staging keystore (not `B6:20…DA:ED`), channel `staging`, runtime 0.9.0, no `AD_ID`, permissions as §4a (camera added).
   - iOS: bundle `app.matchslot.mobile.staging`, build 7, ad hoc profile containing the iPhone 11, channel and runtime as Android, Arabic permission texts present, privacy manifest present.
   - Fingerprints match the build log: local `d8e9b5fe` / `166227eb` at `a9737e4b`, unchanged by the record line.
8. **Install** (§9 step 5): A17 from the EAS link → Download → Install; iPhone 11 from the EAS internal link in Safari. The staging app installs next to the store MatchSlot and does not replace it.

**Focused phone acceptance: only what builds 4/5 lack.** About 15 minutes per phone, on the staging app (green "STAGING" mark), signed in with your own staging account.
| # | Check | Expected | Why this build |
|---|---|---|---|
| B1 | Profile → About this app, after opening twice | version 0.9.0, build **7** (Android: the failed 0515e546 used 6) / **7** (iOS), **Code: Built-in** | new binary. The staging channel still holds older 0.9.0 updates published for builds 4/5. expo-updates loads a downloaded update only if it is newer than the embedded code, so they must not start. **If About shows Code: Update, stop and report it**: the phone would be running old code on the new binary |
| B2 | Profile → Language → العربية | the whole app turns right-to-left, in Arabic, in the IBM Plex Arabic font; switching back to English works | expo-localization and RTL are new native parts |
| B3 | In Arabic: Courts → a "(test)" club → a day | dates, times, durations ("1 س 30") and prices ("$15/س") are in Arabic | A10 and date translation |
| B4 | In Arabic, iPhone: Profile → photo → Take a photo | the camera permission question is in Arabic; the camera opens | iOS Arabic permission texts, camera plugin |
| B5 | Profile → photo → from the library (both phones) | saved; the Profile tab icon shows your photo (or "pending" until it is approved) | photo fix and tab avatar in a binary |
| B6 | Desk (an owner or manager test account) → Calendar → List | cancelled bookings are listed, marked cancelled | G3 |
| B7 | Desk → a confirmed booking → **Arrived**, then **Cancel after check-in…** → pick a reason → confirm | the warning, then "Cancelled after check-in. The time is free again." | G1 |
| B8 | Desk → Settings → what players will be offered | the player preview for the next days | G5 |

| B9 | In Arabic: open a club, then go back (Android back button; iPhone swipe from the **right** edge) | back works; arrows and lists mirror (chevrons point left) | RTL navigation |
| B10 | Desk → a booking that **ended without check-in** | no Cancel and no Move. **Mark as no-show** is offered (A7-1, in `5c04bff9`) | preservation check |
| B11 | Desk → Walk-in → pick a time → tap **Book** twice quickly | exactly one walk-in appears in the calendar | duplicate walk-in protection, preservation check |

**Readiness behind the steps (existing evidence, nothing re-run):**
- **Profiles:** `eas.json` `staging` = internal distribution, APK, channel `staging`, `APP_VARIANT=staging`, autoIncrement (so Android 5→6 and iOS 6→7 are expected, or the next free numbers EAS reports; the artifact check reads the actual numbers).
- **Credentials:**
  - Android: the staging keystore that signed builds 4/5.
  - iOS: the staging ad hoc profile with the iPhone 11 (builds 4/5).
  - Main's safeguards (in `a9737e4b`) refuse a credential set without a keystore, refuse the live upload key for staging, and allow one build per signing identity at a time.
  - The free checks-only runs (step 5) prove both before any credit is spent.
- **Targeting:** the staging variant reads the EAS `development` environment (staging Supabase URL and anon key); the legal links open the published `matchslot.app` pages. The update guard checks push, payments and E2E stay off.
- **Fingerprints:** `d8e9b5fe` / `166227eb` at `a9737e4b`. The record commit changes no app file.
- **Attestation:** the gate needs the named run and the newest staging-db runs at the build commit except the record, read within 24 h.

**Not repeated** (already proven on these phones or by tests):
- sign-in methods, booking and cancelling, chat, the legal links;
- push stays off;
- duplicate walk-in protection (request-id replay; jest and database tests);
- the no-show procedure (unchanged).

## 12. Build 6 failure and Option 1 (Paul, 25 Dec): Android rebuilt alone; iOS build 7 kept
**What happened:**
- **Android:** run 51813794917 → EAS `0515e546` (versionCode 6, commit `2ffa0c8c`) failed after 16 min in `:app:lintVitalRelease`. Error: `values-b+ar/strings.xml`: `NSCameraUsageDescription` / `NSLocationWhenInUseUsageDescription` "translated here but not found in default locale [ExtraTranslation]". The flat `mobile/locales/ar.json` (iOS permission texts) was also applied to Android.
  - **Credit:** most likely consumed (Expo waives only failures under 3 minutes).
- **iOS:** run 51813810918 → EAS **`4babbc95-7820-4014-ac07-9ec795c5a3db`**, buildNumber **7**, from `2ffa0c8c`. Successful; **kept** (Paul).

**Fix:** `aux/112-android-locales` `898bd07c`.
- `locales/ar.json` nests the two texts under `"ios"`, the per-platform form in Expo's localization guide.
- Prebuild: Android `values-b+ar/strings.xml` = `<resources/>`; iOS `ar.lproj/InfoPlist.strings` keeps both approved texts.

**Prevention:** `82a39f8b` (+ `f4a0b6ba`: no Sentry upload in the lint job) adds `.github/workflows/mobile-android-lint.yml`, which runs `:app:lintVitalRelease` (staging and closedtest) on a free GitHub runner on every change to the generated Android project.
- Control branch `aux/112-lint-control` `187e91cc` (= `5c04bff9` + the workflow) is expected to **fail** with ExtraTranslation.
- **Result:** fix `f4a0b6ba`: run 51822367255, green for staging and closedtest. Control `5604d02e`: run 51822370627, failed with the exact ExtraTranslation error. Other CI on `f4a0b6ba`: Mobile 51822367262, Website 51822367254, Workflow 51822367206, all ✓.

**Native fingerprints after Option 1 (recorded):**
| App | Built from | Fingerprint | OTA from the new tree |
|---|---|---|---|
| iOS staging build 7 (`4babbc95`) | `2ffa0c8c` (flat `ar.json`) | `166227eb` | **no**: the new tree's iOS fingerprint is `b198a09e` |
| Android staging build 6 (rebuild, pending GO) | the candidate with `898bd07c` | `30802013` | yes |

**OTA limitation, until the next iOS native build:**
- A staging update published from the new tree reaches Android only. `mobile-update`'s fingerprint gate finds no matching iOS build and refuses `platform=ios`.
- An iOS-only update would have to come from a tree whose iOS fingerprint is still `166227eb`, which means without `898bd07c`. Avoid this; prefer a new iOS build when one is next needed.
- Both apps carry the same JS features. The only file difference is the Arabic locale JSON, which iOS reads identically in both forms.

**Candidate for the Android rebuild: `prep/113-android-locales-int` = `c63ee0ae`.**
- **ACCEPTED by Main**, #517 8072714077 and 8073339573.
- Parents: int `2ffa0c8c` + fix `f4a0b6ba`. Vs `f4a0b6ba` only the stage record differs; vs int only the 3 files. Aux verified both.
- **CI:** Database 51824518923 (5/5), Mobile 51824519708, Website 51824519669, Workflow 51824519748, Android release lint 51824519711 (staging and closedtest), all ✅.
- **Fingerprints:** Android `30802013`. iOS build 7 stays `166227eb`.
- Adding the lint to `mobile-build.yml`'s checks-only job is agreed with Main as a follow-up after this rebuild.

**Sequence to the Android rebuild (each on Paul's GO):**
1. Main reviews `898bd07c` and `82a39f8b`, and runs Database checks on the new candidate.
2. The lint is green on the fix and failed on the control.
3. `GO int <new candidate>`.
4. The `stage_attest` gate.
5. `GO stage-record`.
6. The free checks-only run, Android.
7. `GO build staging android <record commit>`, within 24 h of step 4.
8. Artifact check.
9. Install the A17 and iPhone 11, then B1–B11.

## 13. Builds done (25 Dec), artifact check
| | Android | iOS |
|---|---|---|
| EAS build | `e69c55fe-6af3-4cbc-a159-ac28de2ad719` (run 51847153076) | `4babbc95-7820-4014-ac07-9ec795c5a3db` (run 51813810918) |
| Commit | `346b673f` | `2ffa0c8c` |
| Profile, distribution | staging, INTERNAL | staging, INTERNAL |
| Identifier | `app.matchslot.mobile.staging` | `app.matchslot.mobile.staging` |
| Version / build | 0.9.0 / **7** | 0.9.0 / **7** |
| Runtime, channel | 0.9.0, staging | 0.9.0, staging |
| Fingerprint | `308020135a93…` (= local) | `166227eb78b3…` (= local at `2ffa0c8c`) |

**File-level check: PASS** (26 Dec, after Paul allowed `expo.dev`, `api.expo.dev` and `wf-artifacts.eascdn.net`).

| Check | Android APK (sha256 `921ab9de…93d3`, 160 MB) | iOS IPA (sha256 `a76ce543…2a8f`, 21.8 MB) |
|---|---|---|
| Identity | `app.matchslot.mobile.staging`, versionCode 7, 0.9.0, minSdk 24, target 36 | `app.matchslot.mobile.staging`, build 7, 0.9.0, "MatchSlot Staging", iOS 16.4+ |
| Signer | APK v2 signature; certificate SHA-256 `1960AE50…FA1C17C7` = the staging keystore (**not** the live `B6:20…DA:ED`) | ad hoc profile, team 28GH75WDR6, 1 device (iPhone 11), expires 2027-11-13, `get-task-allow` false |
| Updates | runtime 0.9.0, `u.expo.dev/e55084d2…`, header `expo-channel-name: staging`, check on launch ALWAYS | `Expo.plist`: runtime 0.9.0, same URL, channel staging |
| Database | bundle refers only to `pwznauyioqykdwodwpvx` (staging); no `sk_live_`, no `service_role`, no harness URL | the same |
| Arabic locale | `resources.arsc` holds no `NSCameraUsageDescription` (the fix in effect) | `ar.lproj/InfoPlist.strings`: both Arabic texts |
| Permissions / privacy | CAMERA, coarse location, notifications; no `AD_ID`; no media-read permission | camera and location texts; no photo-library text; entitlements: push (production), Sign in with Apple, no associated domains; privacy manifest: no tracking, 14 types as `app.json` (incl. Payment Info, deliberate and tested) |

**Result:** both files are the builds the procedure expects, and they can be installed.
