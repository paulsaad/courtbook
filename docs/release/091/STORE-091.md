# MatchSlot 0.9.1 — store-release readiness (closed test, TestFlight, listing, privacy, screenshots)

Prepared by Aux, 18 Dec, on `aux/091-closedtest` (the next native build). **Nothing has been built, uploaded, submitted or
configured.** Texts need Paul's approval. Builds on `090-final/store/STORE-LISTING-090.md`,
`090-final/CLOSED-TEST-CAMPAIGN-090.md` and `docs/m5/store-package.md`, which stay valid except where this document says so.

## 0. Decisions for Paul (each blocks the closed-test build)

| # | Decision | Why it blocks | Recommendation |
|---|---|---|---|
| P1 | **Photos in the closed test.** Approve profile photos for the closed-test build (`approvedFeatureApps.photos = ["staging", "closedtest"]`, prepared on this branch). | The camera permission exists for "Take a photo". Without photos the closed-test build asks for nothing it uses, and the photo button is absent. | Approve. `closedtest` reaches that profile only, never pilot, production or preview (tests). |
| P2 | **Push in the closed test: off** (Paul, 18 Dec). | — | **Done in code (8165ac92):** `pushOn()` is false on the `closedtest` channel, which is fixed in the binary at build time. The closed-test profile also carries no push configuration. |
| P3 | **Environment isolation without an Expo upgrade** (Paul, 18 Dec). EAS environment variables **win over** `eas.json` during a build, and `eas update` **ignores** `eas.json`, so `eas.json` cannot isolate the closed test. | Solved, no plan change needed. | **Done (8165ac92):** the closed test keeps sharing `development`. Its bundle may carry the staging push switch, and the app ignores it on the `closedtest` channel. The build and update guards accept that switch for the closed test **only while the gate line exists** in `lib/push/switch.ts` (static check, with tests that refuse without it). Photos reach the closed test by its own approval (`"closedtest"`). Payments stay forbidden. Nothing else in the shared environment changes behaviour: database and Sentry are staging's by design. |
| P4 | **TestFlight** (Paul, 18 Dec: prepare it). | — | **Path prepared (06422438):** `closedtest` builds iOS too (live bundle `app.matchslot.mobile`, staging database, channel `closedtest`). The workflow prints "TestFlight only, never submit for App Store review". The credential check needs valid App Store credentials, as for pilot (56/0). Remaining before a build: §3 checks I1–I3. |
| P5 | **Privacy-page wording** (§5): camera, coaching data and photo visibility. Main's text, legal review. | The page must match the build before it is uploaded (Play and Apple both read it). | Approve Main's revision when it comes. |

## 1. What the closed-test build contains (branch `aux/091-closedtest`)

- The integrated OTA candidate (coaching, profile photos, push code) merged in. The candidate is unchanged by this work.
- **Camera:** expo-image-picker `cameraPermission` = "MatchSlot uses the camera only when you choose to take your profile photo."; Android `CAMERA` no longer blocked. Photo library, microphone and media-read permissions stay off (native check P1).
- **Build guard:** `04756c24` (WS2, 17 Dec: approved features reach only the apps named, inside the build) was missing from this branch. Without it, `feature-scope --build` refuses the build at its first check. It is now included, plus the `closedtest` scope (P1).
- **Privacy declarations:** Photos or Videos back in the Apple manifest (linked, App Functionality) and in the store answers. Camera rows updated (§5).
- **Not built.** Fingerprints change (config and app.json), as expected for a native build.

## 2. Google Play closed testing

### 2.1 Requirements (unchanged since 090-final, still true)
- At least **12 testers opted in for 14 consecutive days**, on a **closed** track, for package `app.matchslot.mobile`. Target 15–20.
- The closed track's first release goes through Google's review (allow several days).
- Campaign, tester messages, 14-day plan and feedback form: `090-final/CLOSED-TEST-CAMPAIGN-090.md`. **Add to its plan:**
  - days 3–4: add a profile photo (choose, crop, save), then replace and remove it;
  - days 5–7: a coach tester applies, is approved, adds a client and a lesson; the client links with the coach's code and opens the lesson chat;
  - days 8–10: find a coach (search, filters), open their profile, message them on WhatsApp if they show it.
- 2–3 tester coaches are needed besides the club testers.

### 2.2 Play Console → App content (each answer for Paul to enter)

| Item | Answer for 0.9.1 closed test | Changed since 0.9.0 |
|---|---|---|
| Privacy policy | `https://matchslot.app/privacy` (must show the revision of §5) | **yes: wording** |
| App access | "All or some functionality is restricted": reviewer instructions, §2.3 | **yes: coach role** |
| Ads | No ads | no |
| Content rating (IARC) | Users interact (chat, lesson chat); user-generated content (photos, messages) with report and block; no location sharing between users; no purchases | **photos added** |
| Target audience | 18+ only (Paul's decision) | no |
| Data safety | §5.2 | **yes: Photos** |
| Photo and video permissions | Not applicable: READ_MEDIA_IMAGES/VIDEO are blocked; the system photo picker needs no permission | **new item checked** |
| Financial features | None (no payments in the app) | no |
| Health, news, government | No | no |
| Account deletion | In the app (Profile → Delete my account) and `https://matchslot.app/delete-account` | no |

### 2.3 Reviewer access (Play "App access" and Apple "Sign-In Information")

**How it works:** the app has a plainly labelled **"Sign in with a password"** link on the sign-in screen (E7, `docs/m5/reviewer-access.md`). Ordinary accounts sign in with an email code, Google or Apple, which a reviewer cannot receive.

**The closed-test build talks to the STAGING database.** The reviewer account must therefore exist on **staging**, not live (the live reviewer account of `reviewer-access.md` stays for the production submission).

**Main prepares on staging (#509 demo data), Paul creates the password:**
1. Supabase (staging) → Authentication → Add user → an address Paul controls (for example `review@matchslot.app`) and a random 24+ character password from Paul's password manager. **Never** in chat, the repository or an issue.
2. The account, prepared in the app: name "App Review", 18+ confirmed, community rules accepted, a sport and level, a profile photo (an illustration, not a person).
3. Roles, so nothing is hidden from review (Apple 2.1, Google "App access"):
   - **owner of a demo club** (unpublished test club with courts, prices and hours), so the club workspace is reachable;
   - **an approved coach** (listed, with two lesson types, a qualification, usual hours), with one client and a lesson today;
   - **a client of another demo coach**, linked, with an upcoming group lesson and an open lesson chat.
4. After each review: change the password and update both store forms.

**Instructions text (paste into Play "App access" → Add instructions; Apple → App Review Information → Notes):**

> MatchSlot is a free app for booking sports courts at clubs in Lebanon, finding players and coaches, and running a club or a coaching business. This test version uses test data: no booking is real and nobody pays anything. The app has no payments.
>
> Sign in: on the first screen tap "Sign in", then "Sign in with a password", and enter the account below. Players normally sign in with an emailed code, Google or Apple; the password sign-in exists for reviewers.
> Username: [in the form's credential fields]  Password: [in the form's credential fields]
>
> What to look at:
> 1. Courts: clubs in a list and on a map. Tap a club, choose a free time and book (the booking is a test).
> 2. Games: open games; open one and use its chat.
> 3. Coaches (Home → Find a coach): search and filter coaches, open a coach's profile (lesson types, prices, hours).
> 4. Profile → My lessons: a group lesson; "Message the coach" opens the lesson chat.
> 5. Profile → Coach workspace: today's lessons, calendar, clients and money records (the app records payments made outside it; it takes none).
> 6. Profile → Club workspace: the demo club's calendar, courts, prices and team.
> 7. Profile photo: tap the photo on Profile to change it (choose from photos or take one; crop; save). New photos are screened automatically.
> 8. Safety: every message, player, game, coach and club can be reported; players can be blocked. Profile → Delete my account deletes the account.
>
> Location is optional (Near me); a town can be chosen instead. The camera is used only when you choose "Take a photo".

## 3. iOS TestFlight readiness

**Path (06422438):** the `closedtest` profile now builds iOS as well. It is the same identity, database and channel as Android: the live bundle `app.matchslot.mobile` on the **staging** database, channel `closedtest`. The app connects to staging only (`lib/variant.ts`). Push is off by the channel gate. Signing uses the live bundle's **App Store** credentials, which the credential check verifies as for pilot. The build is for **TestFlight only**: never submitted for App Store review. The App Store release is a separate production-profile build on the live database.

**Checks before the first iOS closed-test build (Main reads, Paul confirms; nothing is changed by Aux):**
- **I1 Sign in with Apple on staging:** staging Supabase → Authentication → Providers → Apple → **Client IDs** must list the **live** bundle ID `app.matchslot.mobile` besides the staging one. Supabase accepts any listed ID as the token audience for native sign-in; the order matters only for web sign-in, where the Services ID must come first. Otherwise Apple sign-in fails in the TestFlight app.
- **I2 Apple account deletion (token revocation) on staging:** the revocation uses the bundle ID as client. Staging's configuration is for `app.matchslot.mobile.staging`, so a closed-test Apple account may not revoke correctly. Either configure staging for both bundle IDs, or note it as a known gap of the test (deletion still works; only Apple's link is not revoked).
- **I3 Google sign-in:** `matchslot://auth-callback` allowed on staging auth. This is the same item as for Android (#510 item 1).

**Ready already (checked on this branch):**

| Apple requirement | State |
|---|---|
| Bundle ID `app.matchslot.mobile`, Sign in with Apple | in `app.json` (`usesAppleSignIn`) |
| Export compliance | `ITSAppUsesNonExemptEncryption = false` (no question at each upload) |
| Privacy manifest | 13 collected types incl. Photos or Videos (this branch), 4 required-reason APIs, no tracking (`privacyManifest.test.ts`) |
| Camera usage string | present (this branch); no photo-library, contacts or microphone string |
| Sign in with Apple when Google sign-in is offered (4.8) | yes |
| Account deletion in the app (5.1.1(v)) | yes |
| UGC: report, block, moderation (1.2) | yes (messages, players, games, coaches, clubs; photo moderation) |
| Reviewer account and notes | §2.3 (same account; staging) |
| Push entitlement | `expo-notifications` adds `aps-environment`; the App ID needs the Push capability even with push off at run time (the credential check compares the profile with the app's required entitlements) |

**Paul, in App Store Connect / Apple Developer (each a GO):**
1. Register the App ID `app.matchslot.mobile` (Sign in with Apple, Push Notifications), unless it exists.
2. Create the app record (name "MatchSlot: Book Courts & Play", primary language English, SKU `matchslot`). This reserves the name.
3. TestFlight → Test Information: beta description (§4 short text), feedback e-mail, privacy policy URL, the reviewer account and notes (§2.3).
4. **Internal testers** (up to 100 people on Paul's App Store Connect team) need no review. **External testers** (up to 10,000, by e-mail or public link) need Beta App Review for the first build of each version.
5. App Privacy answers in App Store Connect: `docs/m5/store-package.md` §2 (13 types). These are needed for the App Store page, and are good to have before TestFlight.

## 4. Listing texts, checked against 0.9.1

**App name (30):** `MatchSlot: Book Courts & Play` (29), unchanged.

**Short description (Google, 80):**
`Book courts, find players and coaches in Lebanon, and run your club or lessons.` (79)

**Full description (proposed; changes from 0.9.0 in bold):**

> MatchSlot brings players, coaches and sports clubs together in Lebanon.
>
> FOR PLAYERS
> • Find clubs near you, in a list or on the map, and see which courts are free today.
> • See the price before you book. You pay the club directly, at the club, as usual.
> • Keep your bookings in one place, and cancel within the club's notice when plans change.
> • Find players at your level: join open games or start your own, and chat with the players in your game.
> • **Find a coach: search by sport, level, town and price, and see each coach's lessons, prices, qualifications and usual hours.**
> • **See the lessons your coach adds for you, and message your coach and group in the lesson chat.**
> • **Add a profile photo so the players and coaches you play with recognise you.**
>
> **FOR COACHES**
> • **Apply as a coach from the app. MatchSlot checks every coach before they are listed.**
> • **Run your coaching from your phone: lessons (private or group), calendar, clients and the payments you receive.**
> • **Invite your clients with a code, and talk to them in each lesson's chat.**
>
> FOR CLUBS
> • Register your club from the app. MatchSlot checks every club before it goes live.
> • Run the club from your phone: courts, prices, opening hours, closures, staff, bookings and walk-ins.
> • Decide your own booking rules and cancellation notice.
> • Publish your club when it is ready, and hide it whenever you need to.
>
> FREE
> MatchSlot is free for players, coaches and clubs: no MatchSlot fees and no subscriptions. Court and lesson prices are the club's or the coach's own, paid to them directly.
>
> SAFE
> Report a club, a coach, a player, a game or a message from the app; MatchSlot reviews every report. You can block a player, and request account deletion directly from the app.

**New claims checked against the candidate:**

| Claim | Where in the app | Proven by |
|---|---|---|
| find a coach by sport, level, town, price | Home → Find a coach (search; sport, level, independent / at a club, group lessons, price chips) | `coaches` (28), layout `coaches` |
| lessons, prices, qualifications, usual hours | coach profile | `coachScreens`, layout `coach-public` |
| lessons your coach adds; lesson chat | Profile → My lessons; Message the coach | `lessonChat` (10), `coachScreens` |
| profile photo | Profile → tap the photo; choose (or take, closed-test build), crop, save, replace, remove | `photoCrop` (12), `playerPhoto`, `photoPermissions` |
| apply as a coach; MatchSlot checks | Profile → Coach application | `coachScreens`, `coachStates` |
| lessons, calendar, clients, payments received | Coach workspace (Today, Calendar, Clients, Money) | `coachScreens`, layout |
| invite with a code | client page → Get a code → Share | `coachApi` (link) |
| report a coach | coach profile flag | `safety` (`ReportKind`) |
| block a player | Help → Report player / blocked players | `BlockedPlayers`, `safety` |

**What it still does not say:**
- notifications: off in the closed test (P2);
- booking a lesson from the app: coaches add lessons, players do not book them (the booking model is open);
- in-app payment;
- an Arabic interface;
- any numbers of clubs, coaches or users.

One stale label (minor, not changed): Home's "Find a coach" tile has the screen-reader label "Coaches at the clubs, with their prices", from before independent coaches. Fix at the next candidate change, not alone.

"Paid to them directly" holds for lessons too: the Money screen records payments made outside the app and says that MatchSlot takes none.

## 5. Privacy declarations against 0.9.1

**Status 18 Dec:** the privacy page is revised by Main: 609c9dda (OTA: screening, visibility, coaching) and 0f21f634 (this branch only: the camera only on "Take a photo", notifications). Legal approval with counsel is still Paul's (P5). The table in §5.3 records what was stale before those commits.

### 5.1 Apple (manifest and App Store Connect answers)
- **Photos or Videos:** Yes, linked, App Functionality. Restored on this branch, as WS17 recorded ("before photos are switched on").
- **Camera string:** added.
- **Coaching:** no new data type. Coach profile, client names and phones are Name and Phone Number. Notes, qualifications and applications are Other User Content. Lesson chat is Emails or Text Messages. Lesson payments are Purchase History. All are declared already.

### 5.2 Google Data safety
- **Photos and videos → Photos:** Yes, optional, App functionality, not shared. Restored on this branch.
- **Messages → Other in-app messages:** now also the lesson chat (same row).
- **Personal info:** coaches enter names and phones of their clients, who may not use the app, as clubs do for walk-ins. Same answer and same disclosure duty (§5.3).

### 5.3 The website privacy page (Main; Paul and legal approve)
Four statements on the current page (`src/app/privacy/page.tsx`, Main `3bb2a770`) no longer match:

| Line | Says now | Fact in 0.9.1 |
|---|---|---|
| 39 | a new photo is checked by our photo moderators before anyone else can see it | screening is **automatic** (0117); moderators act on reports |
| 137 | the app does not ask for the camera | the closed-test build asks, only on "Take a photo" (the M5 test fails on this branch, correctly) |
| 149–152 | the photo is seen by the players of your games, never in public lists or search; first seen only by you and moderators | **also** by the coach and participants of your lessons, and a **listed coach's** photo is part of their public coach profile (0160 F); new photos are visible after automatic screening |
| 76–79 (coaches) | coach profile, price, description, WhatsApp | **missing:** a coach's client records (names, phones, notes, including people without the app), lessons, attendance and payment records, qualifications, hours, link codes; the lesson chat between coach and participants |

## 6. Screenshots

**Previews (`store/previews/`): NOT FOR UPLOAD.** They are rendered from the app's screens with test data and illustrated avatars, to agree the set and the framing only.

**Official size rules (checked 18 Dec):**
- **Google Play phone:** 2 to 8 screenshots, PNG or JPEG, each side 320–3,840 px. The longer side may be at most **2.3 ×** the shorter. Raw Galaxy A17 captures (1080 × 2340, 2.17) are accepted as they are; the earlier "2:1 limit" note was wrong. Feature graphic exactly 1024 × 500, no alpha. Icon 512 × 512, 32-bit PNG, at most 1 MB. Short description at most 80 characters.
- **App Store (only for an App Store submission; TestFlight needs no screenshots):** 1–10 per size, no alpha. Raw iPhone 11 captures (828 × 1792) fit **no** slot. `compose_screenshots.py appstore` frames them to 1206 × 2622 (Dynamic Island, medium display), with brand-green margins, without drawing on the app.

**Final capture list (genuine captures only, after the s12 update is installed; demo accounts; Paul's own or consented photos):**

| # | Screen | Account | How |
|---|---|---|---|
| 1 | Welcome and role selection | signed out | first launch (closed-test build for the Play set: no STAGING mark) |
| 2 | Discover clubs: Courts list or map | player | Courts tab → Map |
| 3 | Book a court: club day with free times and prices, then the ticket | player | tap a club → a free time |
| 4 | Find players: Games, open games at your level | player | Games tab |
| 5 | Discover coaches: Find a coach with photos and filters | player | Home → Find a coach |
| 6 | Coach workspace: Today, or Money | coach | Profile → Coach workspace |
| 7 | Profile and avatar: profile with photo; optionally the crop screen | player | Profile; tap the photo |
| 8 | Club management: calendar or courts and prices | club owner | Profile → Club workspace |

**Device script:** `mobile/e2e/screens/maestro/store-scenes.yaml` (scenes 01–13 and 20–24).

**Before upload:**
- no real person's name, phone, WhatsApp or e-mail;
- no STAGING or test banner, no status bar;
- no "Waiting for approval";
- nothing cut off.

## 7. Version identity of the closed-test build

| | Android | iOS |
|---|---|---|
| Identifier | `app.matchslot.mobile` | `app.matchslot.mobile` |
| Version shown | 0.9.0 | 0.9.0 |
| Build number | versionCode set by EAS (`appVersionSource: remote`, autoIncrement): the next number for this identity, shared with pilot and production, so always higher than anything uploaded | buildNumber, the same way |
| Runtime / channel | 0.9.0 / `closedtest` (staging updates never reach it) | the same |
| Database | staging only (`lib/variant.ts`; refused elsewhere) | the same |
| Signing | the live upload key (Play App Signing) | the live App Store distribution certificate and profile (credential check as for pilot) |
| Release name (Play) / What to Test (TestFlight) | `CLOSED TEST staging - do not promote` | "Test version on test data; do not submit for review" |

## 8. Tester onboarding (both platforms)
- **Android:**
  1. Join the Google Group.
  2. Open the opt-in link and tap "Become a tester".
  3. Install from Play.
  4. Keep it installed for 14 days.
  The message text is in `090-final/CLOSED-TEST-CAMPAIGN-090.md` §2.
- **iPhone:**
  1. Install **TestFlight** from the App Store.
  2. Open the invitation e-mail or public link, then Accept and Install.
  3. Updates arrive in TestFlight.
  External testers can join only after the first build passes Beta App Review. Up to 100 internal testers (App Store Connect users) need no review.
- **Everyone:** this is test data, so nobody pays and no club expects you. Sign in with an e-mail code, Google or Apple.
- **Feedback:** Profile → Help → "Report an app problem". Or use the form (6 questions, the campaign §5), with a screenshot (Android: Power + Volume down; iPhone: Side + Volume up).
- **Tester checklist:** the campaign's 14-day plan, plus the photos and coaching rows in §2.1 of this document.
