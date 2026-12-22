# MatchSlot — store submission package (Google Play closed test, Apple TestFlight / App Store Connect)

Aux, 19 Dec. Everything here is prepared for Paul's review. **Nothing is uploaded, configured or submitted.**
STORE-091 (`docs/release/091/STORE-091.md`) stays the detailed source for checked claims, reviewer notes and tester
onboarding. `docs/m5/store-package.md` §2 has the 13 Apple privacy types. This file is the single checklist on top.

Legend: **READY** = final text or asset. **PAUL** = needs Paul's console access or decision. **COUNSEL** = legal approval.
**DEVICE** = needs a genuine device capture.

## 0. Refresh, 22 Dec (Aux): what changed and what can be done before the legal pages
**Operator (Paul, 22 Dec):** MatchSlot launches under Paul's own name, on his existing personal Play and Apple accounts. The store "developer"/"seller" shown is his name; no organization fields apply. The legal pages name him as operator (Main). Play's personal-account rule therefore applies: a closed test with at least 12 testers opted in for 14 days before production access (planned: 15 testers via 99tests).

**The closed-test build (c5) is unchanged:**
- English only;
- no push notifications;
- no player lesson requests (those come with the new line);
- the texts, permissions, declarations and reviewer notes below are the ones for c5.

The Home tile defect noted in §6a ("Coaches at the clubs…") is already fixed in the candidate line.

**For the later production listing (not for the closed test), the listing must change when these ship:**
- **Player lesson requests:** "request a lesson from a coach; the coach confirms; you pay the coach directly".
- **Notifications:** generic texts only; re-check the Data safety and App Privacy answers for the push token (device ID) before that listing.
- **Arabic:** once Paul approves it for production, add an Arabic store listing translation and mention "English and Arabic".

Until then, the claims check stays: no online payments, no subscriptions, no Arabic, no notifications, no user counts.

**Possible now, without the legal pages (Paul, in the consoles):**
- **Play:**
  - store listing texts (§2), icon and feature graphic (§7);
  - content rating questionnaire (§4);
  - target audience (18+), ads = none, app access / reviewer instructions (§8);
  - the Data safety form as a draft (§5b);
  - internal testing track set-up and testers list.
- **App Store Connect:**
  - app record, subtitle and promotional text (§2), age rating (§4);
  - export compliance (§1a, already in the build);
  - TestFlight Test Information and Beta App Review notes (§8);
  - App Privacy answers as a draft.

**Needs the legal pages published first:**
- the privacy policy URL on both stores;
- Play's account-deletion web address (§1);
- publishing any Play track;
- Apple external TestFlight review.

**Needs the builds:** screenshots (§6a, captured from the store-installed build with the demo reviewer account), then the uploads (§9a–§10).

## 1. Identity
| | Value | State |
|---|---|---|
| App name (30) | `MatchSlot: Book Courts & Play` (29) | READY |
| Package / bundle | `app.matchslot.mobile` (both) | READY |
| Category | Play: Sports · Apple: Sports (secondary: Lifestyle) | PAUL (confirm) |
| Contact e-mail | `matchslot.contact@gmail.com` (Paul 19 Dec, D6; also the app's Help and suspension texts and the legal pages; support@matchslot.app still forwards) | READY |
| Privacy policy | `https://matchslot.app/privacy` | COUNSEL (P5 wording) |
| Account deletion | in app (Profile → Delete my account) + `https://matchslot.app/delete-account` | READY |

## 1a. Encryption export compliance (Apple)
- **What the app uses:** HTTPS through the iOS networking stack (Supabase, the website API); hashing and random numbers
  through `expo-crypto`, which calls Apple's CommonCrypto; key storage through `expo-secure-store` (the iOS Keychain).
  No bundled cryptographic library (no OpenSSL, libsodium, NaCl, AES or JWT package; checked in `mobile/package.json`
  at 46a2fc58). No proprietary algorithm.
- **Classification:** encryption that is **used, but only as provided within the Apple operating system**. Apple says
  this use is exempt and needs **no documentation** in App Store Connect, and that the key is set to `NO` for
  "doesn't use encryption, **or only uses forms of encryption that are exempt**". So `NO` here means *exempt*, not *none*.
- **Build:** `ios.infoPlist.ITSAppUsesNonExemptEncryption: false` in `mobile/app.json` → App Store Connect asks no
  encryption questions at upload. **READY.**
- **If App Store Connect still asks** (it sometimes does): "Does your app use encryption?" → **Yes**; "Does it qualify
  for any of the exemptions…?" / "only encryption within the Apple operating system" → **Yes / that option**. No
  documents to upload. France: no declaration (only required for standard algorithms not provided by iOS).
- **Not decided here:** any US export-law obligations outside App Store Connect (for example a self-classification
  report) are a question for counsel, not for this checklist.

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
| Location | coarse only, when in use (fine and background blocked) | when in use, approximate by default | Optional (Near me); a town can be chosen instead. |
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

## 5a. Privacy cross-check: declarations ↔ closed-test functionality ↔ legal pages
**Declarations ↔ build (checked 19 Dec at 46a2fc58):**
- the Apple privacy manifest lists 13 data types, no tracking: Name, Email, Phone, Emails or Text Messages (game and
  lesson chat), Other User Content (notes, reports, coach applications), Photos or Videos (profile photo; camera only on
  Take a photo), Customer Support, User ID, Device ID (linked; Analytics), Purchase History (bookings and lesson payment
  records), Crash Data (not linked), Other Data Types (18+, sports and level, rules), Coarse Location (not linked; Sentry);
- these equal `docs/m5/store-package.md` §2 and Google Data safety §5.2;
- **one deliberate over-declaration:** Device ID "linked" comes from the push token. Push is **off** in the closed-test
  build (channel gate), so no token is collected there. Declaring it is allowed, and it stays correct when push is on.
- **Not collected:** precise location (Near me stays on the phone), contacts, browsing, health, financial/payment info,
  audio. Camera: only when the player taps Take a photo; nothing kept except the chosen photo.

**Declarations ↔ legal pages:** the draft privacy page (`next/093-legal-3` 95c82d69) covers every category above
(photos and automatic screening, camera, notifications, coaching data incl. clients without the app, chat, phone,
location, crash reports, map provider, Apple/Google sign-in, deletion). It still has **24 pending items**. **Final
confirmation is due when Main's final text exists** (S3), checked against this list before the store forms are filled.

## 5b. Final declarations for the CLOSED-TEST build, store by store (Aux 19 Dec, for Paul; supersedes §5/§5a where they differ)
**Rule applied:** "collect" = sent off the phone and kept longer than needed to answer the request (Apple; Google
likewise). Data handled only on the phone is not collected. Expo and Sentry act as **service providers** (Google: not
"sharing"; Apple: their SDK collection is still declared).

**Push data is NOT collected by this build.** On the `closedtest` channel `pushOn()` is false (`lib/push/switch.ts`).
No permission prompt, no `getExpoPushTokenAsync`, no device registration (`PushRoot.tsx`, `prompt.ts`). So **no push
token, no push installation ID**.

**Device ID: still collected, NOT linked.** Two device-level IDs leave the phone without any account data:
- the expo-updates client ID (random per installation, sent to Expo on update checks);
- Sentry's native installation ID (only with a crash report).

| Apple (App Store Connect → App Privacy) | Collected | Linked | Tracking | Purpose |
|---|---|---|---|---|
| Name, Email Address, Phone Number | Yes | Yes | No | App Functionality |
| Emails or Text Messages (game chat, lesson chat) | Yes | Yes | No | App Functionality |
| Photos or Videos (profile photo) | Yes | Yes | No | App Functionality |
| Other User Content (game notes, reports, coach applications, coaching notes) | Yes | Yes | No | App Functionality |
| Customer Support (in-app feedback) | Yes | Yes | No | App Functionality |
| User ID | Yes | Yes | No | App Functionality |
| **Device ID** | Yes | **No** | No | App Functionality, Analytics (as the build's manifest) |
| **Purchase History** | Yes | Yes | No | App Functionality |
| **Payment Info** (Financial Info) | **Yes** (Paul, 19 Dec) | Yes | No | App Functionality: the recorded form of payment (cash, transfer, other; desk method), no card or bank data |
| Crash Data | Yes | No | No | App Functionality |
| Other Data Types (18+ answer, sports and levels, rules acceptance) | Yes | Yes | No | App Functionality |
| Coarse Location (Sentry country/city on error reports) | Yes | No | No | App Functionality |
| Precise Location, Contacts, Health, Browsing, Search, Audio, Usage Data, Advertising Data | No | — | — | — |

| Google (Play Console → Data safety) | Collected | Shared | Optional | Purposes |
|---|---|---|---|---|
| Personal info: Name, Email address, Phone number | Yes | No | **Required** (email to sign in; name to book, join or chat; contact phone before the first court booking — `my-details.tsx`, `myProfile.checkDetails`). Verified 20 Dec; was "Phone optional" | App functionality, Account management |
| **Personal info: Other info** (18+ answer, sports and levels; Main WS-M10, 20 Dec) | Yes | No | Required (the 18+ answer: enforced by the database before any booking, game or lesson, `require_age_confirmed` 0080, 0159); sports and levels are optional | App functionality |
| Messages: Other in-app messages | Yes | No | Optional | App functionality |
| Photos and videos: Photos | Yes | No | Optional | App functionality |
| App activity: Other user-generated content | Yes | No | Optional | App functionality |
| **Financial info: Purchase history** | Yes | No | Required | App functionality |
| **Financial info: User payment info** | **No** | — | — | — |
| App info and performance: Crash logs, Diagnostics | Yes | No | Required | App functionality |
| **Device or other IDs** | Yes | No | Required | App functionality |
| Location: Approximate (Sentry country/city) | Yes | No | Required | App functionality |
Data is encrypted in transit: **Yes**. Users can request deletion: **Yes** (in the app and at `/delete-account`).
**Required vs optional (Google's definition, Play Console help "Provide information for Google Play's Data safety
section", checked 20 Dec):** a type is "optional" only if every user can choose whether it is collected; if the app's
primary functionality needs it, it is "required". Court booking is MatchSlot's primary function and needs a signed-in
account (email), a name and a contact phone (asked before the first booking) and the 18+ answer (enforced by the
database), so Name, Email, Phone and Other info are **required**; sports and levels inside Other info are optional but
do not change the type's answer. Photos, messages and other user content stay **optional** (nobody has to post them).

**Kept after deletion, without the name** (Main WS-M10; matches the deletion page on `prep/094-legal-web` 4a0198f5):
bookings and payment records, lessons and the lesson chat (shown as "Former member"; kept since 0160 — verified: `lesson_chat_messages` reads `coalesce(p.name, 'Former member')`), and reports.
State this in Play's data-deletion answers and keep it identical to the published deletion page.

**Payments: processing vs records.**
- **MatchSlot processes no payments.** No card, bank, wallet or account number is entered in or seen by the app; online
  payments are off in every build. So **Payment Info / User payment info = No**. Play "Financial features" = **none**.
- **MatchSlot stores payment *records* typed by staff and coaches:** booking prices, amounts recorded as paid at the
  desk, and lesson payments with a method label (cash, transfer, other) for payments made outside the app. These are
  transactions a user made, so **Purchase History = Yes** (Apple "purchases", Google "transactions a user has made").
- **Decided (Paul, 19 Dec):** Apple **Payment Info = Yes**, because MatchSlot records the payment method (Apple's example "form of payment") and the amounts. **Purchase History = Yes.** Google **Purchase history = Yes**, **User payment info = No**, because no financial account information is collected.

**Manifest correction (prepared, `aux/093-closedtest-privacy`; needs Main's review and Paul's GO to move `release/closedtest`):**
the build's own privacy manifest is made to equal these answers. Payment Info is added in `app.json` for every build.
The closed-test build declares Device ID **not linked** (`app.config.ts` `closedTestPrivacy`); push-on builds keep it
linked. The checks are updated with it: native check I1 prebuilds the closed-test configuration itself, and
`privacyManifest.test.ts` (14 types).

**MatchSlot does not associate the installation IDs with user accounts (checked in code at 46a2fc58).** This is a
statement about what MatchSlot does. It does not claim the IDs could never be linked to a person by anyone:
- **Sentry:** events are rebuilt from an allowlist (`lib/crash.ts`): never a user, email, name, IP, request body or
  extra; no `setUser` anywhere; `sendDefaultPii: false`; release-health sessions off. In a native crash `user.id` is the
  random **installation ID**, not an account (docs/m5/crash-privacy.md); no IP address is stored (Sentry derives country
  and city from the connection, declared as Coarse Location, not linked).
- **expo-updates client ID:** sent only to Expo's update server with update requests; never sent to MatchSlot; the app
  sends no account data to Expo. The app reads only the *update* ID (a tag for crash reports, shown in About).
- **Push installation ID:** the only device ID MatchSlot itself stores with an account (`push_devices.profile_id`).
  It is **not collected** in the closed-test build.
- **Residual, outside the app:** Expo and Sentry see the phone's network address while answering a request, as any
  server does. MatchSlot does not send them an account identifier and does not itself combine the IDs with accounts.

**Reconcile with the final privacy policy (S3):** every row above must be stated in Main's final text. Aux checks it
before Paul fills either form.

## 6. Screenshots
**Rules:**
- **Play phone:** 2–8, PNG/JPEG, sides 320–3840 px, at most 2.3:1. Raw 1080×2340 captures fit.
- **App Store:** an accepted iPhone size, no alpha (Apple, Screenshot specifications, checked 20 Dec): Dynamic Island medium 1206×2622 / 1179×2556, large 1320×2868 / 1290×2796 / 1260×2736, Face ID large 1284×2778 / 1242×2688. `compose_screenshots.py appstore` outputs **1206×2622**: an iPhone 11 capture (828×1792) is scaled 1.457× and centred on the brand green (≈6 px bands top and bottom); nothing is drawn on or cut from the app. TestFlight needs none.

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

## 6a. Capture plan and asset manifest (WP-A13, 20 Dec)
Captured by Paul on the **store-installed** build (Play internal testing on the A17; TestFlight internal on the iPhone 11),
signed in as the **demo reviewer account** on his own phone (demo club "Cedars Sports Club (demo)", fictional data).
Never a tester's account, never real people. No captions or overlays: Play shows raw captures; the App Store set is the
same captures centred on brand green by `compose_screenshots.py appstore` (1206×2622; nothing drawn on the app).

| # | Screen (path) | Shows | File name (Play / App Store) |
|---|---|---|---|
| 1 | Welcome: Profile → Sign in (signed out) | sign-in choices, brand | `play-01-welcome.png` / `ios-01-welcome.png` |
| 2 | Courts (list), then Map | clubs near a town, sports | `play-02-courts.png` / `ios-02-courts.png` |
| 3 | A club's day: free times and prices | court booking | `play-03-club-day.png` / `ios-03-club-day.png` |
| 4 | Games at your level | find players, join | `play-04-games.png` / `ios-04-games.png` |
| 5 | Home → Find a coach | coach discovery | `play-05-coaches.png` / `ios-05-coaches.png` |
| 6 | A coach profile | lessons, prices, hours | `play-06-coach.png` / `ios-06-coach.png` |
| 7 | Profile → Open Cedars Sports Club (demo) → calendar | club management | `play-07-club.png` / `ios-07-club.png` |
| 8 | Profile with photo | profile photo | `play-08-profile.png` / `ios-08-profile.png` |
Before upload: status bar clean (full battery, no notifications), no "(test)" or "Demo" text cropped misleadingly
(the demo club's name may show "(demo)"; that is accurate), nothing cut off. Play: 2–8 phone screenshots, 320–3840 px,
≤ 2.3:1. Stored in `docs/release/094/screenshots/` with this table.

**Store claims check (unchanged):** the listing never mentions online payments, player lesson booking, notifications,
an Arabic interface, or counts of clubs/users (STORE-091 §4).

**Defect noted (S4, not for c4):** Home's "Find a coach" tile has the screen-reader label "Coaches at the clubs, with
their prices" from before independent coaches. Next candidate.

## 7. Icons and promotional assets
| Asset | File | Check | State |
|---|---|---|---|
| Play icon 512×512, 32-bit PNG, ≤ 1 MB | `docs/release/090-expanded/play/MatchSlot_Play_Icon_512.png` | 512×512 RGBA, 363 KB | READY |
| Play feature graphic 1024×500, no alpha | `docs/release/090-expanded/play/MatchSlot_Play_Feature_1024x500.png` | 1024×500 RGB, 131 KB | READY |
| App Store icon 1024×1024, no alpha | `mobile/assets/icon.png` (in the build) | 1024×1024 RGB | READY |
| Android adaptive icon, splash | `mobile/assets/` (approved brand) | in the build | READY |
| `brand/exports/google-play-icon-512.png` | — | RGB (24-bit) | do **not** use for Play (needs 32-bit) |

## 8. Reviewer access (both stores; agreed with Main, demo-093)
**Account:** `matchslot.contact+demo-reviewer@gmail.com`, password = the staging-db secret `STAGING_REVIEWER_PASSWORD`.
It is created by Main's `demo_093_setup` (verify 14/14). It owns "Cedars Sports Club (demo)" and is an approved
independent coach. All data is fictional.

**Where to paste:**
- **Play:** App content → App access → "All or some functionality is restricted" → Add instructions. Username and password go in their own fields.
- **Apple:** TestFlight → Test Information → Beta App Review Information → Sign-in required ✔, the same username and password, and the notes below.

**Notes (paste as is):**
> MatchSlot books sports courts at clubs in Lebanon, finds players and coaches, and runs a club or a coaching
> business. This test version uses test data: no booking is real and the app takes no payments.
> Sign in: open the app → Sign in → **Sign in with a password** → the account above.
> - Book a court: Courts → Cedars Sports Club (demo) → a free time → Book. Your booking is under Bookings.
> - Games: Games → the padel game you joined → its chat.
> - Find a coach: Home → Find a coach.
> - Coaching: Profile → Coach workspace (Today, Calendar, Clients, Money). Lesson chat: open a lesson → Message.
> - Club management: Profile → Open Cedars Sports Club (demo) → courts, a walk-in booking, staff.
> - Profile photo: tap the photo on Profile → Add photo (choose, or take one) → crop → Use photo. Photos are screened automatically.
> - Safety: every message, player, game, coach and club can be reported; players can be blocked.
> - Account deletion: Profile → Account and privacy → Delete account. Please do not delete this account (the demo would
>   be lost); an account you create yourself can be deleted.
> Location is optional (Near me); a town can be chosen instead. The camera is used only on "Take a photo".

**The day before each submission:** Main runs `demo_093_refresh` (Paul approves), so the bookings and lessons are upcoming.

## 9. Shared requirements (owner → state)
| # | Requirement | Owner | Blocks |
|---|---|---|---|
| S1 | Signing credentials for `app.matchslot.mobile` (Android upload keystore; iOS App Store profile: Push + Sign in with Apple) | Paul | the builds — **DONE 19 Dec 11:16Z** (checks #39/#40: Android JKS default; iOS APP_STORE cert + profile to 2027-11-13) |
| S2 | Checks-only green on both platforms from `release/closedtest` | Aux | the build GO — **OPEN**: #39/#40 failed only at the legal-page gate (S3); re-run after S3 |
| S3 | **Privacy page live at `https://matchslot.app/privacy` with the closed-test wording** (camera only on Take a photo, notifications, automatic screening, coaching data). Main's `next/093-legal-3`, counsel's approval (P5), then a production website deploy. Both stores read that URL. | Main + Paul + counsel | Play Data safety / App access review; external TestFlight — **OPEN, the blocker**: matchslot.app has no DNS; production has no legal pages; text is draft. Main's 12:10Z plan (D1–D6, P1–P3, counsel, AUTH-PROD-LEGAL, Vercel domain + DNS + SITE_URL) |
| S4 | Demo club and reviewer account (`STAGING_REVIEWER_PASSWORD` secret, `demo_093_setup`) | Paul + Main | store review — **DONE 19 Dec** (#416 demo_093_setup success); refresh the day before each review |
| S5 | I1 Apple client IDs incl. `app.matchslot.mobile`; I3 `matchslot://auth-callback`; `APPLE_CLIENT_ID` both IDs + redeploy | Paul (Supabase, Vercel) with Main | Apple / Google sign-in in the closed-test app — **OPEN** (Paul with Main; needed for Apple/Google sign-in in the closed-test app, not for the build) |
| S6 | P1 photos in the closed test | Paul | **APPROVED (19 Dec)**; in the build (closedtest scope) |
| S7 | Play Console: developer account, app `app.matchslot.mobile`, Play App Signing | Paul | Android upload — **CONFIRMED by Paul 19 Dec** |
| S8 | App Store Connect: app record "MatchSlot: Book Courts & Play", bundle `app.matchslot.mobile`, SKU `matchslot` | Paul | iOS upload — **CONFIRMED by Paul 19 Dec** |

## 9a. Closed-test build and upload sequence (each step waits for the one before)
> **Superseded 20 Dec** for the commit, stage and order: candidate `614a0665`, stage 0162, sequence READINESS-094 §12;
> Play Console items: PLAY-CONSOLE-094. The steps below are kept for history.

| # | Step | Who | Proof / expected |
|---|---|---|---|
| 1 | Final legal text; AUTH-PROD-LEGAL; `matchslot.app` domain, DNS and `SITE_URL` (S3) | Paul, Main, counsel | Main posts "legal pages ready" with the gate's own output: 3 × `ready` |
| 2 | Checks-only android + ios from `release/closedtest` **46a2fc58, unchanged** | Aux dispatches; Paul approves `eas` ×2 | every EAS-build-job step green, the build itself skipped |
| 3 | **Build GO** from Paul | Paul | — |
| 4 | **Fresh stage_attest** (Staging database, action stage_attest), run **after** #416 and any later staging-db run, never earlier | Main dispatches; Paul approves `staging-db` | `staging=0161 … applied_sha256=fe0a372e…`; no staging-db run after it |
| 5 | Real builds android + ios (`checks_only` off) from `release/closedtest` | Aux dispatches; Paul approves `eas` ×2 | the database stage PROVEN; 10–25 min each; two build pages on expo.dev |
| 6 | Aux verifies each build: commit 46a2fc58, profile closedtest, channel closedtest, version 0.9.0 and its build number | Aux | posted on #517 |
| 7 | Uploads, §10: Android `.aab` → Play closed testing; iOS build → EAS Submit (Windows) → TestFlight | Paul | the build visible in each console |
| 8 | Store forms: privacy URL `https://matchslot.app/privacy`, deletion URL `/delete-account`, §8 reviewer notes; `demo_093_refresh` the day before review | Paul, Main | — |
| 9 | Internal TestFlight testers (no review), then external + Play review submission | Paul | — |

**If step 4 is more than 24 h before step 5**, run it again. A real build refuses a database proof older than 24 h.

## 10. Upload instructions (after the builds; Paul)
**Android → Play closed testing**
1. expo.dev → courtbook → Builds → the closedtest Android build → **Download** (`.aab`).
2. Play Console → MatchSlot → Test and release → Testing → **Closed testing** → Create track (or the existing one) → **Create new release**.
3. First upload only: accept **Play App Signing** (Google keeps the signing key; the EAS key is the upload key).
4. Upload the `.aab`. Release name `CLOSED TEST staging - do not promote`. Release notes: §2.
5. Testers: the tester Google Group (or emails) → copy the **opt-in link**.
6. Complete the dashboard items: App content (§3–§5, §8), store listing (§2, §6, §7). Then **Send for review**.
7. Never promote this release to production; the production build is a separate one on the live database.

**iOS → TestFlight with EAS Submit (Windows; no Mac or Transporter needed)**
EAS Submit runs on Windows and uploads to App Store Connect. The build lands in **TestFlight**, not App Review. Interactive
mode needs no change to `eas.json`.
1. PowerShell, in the checkout used for the credentials (still at `46a2fc58`):
   `cd $HOME\CourtBook-iOS-signing\mobile` then `$env:EAS_BUILD_PROFILE="closedtest"`.
2. `npx eas-cli@latest whoami` → `paulsaad` (or `npx eas-cli@latest login --browser`).
3. `npx eas-cli@latest submit --platform ios`
4. **"Select a build"** → **Select a build from EAS** → the iOS build whose ID Aux posts on #517 (profile **closedtest**,
   version 0.9.0, commit 46a2fc58). Any other build: Ctrl+C.
5. Apple ID, password and 2FA, in the terminal only. **App Store Connect API key: reuse before creating.**
   - **First, before submitting (read only):** App Store Connect → **Users and Access → Integrations → App Store Connect
     API → Team Keys**. Note any active key and its name. Then expo.dev → courtbook → Credentials → iOS →
     `app.matchslot.mobile` → "App Store Connect API Key": is one assigned?
   - During `submit`: if EAS offers **"Use an existing App Store Connect API Key"** (or lists one) → choose it. Choose
     **"Generate a new App Store Connect API Key"** only if none exists or EAS can't use the existing one (EAS needs
     the private key, which Apple lets you download only once at creation).
   - Never revoke a key in App Store Connect from this flow.
   - If asked which app → **MatchSlot: Book Courts & Play** (`app.matchslot.mobile`).
6. Expected: **"Submitted your app to Apple App Store Connect!"**. App Store Connect → MatchSlot → TestFlight shows the
   build after processing (usually 10–15 min). Export compliance is answered by the build (§1a: exempt encryption).
7. **Internal testing:** add yourself and team members, then install from the TestFlight app. No review.
8. **External testing:** Test Information (§2 What to Test, feedback e-mail, privacy URL, §8 sign-in) → add the build to
   an external group → Submit for **Beta App Review**.
9. **Never "Submit for Review"** on the App Store tab with this build (staging database).
10. `npx eas-cli@latest logout` when done.

## 11. Closed testing and TestFlight
Build steps: `CLOSEDTEST-093.md` §4. Testers: STORE-091 §8. Reviewer: STORE-091 §2.3; Main prepares the staging
account roles and demo data after both updates are published.
- **Play:** closed track. At least 12 testers opted in for 14 consecutive days, then apply for production access. Release name `CLOSED TEST staging - do not promote`.
- **TestFlight:** internal testers need no review. External testers need Beta App Review of the first build. **Never "Submit for review"** with this build (staging database).

## 12. Remaining account-specific actions (Paul, unless marked)
1. ~~Build path decision~~ **APPROVED (19 Dec):** option A. `release/closedtest` exists (Main), allowed on the `eas` environment (Paul), and the closed-test app builds only from it (ce43433b). Live and pilot stay main-only.
2. ~~P1 photos in the closed test~~ **APPROVED (19 Dec)**; P5 privacy page wording (COUNSEL); legal items in Main's report §7.
3. Main: I1 (Apple client IDs incl. `app.matchslot.mobile`), I3 (`matchslot://auth-callback`), I2 known gap or the APPLE_CLIENT_ID switch.
4. Play Console: create the app (if not done); App content answers (§4, §5, STORE-091 §2.2); closed track; tester Google Group; listing texts (§2); icon and feature graphic (§7); screenshots (§6).
5. Apple: App ID with Sign in with Apple + Push; app record (name reserves it); TestFlight Test Information (§2); App Privacy (§5); age rating (§4).
6. Staging reviewer account (Supabase Auth, 24+ character password, only in the store forms), then Main's roles and demo data.
7. Device captures for §6 after the follow-up update.

## 13. Listing for the builds 6/7 line → public release (Aux, 22 Dec; drafts, not entered anywhere)

The closed test (c5) keeps §2 unchanged: English only, no lesson requests, no Arabic. Everything below is for the
listing that goes with the 6/7 line, the shared candidate `17491309`, when it is promoted. Paul enters it in the consoles
at that time. Each new claim is mapped to the screen and the test that prove it.

### 13.1 Changes to the full description (English; added text in bold)
- FOR PLAYERS, after "Find a coach…": **"• Ask a coach for a lesson at a time that suits you; the coach accepts or
  declines, and the lesson appears under My lessons."**
- FOR PLAYERS, after "See the lessons your coach adds…": **"• Leave a group lesson you can no longer attend; your court
  booking and the other players stay as they are."**
- FOR CLUBS, after "Run the club from your phone…": **"• Approve the coaches who teach at your club, and handle a
  walk-in customer's request to remove their details."**
- New closing line before FREE: **"IN ARABIC AND ENGLISH: choose the app's language under Profile → Language."**
- Not claimed, and kept out until approved and live: notifications, payments in the app, self-service ownership transfer.

| Claim | Where in the app | Proven by |
|---|---|---|
| ask a coach for a lesson; accept or decline | coach profile → Request a lesson; coach Today → requests | `coachRequestScreens`, `localdbCr3` (CR-3, real database) |
| leave a group lesson; booking and others unaffected | My lessons → Leave this lesson | `leaveLesson`, `localdbCr3` (booking row byte-identical) |
| approve coaches at the club | Settings → Manage the club → Coaches | `localdbCr3` (approve, decline, remove; outsiders refused) |
| walk-in removal request | Customers → a walk-in → Remove this customer's details | `removeGuest`, `localdbCr3` |
| Arabic and English | Profile → Language | `i18n`, `i18nRender`, `i18nCatalogue` (3,170+ entries, coverage gate) |

### 13.2 Arabic listing (Play: add translation "ar"; Apple: add localization "Arabic")
Character counts are measured. Names of clubs and towns stay as they are written.

- **App name (30):** `MatchSlot: احجز والعب` (21). Alternatively keep the English name in both, which is common and also allowed.
- **Play short description (80):** `احجز الملاعب، وجد لاعبين ومدرّبين في لبنان، وأدِر ناديك أو دروسك.` (65)
- **Apple subtitle (30):** `ملاعب ولاعبون ومدرّبون` (22)
- **Apple promotional text (170):** `احجز ملعباً، أو انضمّ إلى مباراة على مستواك، أو جد مدرّباً في لبنان. مجاني للاعبين والمدرّبين والأندية.` (103)
- **Apple keywords (100):** `بادل,تنس,حجز ملاعب,نادي رياضي,مدرب,دروس,لاعبين,لبنان,طرابلس` (59)
- **Full description (Arabic):**

> يجمع MatchSlot اللاعبين والمدرّبين والأندية الرياضية في لبنان.
>
> للاعبين
> • جد الأندية القريبة منك، في قائمة أو على الخريطة، واعرف الملاعب المتاحة اليوم.
> • اطّلع على السعر قبل الحجز. تدفع للنادي مباشرة، في النادي، كالمعتاد.
> • احتفظ بحجوزاتك في مكان واحد، وألغِ ضمن مهلة النادي عندما تتغيّر خططك.
> • جد لاعبين على مستواك: انضمّ إلى مباريات مفتوحة أو ابدأ مباراتك، وتحدّث مع لاعبي مباراتك.
> • جد مدرّباً: ابحث حسب الرياضة والمستوى والبلدة والسعر، واطّلع على دروس كل مدرّب وأسعاره ومؤهلاته وساعاته المعتادة.
> • اطلب درساً من مدرّب في الوقت الذي يناسبك؛ يقبل المدرّب أو يرفض، ويظهر الدرس في دروسي.
> • اطّلع على الدروس التي يضيفها مدرّبك لك، وراسل مدرّبك ومجموعتك في دردشة الدرس.
> • انسحب من درس جماعي لم تعد تستطيع حضوره؛ يبقى حجز الملعب وباقي اللاعبين كما هم.
> • أضف صورة لملفك الشخصي ليتعرّف عليك اللاعبون والمدرّبون الذين تلعب معهم.
>
> للمدرّبين
> • قدّم طلبك كمدرّب من التطبيق. يتحقق MatchSlot من كل مدرّب قبل إدراجه.
> • أدِر تدريبك من هاتفك: الدروس (فردية أو جماعية)، والتقويم، والعملاء، والمبالغ التي تتلقاها.
> • ادعُ عملاءك برمز، وتحدّث معهم في دردشة كل درس.
>
> للأندية
> • سجّل ناديك من التطبيق. يتحقق MatchSlot من كل نادٍ قبل نشره.
> • أدِر النادي من هاتفك: الملاعب، والأسعار، وساعات العمل، والإغلاقات، والموظفون، والحجوزات، والزبائن المباشرون.
> • وافق على المدرّبين الذين يدرّسون في ناديك، وتعامل مع طلب زبون مباشر بإزالة تفاصيله.
> • حدّد قواعد الحجز ومهلة الإلغاء الخاصة بك.
> • انشر ناديك عندما يكون جاهزاً، وأخفِه متى احتجت.
>
> بالعربية والإنكليزية
> اختر لغة التطبيق من الملف الشخصي ← اللغة.
>
> مجاني
> MatchSlot مجاني للاعبين والمدرّبين والأندية: لا رسوم لـ MatchSlot ولا اشتراكات. أسعار الملاعب والدروس هي أسعار النادي أو المدرّب، وتُدفع لهم مباشرة.
>
> آمن
> أبلغ عن نادٍ أو مدرّب أو لاعب أو مباراة أو رسالة من التطبيق؛ يراجع MatchSlot كل بلاغ. يمكنك حظر لاعب، وطلب حذف حسابك مباشرة من التطبيق.

The Arabic store texts use the same words as the app's catalogue: مدرّب, ملعب, حجز, دروسي, دردشة الدرس, الملف الشخصي,
اللغة. Paul should read them on the phone together with the in-app journeys (PREP-098 §5).

### 13.3 Screenshots for the 6/7 line
- The §6a capture plan is unchanged. Capture is from builds 6/7 only, never from c5.
- Add one Arabic set per store, using the same six screens with the language set to العربية: Courts, a club with free
  times, Book, Games, Find a coach, Club workspace.
- Fictional data only (demo-093). No real person's name or phone number is shown.

### 13.4 Reviewer notes for the 6/7 line (replace §8's notes at that submission)
Same account and paste places as §8. Add these lines after "Coaching":
> - Ask for a lesson: Home → Find a coach → a coach → Request a lesson → a day and time → Send. The coach account
>   sees it under Coach workspace → Today.
> - Club coaches: Profile → Open Cedars Sports Club (demo) → Settings → Manage the club → Coaches.
> - Arabic: Profile → Language → العربية (the app restarts once). Profile → Language → English switches back.

Remove the closed-test sentence "This test version uses test data" only when the listing is production. The demo club
stays fictional.
