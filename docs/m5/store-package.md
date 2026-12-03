# M5 — App Store and Google Play readiness package (CourtBook)

Branch `m5-store-readiness`, 23 Nov 2026; **updated 29 Nov for 0.5.0** (profile photos, reviewer access, Paul's publisher
decisions). Draft for review. Nothing submitted, no account changed, nothing published.
Requirements were checked against Apple's and Google's current pages on 23 Nov 2026 (sources at the end).
Every answer below was checked against the code (evidence: `docs/m5/privacy-evidence.md`).

Legend:
- **Ready**: can be entered as written.
- **Paul**: needs a decision.
- **Legal**: needs the lawyer.
- **Eng**: engineering work.
- **Account**: needs the developer accounts.

## 0. Status at a glance

| Item | Status |
| --- | --- |
| Privacy policy and terms pages (`/privacy`, `/terms`) | **Built on this branch**, draft-marked, not published. Final text: Paul (operator, address, law) + Legal |
| Account deletion: in-app path and web URL | **Ready.** Profile → Delete my account (app and website); public `/delete-account` (email route without the app). Two provisional phrases are now marked (M2b) |
| Links to the legal pages | **Website:** built on this branch (sign-in, profile, the 18+ question, the deletion page). **App:** moved to a separate, deferred PR, merged only after the approved pages are public (§1a). Unrelated app fixes are not blocked |
| Apple App Privacy answers (§2) | **Ready.** Installation ID in native crashes: **declared** (decided 23 Nov). Sentry-derived approximate location: declared until the prepared Sentry change is applied and verified (§9 E2b) |
| Google Data safety answers (§3) | **Ready**, same two declarations; "sharing with clubs" to confirm (Legal) |
| Age rating answers, both stores (§4) | **Ready** (18+ decided) |
| Permissions (§5) | **Ready.** Today: nothing to declare beyond Sign in with Apple. **From the native build with #20 (Near me):** one while-in-use, approximate location permission on each platform (iOS purpose string; Android coarse location), asked only on a tap; no store declaration form needed (no background location). Privacy answers unchanged (§2, §3) |
| Listing text (§6) | **Drafted**; app name and support URL: **Paul** |
| Screenshots and graphics (§7) | **Eng** after the store build exists; specifications below |
| Reviewer access (§8) | **Built (E7, draft #125):** "Sign in with a password" in the live app, and deletion confirmed by password. The account itself: Paul (`docs/m5/reviewer-access.md`) |
| Profile photos (0101, 0.5.0) | **Website only in 0.5.0**: the app has no photo code and no photo permission, so the app's store answers (§2, §3) are unchanged. `/privacy` and `/delete-account` now describe photos (drafts; Q items marked for the lawyer). Rows ready for the first app version that shows or uploads them (§2, §3) |
| Publisher (Paul, 29 Nov) | **Apple: the existing individual account** (seller shown as Paul). **Google: a personal account** (12 testers opted in for 14 days before production; the closed test is the pilot). **Lebanon only.** Real payments before the full public launch, not before closed testing. 18+ kept |
| Sign in with Apple token revocation on deletion (§9 E1) | **Built, OFF (draft #124, on 0.5.0).** Needs the Sign in with Apple key from Paul's Apple account and five server settings |
| Message filter word list (Apple 1.2) | **Paul**: the filter exists (0074) but its list is empty by design |
| Developer accounts, D-U-N-S, store records (§9) | **Account / Paul** |

## 1. URLs to enter in both stores

| Field | Value |
| --- | --- |
| Privacy policy URL | `https://<domain>/privacy` |
| Terms of use (Apple: licence agreement link, optional) | `https://<domain>/terms` |
| Account deletion URL (Google Data safety, required) | `https://<domain>/delete-account` |
| Support URL (Apple, required) | **Paul**: `https://<domain>/delete-account` is not a support page; proposed: a short `/support` page or the contact email page |
| Contact email (Google, required) | courtbook.contact@gmail.com |

`<domain>` is **Paul**: today the only public address is `courtbook-three.vercel.app`. The app links use one constant,
`mobile/lib/legal.ts` `WEBSITE_URL`; change it there when the domain is decided.

## 1a. Release order for the legal pages and the app's links (review, 23 Nov)

The app's legal links must not reach players before the pages they open are official. The order is fixed:

1. **Legal approval.** The lawyer approves the final wording. Paul fills in the operator, address and law (P1), and
   every marked item on `/privacy`, `/terms` and `/delete-account` is resolved. Nothing is guessed.
2. **Website published.** `src/lib/legal.ts` gets `LEGAL_STATUS = "final"` and a `LEGAL_UPDATED` date. The web tests
   refuse "final" while any marked item is left. The website then goes live through the normal approved deploy.
3. **Publicly reachable.** Each page the app will link to returns 200 without signing in, on the final domain (P2;
   `mobile/lib/legal.ts` `WEBSITE_URL` changed first if the domain changes). It shows a "Last updated" date, no draft
   notice and no marked item, and it is not marked noindex.
4. **Only then: the app's links.** The deferred PR (E8) adds them to the sign-in screen and Help. After that come a
   live-app build or over-the-air update, and the URLs entered in the store records (§1).

**Separated (review, 23 Nov).** The app-side links are **not in this PR**: they are in **draft PR #15**, based on this
branch, to merge only after step 3. This PR keeps the page URLs (`mobile/lib/legal.ts`, used by no screen yet)
and the check.

**Check (built, read-only):** `mobile/scripts/check-legal-pages.mjs` fetches the pages the app links to and checks
step 3.
- **In the build and update workflows (`--gate`)** it checks only if an app screen actually links to the pages. With
  no links, as in this PR, it passes and says so, so unfinished legal pages never block unrelated live-app fixes. Once
  the links PR is merged, it refuses live builds and updates until every linked page is final and public. Staging
  only warns.
- **By hand (`node scripts/check-legal-pages.mjs` in `mobile/`):** run before merging the links PR and before
  entering the store URLs. `--base https://<domain>` checks a new domain before the constant is changed.
- Its own tests run on fixture pages in Mobile checks. It is deliberately not an npm script: package.json scripts are
  part of the native fingerprint.

## 2. Apple — App Privacy ("nutrition label")

Tracking: **No** (no data used to track across other companies' apps or websites; no advertising identifier; no
data brokers).

**The app's privacy manifest mirrors this table** (`mobile/app.json` → `ios.privacyManifests.NSPrivacyCollectedDataTypes`,
one entry per "Yes" row, same "linked", no tracking, purpose App Functionality; checked by
`mobile/__tests__/privacyManifest.test.ts`). It lists what CourtBook itself collects, including through its own Sentry
and Supabase use. The SDK manifests bundled today (Expo modules, React Native) declare required-reason APIs only, no
collected data. Change a row here and in `app.json` together, and App Store Connect's answers to match.

| Apple data type | Collected | Linked to user | Purpose | Why (code) |
| --- | --- | --- | --- | --- |
| Contact Info → Name | Yes | Yes | App Functionality | profile name, shown to clubs and game partners |
| Contact Info → Email Address | Yes | Yes | App Functionality | sign-in |
| Contact Info → Phone Number | Yes (optional) | Yes | App Functionality | optional, for the club about a booking |
| User Content → Emails or Text Messages | Yes | Yes | App Functionality | game chat (in-app messages between a game's players; Apple counts non-SMS messages here). Decided 1 Dec |
| User Content → Other User Content | Yes | Yes | App Functionality | game notes, reports (with a copy of the reported content) |
| User Content → Customer Support | Yes | Yes | App Functionality | "Report an app problem / Suggest an improvement" (`send_feedback`) |
| Identifiers → User ID | Yes | Yes | App Functionality | account ID |
| Identifiers → Device ID | **Yes** (declared, decided 23 Nov) | No | App Functionality | native crash reports carry a random installation ID (§9 E2). No native filter is planned for it |
| Purchases → Purchase History | Yes | Yes | App Functionality | bookings with their prices (paid at the desk today) |
| Diagnostics → Crash Data | Yes | No | App Functionality | Sentry error reports: no account, name, email or IP; error text withheld. Native crashes also carry an installation ID and device details (§9 E2) |
| Other Data → Other Data Types | Yes | Yes | App Functionality | 18+ answer, sports and playing level, community-rules acceptance |
| User Content → Photos or Videos | **No in 0.5.0** (photos are added and shown on the website only). **Yes** from the first app version that shows or uploads them | Yes | App Functionality | not used for tracking |
| Location → Coarse Location | **Yes, for now** | No | App Functionality | Sentry derives country and city for app error reports. Remove this row only after the prepared Sentry change is applied **and verified** (§9 E2b). **Near me (M14, #20) does not add to this row:** the approximate position is used only on the phone to sort clubs and is never sent, and Apple does not count data processed only on the device as collected |
| Health, Financial (payment) info, Sensitive info, Contacts, Browsing/Search history, Usage data, Performance data, Audio, Precise location | No | — | — | none collected |

Notes:
- **App Functionality** includes "minimize app crashes" in Apple's definitions; there is no analytics use.
- **Server logs with IP addresses** at Vercel and Supabase are kept by the hosting providers for security and are not
  used to identify or profile people. They are not a separate Apple data type. **Legal** to confirm.
- When real payments arrive, add Financial Info only if CourtBook (rather than the provider) receives payment details.
  The current design keeps them at the provider.

## 3. Google Play — Data safety

- **Does your app collect or share any of the required user data types?** Yes.
- **Is all collected data encrypted in transit?** Yes (HTTPS everywhere).
- **Do you provide a way for users to request that their data is deleted?** Yes. In the app, and on the web at
  `https://<domain>/delete-account`.
- **Sharing.** Proposed answer: **no data shared**, with these reasons:
  - Supabase, Vercel, Sentry and Expo process data on our behalf, which Google does not count as sharing.
  - A club sees a player's name and phone only because the player booked at that club, which is a user-initiated
    disclosure the player expects.
  - **Legal** to confirm. If the answer is "shared", declare Personal info → Name and Phone shared with the club, for
    App functionality.

| Google data type | Collected | Optional for the user | Purposes |
| --- | --- | --- | --- |
| Personal info → Name | Yes | No | App functionality, Account management |
| Personal info → Email address | Yes | No | App functionality, Account management |
| Personal info → User IDs | Yes | No | App functionality, Account management |
| Personal info → Phone number | Yes | **Yes** | App functionality |
| Personal info → Other info (18+ answer, sports, level) | Yes | No | App functionality |
| Financial info → Purchase history | Yes | No | App functionality |
| Messages → Other in-app messages | Yes | **Yes** (only if you chat) | App functionality |
| App activity → Other user-generated content (game notes, reports, feedback) | Yes | **Yes** | App functionality |
| App info and performance → Crash logs | Yes | No | Analytics (to fix problems) |
| App info and performance → Diagnostics | Yes | No | Analytics |
| Device or other IDs | **Yes** (declared; §9 E2) | No | Analytics |
| Location → Approximate location | **Yes, for now** (§9 E2b; derived by Sentry for error reports) | No | Analytics |
| Photos and videos → Photos | **No in 0.5.0** (website only). From the first app version with photos: **Yes**, deletable (remove, or delete the account). Whether showing it to a shared game's players is "sharing": Legal (Play exempts transfers the user initiates and expects) | Yes | App functionality |
| Precise location, Financial (payment info), Health, Videos, Audio, Files, Calendar, Contacts, Web browsing, Installed apps, Search history | No | — | — |

## 4. Age rating and target audience

**Apple (new questionnaire, required for all apps since 31 Jan 2026):**
- Content questions: none apply. No violence, no sexual content or nudity, no profanity beyond what users write, no
  drugs, alcohol or tobacco, no gambling or contests, no horror, no medical or wellness content.
- Capabilities:
  - **messaging between users: Yes**;
  - **user-generated content: Yes**, with reporting, blocking, moderation and a filter (see §9 P5);
  - unrestricted web access: No (the in-app browser opens only our own pages and OAuth);
  - advertising: No.
- In-app controls: age assurance — Yes; the app asks for 18+ once, and the database refuses unconfirmed accounts once
  `require_age_confirmation` is on.
- Then **set the higher minimum age: 18+** (decided 23 Nov, L3). Apple lets a developer set a rating above the
  calculated one.

**Google (IARC questionnaire + Target audience and content):**
- IARC asks first for the kind of app: CourtBook is a booking and utility app, not a game and not a social network
  (the chat exists only inside a game). The store category is **Sports**.
- IARC answers:
  - users interact or exchange content: **Yes**;
  - shares the user's location with others: No;
  - digital purchases: No (court bookings are a physical service, paid at the club);
  - unrestricted internet: No.
- **Target audience: 18 and over only.** Not designed for children, so the Families policy does not apply.
- Order required by Play Console: privacy policy, ads declaration (**No ads**) and app access instructions (§8), then
  Target audience and content.

## 5. Permissions and declarations

| Platform | Declared | Store declaration needed |
| --- | --- | --- |
| Android | INTERNET, VIBRATE (normal permissions); SYSTEM_ALERT_WINDOW and external storage explicitly removed (`blockedPermissions`). **From the native build that includes #20 (Near me):** ACCESS_COARSE_LOCATION, asked only when the player taps Near me; ACCESS_FINE_LOCATION and ACCESS_BACKGROUND_LOCATION blocked (`check-native-config`) | None: Play's location declaration form applies to background location, which is blocked. Target API 36 (meets the 31 Aug 2026 rule) |
| iOS | No camera, photos, contacts, microphone or tracking strings. **From the native build that includes #20:** one location string, while in use only: "CourtBook uses your approximate location only while you use the app, to show the nearest clubs. Your location stays on your phone." Full accuracy, always and background off. Privacy manifest present (4 required-reason APIs, no tracking); `ITSAppUsesNonExemptEncryption = false`; Sign in with Apple capability | Export compliance: already answered "no non-exempt encryption". App Tracking Transparency: not used. Review notes: say that Near me is optional and an area can be chosen instead |
| Both | No push notifications, no background location, no in-app purchases (today). **0.5.0: no photo-library or camera permission** (profile photos are website only). An app version that uploads photos needs an iOS photo-library purpose string; Android's system photo picker needs no permission | — |

New native permissions or SDKs: **none added by this branch** (rule kept). The location permission above arrives
with #20 and needs a new store build; the answers in §2 and §3 stay true with it (24 Nov).

## 6. Listing metadata (updated 29 Nov for 0.5.0; name provisional until L18)

| Field | Limit | Text | Length |
| --- | --- | --- | --- |
| App name | 30 | **CourtBook** (provisional, L18; reserve it by creating the App Store Connect record) | 9 |
| Apple subtitle | 30 | `Book courts. Find players.` | 26 |
| Apple promotional text | 170 | `Book a court at your club in a few taps, see what's free, and find players at your level for your next game. Free to use; you pay the club as usual.` | 148 |
| Apple keywords | 100 | `padel,tennis,football,squash,basketball,volleyball,badminton,court,booking,club,game,players,Lebanon` | 100 |
| Google short description | 80 | `Book sports courts at your club in Lebanon and find players for your next game.` | 79 |
| Category | — | Apple: Sports (secondary Lifestyle). Google: Sports | |
| Price, availability | — | Free, no in-app purchases; **Lebanon only** | |
| Copyright (Apple) | — | `© 2026 <seller name>`: the individual Apple account's name today | |

**Description (both stores, ≤ 4,000):**
> CourtBook makes it easy to book a court and get a game together in Lebanon.
>
> BOOK A COURT
> See which courts are free at your club, pick a time and book in a few taps. You pay the club at the desk, as usual. Your bookings are in one place, and you can cancel from the app before the club's cancellation time.
>
> FIND A GAME
> Post a game for your sport and level, or ask to join one. The organiser accepts players, and everyone in the game can chat to sort out the details.
>
> FIND YOUR CLUB
> Browse clubs by area, or use Near me to see the closest ones. Your location stays on your phone. Save your favourite clubs and areas. Each club page shows opening hours, courts, prices, directions and how to contact the club.
>
> YOUR LEVEL, YOUR SPORTS
> Set your sports and playing level, so games match players who suit each other.
>
> SAFE BY DESIGN
> CourtBook is for adults (18+). Community rules apply to every chat. Report a message, a game or a player, or block anyone, in one tap. Our team reviews every report.
>
> YOUR DATA
> No ads and no tracking. You can delete your account at any time from your profile.

Check before submission: remove any sport whose clubs are not live; never mention online payment before M12; mention
profile photos only in a version whose app shows them (0.5.0 does not).

**Age rating (both stores; see §4):** the store rating describes content; CourtBook's 18+ account rule is enforced in the
app and the database. Apple: answer the questionnaire (user-generated content and messaging: yes), then set 18+.
Google: the IARC questionnaire gives the regional ratings; Target audience is set separately to 18 and over only.

## 7. Screenshots and graphics

| Store | Required | Specification (checked 23 Nov 2026) |
| --- | --- | --- |
| Apple | iPhone screenshots, at least 1 (up to 10) | "iPhone with Dynamic Island (medium display)": **1179 × 2556 or 1206 × 2622** portrait, PNG/JPEG, no transparency (rechecked 29 Nov). Native size from an iPhone 15/16 (1179 × 2556) or 17 (1206 × 2622), side + volume-up, on the TestFlight build. **No iPad set** (`supportsTablet: false`) |
| Apple | App icon | Taken from the build: `mobile/assets/icon.png` is 1024 × 1024 RGB, no alpha — ready |
| Google | App icon | **512 × 512, 32-bit PNG, ≤ 1 MB** — to export from the same artwork (Eng, 10 min) |
| Google | Feature graphic | **1024 × 500**, required to publish — Paul/designer |
| Google | Phone screenshots | at least 2 (up to 8); JPEG or 24-bit PNG, no alpha; sides 320–3840 px; long side ≤ 2.3 × short side (rechecked 29 Nov). For promotion: at least 4 at ≥ 1080 px, 9:16 (1080 × 1920). The Maestro run's Pixel 6 shots (1080 × 2400, ratio 2.22) are accepted |

Proposed set (5 screens, same for both stores): Courts (free times), Booking confirmation, Find a game, Game chat,
Club info. Made from the **store build** with real (or clearly fictional) club data, after the demo club is hidden or
renamed (M7). Not made now: tonight's staging builds are for acceptance only.

## 8. Reviewer access (Apple 2.1, Google "Sign-in details") — **built 29 Nov (E7, draft #125)**

**Built:** the live app shows "Sign in with a password" (always, from the installed bundle ID; never hidden, never a
build switch that an update could drop), and deletion's code step offers "I sign in with a password". Creating,
preparing, entering and rotating the account: `docs/m5/reviewer-access.md`. The design record below is kept; its
pending label decision is settled by the built wording.

**What the stores require** (official pages, read 23 Nov 2026):
- Apple 2.1(a): if the app has a login, include **demo account info**. A built-in demo mode is accepted only **with
  Apple's prior approval**, and only when a demo account cannot be provided for legal or security reasons.
- Google (Play Console, Sign-in details): credentials must be **accessible at all times, reusable, and valid wherever
  the reviewer is**; if the app normally uses a one-time code, provide **reusable credentials that bypass it**.
  Otherwise the app may be rejected.

**What the live app has today:** sign-in by emailed one-time code, Google, or Apple. There is no password entry (the
password form exists only in the Staging app, `mobile/app/sign-in.tsx` `StagingPasswordSignIn`). A reviewer cannot
receive a code sent to an address we own, so **today the live app has no dependable reviewer route**.

**Withdrawn (review, 23 Nov):** "reviewers sign in with their own Apple or Google identity". Neither store asks for
that, and it is not dependable. We could not prepare that account (18+ answer, rules accepted, a booking to show and
cancel), would not know which account it is, would hold a reviewer's real personal data, and every review would
start empty. It may be mentioned in the notes as an extra, never as the access route.

### Approved in principle (23 Nov): one dedicated reviewer account, email and password, on the existing sign-in

The sign-in is built closer to store submission (E7), not now.

Use the email-and-password sign-in that **Supabase Auth already provides** (the same `signInWithPassword` call the
Staging app's test sign-in uses). No new sign-in system and no new server code. Accounts made by code, Google or
Apple have no password, so a password entry does nothing for them.

| Item | Proposal |
| --- | --- |
| Address | `review@<domain>`, a mailbox we control (**Paul**, needs the domain, P2) |
| Rights | **Player only**: no staff, coach or admin role. Roles can only be given by an admin (already enforced) |
| Password | Random, at least 24 characters, kept in the password manager. Entered only in App Store Connect and Play Console. Never in the repository, chat or email. **Rotated after every review**, and the store fields are updated |
| State | Age confirmed and rules accepted. One upcoming booking (to show and cancel) and one open game. Kept **active at all times** while the app is listed (Google requires credentials valid at all times) |
| Where it books | A clearly fictional **"CourtBook Review Club"**, published for the review period only (0085 hides it again when unpublished), or the demo club while it is still visible (M7). Never a real club |
| Deletion | Reviewers may test it. The notes say: "request deletion from Profile; it is processed by our team." If it is processed, the account is re-created before the next review |
| Watching | Sign-ins appear in the Supabase Auth logs; any sign-in outside a review period triggers an immediate password change |

**What this needs in the store build (Eng, not built in M5):** a visible, plainly labelled password entry on the
sign-in screen of the live app. It would be the Staging form, reused. It cannot be hidden behind a gesture: Apple
2.5.19 forbids hidden or undocumented features, and the review notes must describe it.
<mark>**Pending decision (Paul):** the label and placement of the password entry, e.g. a small "Sign in with a
password" link under the other options.</mark>

**Checks before choosing (read-only, on the live project; nothing changed in M5):**
- V1. The Email provider is already on (it sends the codes) and also serves passwords. Check, without changing
  anything:
  - whether new accounts can be created with a password through the API;
  - whether those must confirm their email;
  - the minimum password length;
  - leaked-password protection.
  If password sign-up is already open, the API allows it today and the new field adds no server path. Either way,
  record the settings in the evidence file.
- V2. Rate limits on password sign-in (Supabase Auth defaults) are acceptable for one account.
- V3. The reviewer account appears nowhere a real player could see it, except as the booker in the Review Club.

<mark>**Pending decision (Paul + Eng): restrict password sign-in to the reviewer account on the server.** This would
use Supabase's password-verification hook, which rejects password attempts for any other account. It is not built.
Recommended before public launch. Availability on our Supabase plan is still to be checked.</mark>

### Options considered and not recommended

| Option | Why not |
| --- | --- |
| Built-in demo mode | Apple accepts it only with prior approval, and only when a demo account is impossible. It would also need building |
| A fixed code for one email address (Supabase test codes) | Supabase's fixed test codes are for **phone** numbers, not email. Not available for our sign-in |
| The reviewer's own Apple or Google identity | Not dependable (above). Allowed only as an extra in the notes |

## 9. Remaining blockers

### Paul's decisions
| # | Decision |
| --- | --- |
| P1 | Operator entity, postal address, governing law (L1) — fills the marked items on both pages |
| P2 | Product domain (privacy, terms, deletion and support URLs; also the sign-in email sender) |
| P3 | App name in both stores (and name availability); copyright line |
| P4 | Reviewer access (§8): **approved in principle 23 Nov.** Still open, closer to submission: label and placement of the password entry; server-side restriction to that account; a bookable review club |
| P5 | Message filter word list (Apple 1.2 asks for a filter; the 0074 filter is built, list empty "until approved") |
| P6 | How quickly reports are reviewed (Apple 1.2 "timely responses"; terms item) and who moderates |
| P7 | Approve the "proposed wording" items on the pages (under-18 accounts closed, change notices, no-show limits) |
| P8 | Feature graphic and screenshot style (designer or in-house) |

### Legal (lawyer)
- Final privacy policy and terms wording; Lebanese Law 81/2018 rights and response time.
- Retention of anonymised bookings and payments; processing time (M2b).
- Provider list and transfers; "sharing with clubs" answer for Google; liability clause; consent wording.

### Accounts (Paul, outside the code)
- **Decided 29 Nov (Paul):** the existing **individual** Apple Developer account for the first release, and a
  **personal** Google Play account. Play production therefore needs a closed test with **at least 12 testers opted in
  continuously for 14 days** first; the pilot is that test. Organisation accounts (D-U-N-S) are not pursued now.
- **Play account created 29 Nov (Paul):** personal account registered and paid; identity and device verification may
  still be pending. Next: finish verification, create the app, invite the 12+ testers.
- App records in App Store Connect and Play Console (bundle / package `app.courtbook.mobile`), availability: **Lebanon
  only** (L2). No EU distribution, so no EU trader-status declaration is needed at launch.
- Sign in with Apple key for the server (needed by E1). **E1 stays off until then; App Store submission is blocked
  until its production activation checks and the end-to-end test RV-E1 pass** (`docs/m5/apple-revocation.md`).

### Engineering
| # | Work | Needs a native build? |
| --- | --- | --- |
| E1 | **Revoke Sign in with Apple tokens on account deletion** (Apple TN3194). The app sends only the identity token today; the server must exchange the authorization code at sign-in (or ask the user to sign in with Apple again when deleting) and call Apple's revoke endpoint in `/api/admin/delete-account`. **L14 decided 24 Nov:** both the exchange and the revocation run in the existing Next.js backend; company credentials are configured only at release | No (JS + server), but needs the key from the Apple account |
| E2 | **Decided 23 Nov: declare** the installation ID (§2/§3); no native filter solely for it. Native crash reports also carry language, time zone, device state and the system's error message, which `/privacy` states (`docs/m5/crash-privacy.md`) | No |
| E2b | App reports get a Sentry-derived country and city. **Prepared, not executed** (`docs/m5/sentry-location-change.md`): a Sentry data-scrubbing rule on `$user.geo.**`. It changes production monitoring, so it needs Paul's go. Declared on `/privacy` and in §2/§3 until it is applied and verified | No |
| E3 | Store builds with the `production` profile (exists: store distribution, auto-incremented build numbers); crash reporting on for the live apps (L11, needs the live DSN) | Yes (the store build itself) |
| E4 | Google 512 px icon export; screenshots from the store build (§7) | No |
| E5 | `/support` page if Paul wants a support URL other than the email | No |
| E6 | Before submission: payments phase (M12), live rollout of launch-1 and 0085, demo club hidden (M7), age switch on, outside VoiceOver/TalkBack check | Payments: yes |
| E7 | Reviewer access (§8), **closer to store submission**: checks V1–V3 (read-only); visible password entry in the store build (reuse of the Staging form); reviewer account and Review Club prepared; optional server-side restriction (hook) | No (JS); ships with the store build |
| E8 | App legal links: deferred **PR #15** (sign-in and Help links), merged after §1a steps 1–3 | No (JS) |

## Sources (official, read 23 Nov 2026)
- Apple: Updated age ratings in App Store Connect; Age Rating Updates (required since 31 Jan 2026).
- Apple: App Review Guidelines 1.2 (user-generated content), 2.1(a) (demo account; demo mode only with prior approval), 2.5.19 (no hidden features), 5.1.1(v) (account deletion).
- Google: Requirements for providing login credentials for app access (answer 15748846); App content, sign-in details (9859455).
- Sentry: Server-Side Data Scrubbing (geo data is derived from the IP even with IP storage off; removed by an Advanced Data Scrubbing rule on `$user.geo.**`).
- Apple: Offering account deletion in your app; TN3194 (revoking Sign in with Apple tokens).
- Apple: App privacy details on the App Store; Screenshot specifications (App Store Connect Help).
- Google: Understanding Google Play's app account deletion requirements (answer 13327111).
- Google: Target API level requirements (API 36 from 31 Aug 2026).
- Google: App testing requirements for new personal developer accounts (answer 14151465).
- Google: Content ratings (answer 9859655 / 188189); Target audience and content (9867159); Preview assets (9866151);
  icon design specifications.
