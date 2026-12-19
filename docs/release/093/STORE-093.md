# MatchSlot — store submission package (Google Play closed test, Apple TestFlight / App Store Connect)

Aux, 19 Dec. Everything here is prepared for Paul's review. **Nothing is uploaded, configured or submitted.**
STORE-091 (`docs/release/091/STORE-091.md`) stays the detailed source for checked claims, reviewer notes and tester
onboarding. `docs/m5/store-package.md` §2 has the 13 Apple privacy types. This file is the single checklist on top.

Legend: **READY** = final text or asset. **PAUL** = needs Paul's console access or decision. **COUNSEL** = legal approval.
**DEVICE** = needs a genuine device capture.

## 1. Identity
| | Value | State |
|---|---|---|
| App name (30) | `MatchSlot: Book Courts & Play` (29) | READY |
| Package / bundle | `app.matchslot.mobile` (both) | READY |
| Category | Play: Sports · Apple: Sports (secondary: Lifestyle) | PAUL (confirm) |
| Contact e-mail | matchslot.contact (the address in use since 17 Dec) | PAUL (confirm) |
| Privacy policy | `https://matchslot.app/privacy` | COUNSEL (P5 wording) |
| Account deletion | in app (Profile → Delete my account) + `https://matchslot.app/delete-account` | READY |

## 2. Texts
**Short description (Play, 80):** `Book courts, find players and coaches in Lebanon, and run your club or lessons.` (79) — READY

**Apple subtitle (30):** `Courts, players and coaches` (27) — READY

**Apple promotional text (170):** `Book a court, join a game at your level or find a coach in Lebanon. Free for players, coaches and clubs.` (104) — READY

**Full description:** STORE-091 §4, as checked claim by claim against the app — READY. One adjustment for the follow-up:
the profile-photo line stays as written ("Add a profile photo so the players and coaches you play with recognise you.").
Notifications are not mentioned: they are off in the closed-test build (P2).

**Feature list (Apple keywords, 100):** `padel,tennis,court booking,sports club,coach,lessons,players,Lebanon,Tripoli,matchmaking` (95) — READY

**Release notes / What's new (closed test 0.9.0):**
> First test version of MatchSlot. Book courts at clubs, find players and games at your level, find a coach and follow
> your lessons, add a profile photo, and run your club or coaching from your phone. This version uses test data: no
> booking is real and nobody pays.

**TestFlight "What to Test":** `Test version on test data; do not submit for review. Try: booking a court, joining a game, Find a coach, My lessons and the lesson chat, adding a profile photo (choose or take, crop, save).` — READY

## 3. Permissions (what the build asks, and why)
Proven by `check-native-config.sh` in CI on the closed-test branch.

| Permission | Android | iOS | Shown to the user |
|---|---|---|---|
| Camera | `CAMERA` | `NSCameraUsageDescription` | "MatchSlot uses the camera only when you choose to take your profile photo." Asked only on **Take a photo**. |
| Photos | none (system photo picker) | none (PHPicker) | No prompt; the player picks one photo. |
| Location | coarse/fine, when in use | when in use | Optional (Near me); a town can be chosen instead. |
| Notifications | `POST_NOTIFICATIONS` | push entitlement | Off in the closed test (channel gate). Asked only when push is on. |
| Microphone, contacts, media read, background location | blocked | absent | — |

Play "Photo and video permissions" declaration: **not applicable** (no READ_MEDIA_*). READY.

## 4. Content rating (for Paul to enter; answers proposed)
**Google IARC questionnaire:**
- Category: Social / communication with user interaction.
- Violence, sexuality, language, drugs, gambling: **No** (no such content created by MatchSlot).
- Users interact or exchange content: **Yes** (game chat, lesson chat, profile photos).
- Users can share their location with other users: **No** (only a town or club appears).
- Digital purchases: **No**.
- Moderation: report on every message, player, game, coach and club; block; automatic photo screening.

**Apple age rating:** all content descriptors **None**. User-generated content: Yes (with report and block).
Unrestricted web access: No. Gambling, contests: No. Apple computes the rating from these answers (its tiers changed in
2025; read the result in App Store Connect). MatchSlot's own policy is 18+ (Paul's decision): in-app age confirmation,
plus the "18 and over" target audience on Play; choose the 18+ override on Apple if the form offers it. PAUL.

## 5. Privacy declarations (for Paul and counsel)
- **Apple App Privacy:** `docs/m5/store-package.md` §2, the 13 types, including **Photos or Videos** (linked, App Functionality) and Device ID linked (push). No tracking. PAUL.
- **Google Data safety:** STORE-091 §5.2, with Photos (optional, App functionality, not shared) and in-app messages including the lesson chat. Data encrypted in transit; deletion on request (in app and on the website). PAUL.
- **Website privacy page:** Main's text (camera only on Take a photo, notifications, automatic screening, coaching data). COUNSEL (P5).

## 6. Screenshots
**Rules:**
- **Play phone:** 2–8, PNG/JPEG, sides 320–3840 px, at most 2.3:1. Raw 1080×2340 captures fit.
- **App Store:** 6.9″ 1320×2868 or 6.7″ 1290×2796, no alpha. TestFlight needs none. `compose_screenshots.py appstore` frames raw iPhone captures without drawing on the app.

**Final set (genuine captures, after the follow-up update, with demo accounts and consented or illustrated photos):** DEVICE

| # | Screen | Preview (layout agreed, NOT FOR UPLOAD) |
|---|---|---|
| 1 | Courts: list or map | — capture |
| 2 | Club day with free times and prices | — capture |
| 3 | Games at your level | — capture |
| 4 | Find a coach | `091/store/previews/*/PREVIEW-01-coaches.png` |
| 5 | Coach profile | `PREVIEW-02-coach-profile.png` |
| 6 | My lessons / lesson chat | `PREVIEW-03`, `PREVIEW-04` |
| 7 | Coach workspace: Today or Money | `PREVIEW-05`, `PREVIEW-06` |
| 8 | Profile with photo | `PREVIEW-07` **shows the photo screen BEFORE Paul's approved simplification: recapture after the follow-up** |

**Before upload:** no real person's data, no STAGING mark (closed-test build has none), no status-bar clutter, nothing cut off.

## 7. Icons and promotional assets
| Asset | File | Check | State |
|---|---|---|---|
| Play icon 512×512, 32-bit PNG, ≤ 1 MB | `docs/release/090-expanded/play/MatchSlot_Play_Icon_512.png` | 512×512 RGBA, 363 KB | READY |
| Play feature graphic 1024×500, no alpha | `docs/release/090-expanded/play/MatchSlot_Play_Feature_1024x500.png` | 1024×500 RGB, 131 KB | READY |
| App Store icon 1024×1024, no alpha | `mobile/assets/icon.png` (in the build) | 1024×1024 RGB | READY |
| Android adaptive icon, splash | `mobile/assets/` (approved brand) | in the build | READY |
| `brand/exports/google-play-icon-512.png` | — | RGB (24-bit) | do **not** use for Play (needs 32-bit) |

## 8. Closed testing and TestFlight
Build steps: `CLOSEDTEST-093.md` §4. Testers: STORE-091 §8. Reviewer: STORE-091 §2.3; Main prepares the staging
account roles and demo data after both updates are published.
- **Play:** closed track. At least 12 testers opted in for 14 consecutive days, then apply for production access. Release name `CLOSED TEST staging - do not promote`.
- **TestFlight:** internal testers need no review. External testers need Beta App Review of the first build. **Never "Submit for review"** with this build (staging database).

## 9. Remaining account-specific actions (Paul, unless marked)
1. **Build path decision** (blocks every closed-test build, even checks-only): allow `release/closedtest` (proposal ce43433b), or merge the candidate into `main`.
2. P1 photos in the closed test; P5 privacy page wording (COUNSEL); legal items in Main's report §7.
3. Main: I1 (Apple client IDs incl. `app.matchslot.mobile`), I3 (`matchslot://auth-callback`), I2 known gap or the APPLE_CLIENT_ID switch.
4. Play Console: create the app (if not done); App content answers (§4, §5, STORE-091 §2.2); closed track; tester Google Group; listing texts (§2); icon and feature graphic (§7); screenshots (§6).
5. Apple: App ID with Sign in with Apple + Push; app record (name reserves it); TestFlight Test Information (§2); App Privacy (§5); age rating (§4).
6. Staging reviewer account (Supabase Auth, 24+ character password, only in the store forms), then Main's roles and demo data.
7. Device captures for §6 after the follow-up update.
