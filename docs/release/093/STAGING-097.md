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
  - Main's refusal words `be564891`.
- **Not frozen.** It freezes when s14, the website words, DI-3 and Main's review are in.
- **Staging fingerprints** are now `b4ae10f7` (Android) and `6e762a2f` (iOS). They differ from builds 4/5, which is why new builds are needed.

## 4. Native configuration checked locally on the candidate (21 Dec)
| Area | Result |
|---|---|
| Identity | MatchSlot Staging, `app.matchslot.mobile.staging`, scheme `matchslot-staging`, runtime 0.9.0, channel `staging`, EAS env `development` (release-doctor PASS) |
| Native dependencies | `package.json` and `package-lock.json` identical to builds 4/5 (int): **no new native module**. The native difference is configuration only |
| Camera (new vs builds 4/5) | Android `CAMERA` no longer blocked; iOS camera text "MatchSlot uses the camera only when you choose to take your profile photo." (image-picker plugin); `RECORD_AUDIO` still blocked. Prebuild check PASS |
| Location | coarse + fine (approximate by default), when in use only |
| Privacy manifest (staging) | Photos/Videos linked; Device ID **linked** (push is on in staging); Payment Info linked; prebuild check PASS |
| Notifications | expo-notifications ~58.1.9 and expo-task-manager as SDK; POST_NOTIFICATIONS allowed; no background fetch; aps-environment and Sign in with Apple entitlements PASS |
| Push credentials | Firebase staging file (EAS secret), FCM v1 and APNs: reported by Paul, validated only by an authorized build. The iOS provisioning push capability is re-synced at the first iOS build |
| Authentication | Google return `matchslot-staging://auth-callback` (already in staging Redirect URLs); D5 return fix included; Apple client hint per bundle |
| Database stage | **FAIL until s14** (the request functions are not in s13's client list): this is the intended guard |
| Closed-test profile from the same tree | fingerprints unchanged: `d86296ce` (Android), `25230d0e` (iOS) |

## 5. c5 against the new database (independent check, 21 Dec)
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
