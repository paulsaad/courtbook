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

## 4a. Native requirements: complete list before freezing (Aux, 21 Dec)

Anything native that the public launch needs must be in a build; whatever is in builds 6/7 can then change by update.

| # | Requirement | In builds 6/7 (staging) | Needed later in a build | Status |
|---|---|---|---|---|
| N1 | Camera for "Take a photo" | yes | production build | done in candidate |
| N2 | Privacy manifest = store answers | yes | production build (production values) | done |
| N3 | **Right-to-left capable** (Arabic interface, Paul 21 Dec) | yes: `supportsRtl` true + direction decided in JavaScript | — | done `d9d2de77` |
| N4 | **Phone languages readable on iOS** (to follow the phone's language) | yes: expo-localization | — | done `d9d2de77` |
| N5 | iOS permission texts in Arabic (camera, photos, location) | no: only English texts exist; an Arabic bundle localization also changes the direction logic on iPhone | **production build**, with Arabic texts Paul approves | open (H2) |
| N6 | Android 13+ per-app language in system settings | no (optional) | production build if wanted | not recommended: an in-app choice covers it |
| N7 | Push, staging | yes (unchanged from builds 4/5) | — | done |
| N8 | **Push, production** (G2) | — | production build: production bundle IDs with production FCM file and APNs key in EAS, production push secret and tables (J1) | open |
| N9 | **App-icon badges** (G3) | yes: the count = Bell + Messages; iOS asks with `allowBadge` | none beyond N8 | done in code; on Android, whether a number or a dot shows depends on the launcher: checked on the Galaxy A17 (device check) |
| N10 | Sign-in: Google and Apple returns | yes (D5 fix) | production: production redirect URLs and Apple revocation (A3) | done for staging |
| N11 | Fonts for Arabic text | system fallback on both platforms | none | no native need |

**Not native, so it can come by update after builds 6/7:** every Arabic string, mirrored icons (arrows, chevrons), right-to-left checks per screen, Arabic store-facing in-app texts, the language switch.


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
- **Arabic phone (new):** with the A17's system language set to Arabic, the app opens left to right in English (at most one extra restart at the first start), and never restarts in a loop. Arabic names still read right to left.
- **Badge:** the app icon shows the unread count (Bell + Messages) on both phones; it clears when read.
