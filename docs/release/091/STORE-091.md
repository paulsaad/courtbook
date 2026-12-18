# MatchSlot 0.9.1 — store-release readiness (closed test, TestFlight, listing, privacy, screenshots)

Prepared by Aux, 18 Dec, on `aux/091-closedtest` (the next native build). **Nothing has been built, uploaded, submitted or
configured.** Texts need Paul's approval. Builds on `090-final/store/STORE-LISTING-090.md`,
`090-final/CLOSED-TEST-CAMPAIGN-090.md` and `docs/m5/store-package.md`, which stay valid except where this document says so.

## 0. Decisions for Paul (each blocks the closed-test build)

| # | Decision | Why it blocks | Recommendation |
|---|---|---|---|
| P1 | **Photos in the closed test.** Approve profile photos for the closed-test build (`approvedFeatureApps.photos = ["staging", "closedtest"]`, prepared on this branch). | The camera permission exists for "Take a photo". Without photos the closed-test build asks for nothing it uses, and the photo button is absent. | Approve. `closedtest` reaches that profile only, never pilot, production or preview (tests). |
| P2 | **Push in the closed test.** It stays **off** (the profile carries no push configuration since 16 Dec). | Push for the live package needs its own Firebase file, APNs key and FCM credentials. | Keep off for the closed test; decide for production later. |
| P3 | **The closed test's EAS environment.** Today it shares `development` with the staging app. Once you set `EXPO_PUBLIC_PUSH=1` and `EXPO_PUBLIC_PHOTO_UPLOADS=1` there for the staging update, the closed-test build **is refused**: push is not approved for it (correctly). | One environment cannot carry push for staging and not for the closed test. | **(a)** a custom EAS environment `closedtest` (Expo **Production or Enterprise plan** only) with the staging Supabase address and key, `EXPO_PUBLIC_PHOTO_UPLOADS=1`, and no push; `eas.json` then names it (a one-line change, with the guard's `DISTRIBUTED` entry). **(b)** If the plan has no custom environments: build the closed test **before** setting the push switch, and keep closed-test updates on hold while staging has push. (b) is fragile; (a) is clean. |
| P4 | **TestFlight path** (§3). The closed-test profile is Android only by design (guard and workflow refuse iOS). | No iOS binary can be made for testers today. | Decide whether iOS testers join the closed test now (a new `closedtest` iOS path, the same shape as Android) or after Play production access. |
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

**Gap:** there is no iOS path for the closed test (guard `DISTRIBUTED.closedtest.platform = "android"`, workflow refuses iOS). The `pilot`/`production` iOS profiles are the live app on the **live** database. A TestFlight build therefore needs decision P4 first.

**If P4 = iOS testers now**, the change is the Android one mirrored:
- guard and workflow: allow `ios` for `closedtest` (store distribution, live bundle ID `app.matchslot.mobile`, staging database, channel `closedtest`);
- `eas.json` `closedtest`: an `ios` block (no simulator, store distribution, autoIncrement).

None of this is made yet; it is the release tooling, kept separate.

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
| Push entitlement | `expo-notifications` adds `aps-environment`; the App ID needs the Push capability even with push off at run time |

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

**Previews (this branch, `store/previews/`): NOT FOR UPLOAD.** These are rendered from the app's own screens in a browser, with test data and illustrated avatars, by `store/store-previews.mjs` (`make_avatars.py` makes the avatars). They exist to agree the set and the framing. Sizes:
- Play: 1080 × 2160 (2:1);
- iPhone: 1206 × 2622 (the 6.3" slot).

| Preview | Shows |
|---|---|
| 01-coaches | Find a coach: search, filters, photos, "From $15" |
| 02-coach-profile | a coach's lessons, qualification, usual hours, WhatsApp |
| 03-my-lessons | link with your coach; an upcoming group lesson; Message the coach |
| 04-lesson-chat | the lesson chat with photos |
| 05-coach-today | the coach's day |
| 06-coach-money | collected and still owed |
| 07-profile-photo | profile with photo, coach workspace and My lessons entries |

**Store set (genuine captures only, as agreed for 0.9.0):** from the closed-test build on the staging demo data, once s12 and the photos are live there:
- Galaxy A17 for Play;
- iPhone 11 for TestFlight / App Store (only when P4 is decided).

Proposed order (8 slots): Home · club day and booking · Find a coach · coach profile · My lessons / lesson chat · games · club workspace · profile with photo. The device script `mobile/e2e/screens/maestro/store-scenes.yaml` now also captures scenes 20–24 (coaches, coach profile, My lessons, lesson chat, profile photo). Photos in captures: Paul's own or consented testers' photos only, or illustrations; never a stranger.

**Before upload, look at every image** (090-final §3 list, plus): no WhatsApp number of a real person; no client phone numbers on coach screens (use demo clients); no "Waiting for approval" or test banners.
