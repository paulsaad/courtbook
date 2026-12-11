# Store readiness inventory, privacy reconciliation, screenshots, closed testing (J39–J42; 7 Dec 2026, Aux)

**Nothing has been submitted, invited or uploaded.** Store rules were checked on 7 Dec. Items marked **verify** must be re-checked in the consoles at submission time, because both stores change their requirements.

## J39. Inventory

| Item | State | Where / what remains |
|---|---|---|
| App name "MatchSlot" | ready | app config (live); staging is "MatchSlot Staging" |
| Identifiers | ready | `app.matchslot.mobile` / `.staging`; checked by the doctor (identity, 7 planted faults) |
| App icon | ready | approved artwork, hash-gated; launcher look needs a device check |
| Screenshots | **not produced** | web previews exist (not store images); device capture flow is written, not run (J41) |
| Description, short description, keywords, category | drafted | "store submission drafts" doc §1. Category proposal: Sports. **Verify** the keyword list against live clubs' sports |
| Support, privacy policy, terms | drafted URLs | `matchslot.app/support`, `/privacy`, `/terms`. **The pages must be live first** (website D-steps, Main) |
| Account deletion | in app, plus the web URL | Profile → Delete account; `matchslot.app/delete-account` (must be live) |
| User-generated content | ready | chat, games, names, photos (paused). Report and block in the app; admin review on the website |
| Reporting and blocking | ready | G29 table (product audits) |
| Data declarations | prepared, not submitted | J40 below; #320 |
| Third-party sign-in | ready | Apple sign-in is offered beside Google (Apple guideline 4.8). **Verify** the current wording at submission |
| Notification permission | ready | asked in context, never at launch; generic lock-screen texts |
| Profile photos | paused | do not describe photo uploads in the listing until they are switched on |
| Payment disclosures | ready | pay at the club; online fee payment is off. No in-app purchase of digital goods (court bookings are physical services, outside Apple's IAP rule). **Verify** when online fees are switched on |
| Age rating | prepared | questionnaire answers: user-generated content and messaging yes; no ads, gambling or mature content. The 13+ assessment (5 Dec) applies |
| Review instructions and demo accounts | drafted | reviewer guide (drafts doc §3). Correction: "Report this game" is a link at the end of the game details, not in a menu. **Needs:** Main's review club and two review accounts on the live database, created by reviewed SQL |

## J40. Privacy reconciliation (behaviour, not SDK names)

| Data | Collected | Linked to account | Shared with third parties (beyond processors) | Retained | Evidence |
|---|---|---|---|---|---|
| Account IDs, email, phone, name | yes | yes | no | until account deletion | profile, sign-in |
| Device ID (push token and installation) | yes, after notification permission | **yes** (#320) | no (Expo, APNs and FCM are processors) | until sign-out, deletion or token rotation | `push_devices.profile_id`; expo-notifications 58.1.11 source |
| Crash diagnostics | yes | no (random installation ID; no user ID) | no (Sentry as processor) | Sentry retention | crash allow-list |
| Coarse location | used on the device only | — | — | not stored | `expo-location`, distance ordering |
| Photos | only when uploads are on (paused) | yes | no (Google Vision as processor for screening) | until replaced or deleted | `lib/playerPhoto.ts` |
| Messages | yes | yes | no | game lifetime and moderation hold | chat |
| Bookings | yes | yes | shared **with the club** (the service itself) | booking records | M1 owner-only reads |
| Payment data | none in the app (fee payments off; the provider's page handles card data) | — | — | — | `feePayment` |
| User content (games, reports, levels, favourites) | yes | yes | reports go to moderators | per feature | — |

**Unresolved:**
- the exact retention periods (privacy policy text, Paul and counsel);
- whether Play's "shared" includes clubs receiving the booking details. The likely answer is no, because the service is provided to the user; **verify** with Play's definitions.

## J41. Screenshot plan

**Sequence and captions** (≤ 30 characters each; the brand's sentence case):

1. **Discover clubs:** Courts list with free times. Caption "Find a court near you".
2. **Find available courts:** club page, a time selected. "See free times and prices".
3. **Book a court:** the panel (date, time, duration, price, "pay at the club"). "Book in a few taps".
4. **Find players and games:** Find a game. "Join a game at your level".
5. **Communicate:** game chat. "Chat with your players".
6. **Manage bookings:** Bookings. "All your bookings in one place".

**Data:**
- the synthetic review club, players named "Synthetic …" (journey seeds);
- no real people or clubs;
- no features off in the release (no photo uploads, no online payment).

**Capture:**
- `mobile/e2e/screens/maestro/store-scenes.yaml` on the staging build;
- iPhone in the simulator: 6.9" (1320×2868), with the status bar override (9:41, full battery);
- Android: a 1080×2160 emulator or the A17;
- light mode, English, default text size.

**Requirements (checked 7 Dec):**
- **App Store:** Apple accepts 1320 × 2868 and 1284 × 2778 portrait iPhone sizes, among others. If an app's interface is the same across sizes, only the highest required resolution is needed, and App Store Connect scales it down. **Verify** the required size list in App Store Connect at submission: the help pages in different languages currently list different required classes.
- **Google Play:** the longest side may be at most twice the shortest. **Verify** in the Play Console.

**Never:** web previews as store images; features hidden in the release; real people's photos.

## J42. Closed testing and TestFlight package

**Google Play requirement (checked 7 Dec):**
- Personal developer accounts created after 13 November 2023 must run a closed test with at least 12 testers, opted in continuously for at least 14 days, before applying for production access.
- **Verify which account type MatchSlot's Play account is.** The requirement depends on the account type and creation date.
- Plan for 15 or more testers, so a drop-out does not restart the clock.

**Package:**
- **Invitations:** a Google Group or email list in Play Console → Closed testing. Testers opt in through the web link, then install from Play.
- **Onboarding message:** what MatchSlot is; pilot clubs only; pay at the club; how to report (Profile → Help); stay opted in for 14 days.
- **Scenarios** (each tester picks 3 per week): book and cancel; post a game and accept a player; chat; notifications on and off; account switch on a shared phone (optional); offline and reconnect.
- **Feedback:** Profile → Help (support e-mail), plus a shared form. Bug-report format: device and OS, app version (Profile → About), what you did, what you expected, what you saw, a screenshot, and the time.
- **Version tracking:** one build for the whole 14 days unless a blocker appears (testers' guidance); release notes per build.
- **Device diversity:** at least Samsung (A-series), one Pixel or other Android 13+, an Android 10–12 device, and iPhone 11 or later.
- **Known limitations to state:** pilot clubs only; no online payment; no photo uploads.
- **Retest:** a fix build goes to the same track; testers rerun the failed scenario.
- **Exit criteria:** 14 continuous days with ≥ 12 opted in; no open severity-1 or 2 defects; the level 1 smoke test passes on the A17 and the iPhone 11.

**TestFlight:**
- An internal group first (no review), then an external group (beta review), with the same scenarios.
- The external group needs a beta description and a review account.

Nothing is invited or uploaded before Paul's authorization.
