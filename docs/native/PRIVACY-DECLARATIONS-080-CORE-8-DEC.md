# 0.8.0 core binary: what it actually collects, and the exact store declarations (Aux, 8 Dec afternoon)

Scope: the store binary built from `app/080-p0i` with the production profile (`eas.json` → `production`, no
`EXPO_PUBLIC_PUSH`, no `EXPO_PUBLIC_FEE_PAYMENTS`, no payment page hosts). Nothing here changes a store listing.

**Rule used (replaces "linked only because of push"):** declare everything this binary can collect **without a new
build**. A server switch alone (photos, a future website change) does not need a new build, so what it would collect
is declared now. Push needs a new native build (build-time `EXPO_PUBLIC_PUSH`; release check refuses it in every
profile), so its account-linked installation and token are **not** collected by this binary.

Sources checked today:
- Apple, App privacy details (linked/not linked, third-party SDKs count, answers can be changed at any time without a new
  build, "minimize app crashes" is App Functionality).
- Google Play, Data safety help (SDK data counts, service providers are not "sharing", ephemeral, internal track exempt).
- Expo, "App store privacy declarations for Expo Update" (modified 5 Nov 2026).

## 1. Every identifier and diagnostic, audited

| Item | Collected | Leaves the phone | Destination | Purpose | Tied to the account | Could reasonably be tied | Retention | Deletion |
|---|---|---|---|---|---|---|---|---|
| **Expo update client ID** (`EAS-Client-ID`, random per installation, not hardware/account derived) | Yes, always (every update check) | Yes | Expo Update (service provider) | Deliver updates; Expo counts installations | No | No (we never send it with an account; we do not use Expo Observe or send it to our backend) | Expo: kept with each request record with the IP, no period stated; raw logs 3 days | Uninstall resets it (iOS: may survive a backup restore) |
| Failed-update ID and launch error text (expo-updates) | Only when an update fails | Yes | Expo Update | Fix broken updates | No | No | raw logs 3 days | — |
| **Sentry installation ID** (native `user.id` = `device.id`, random) | Yes, on native crashes only | Yes | Sentry (service provider) | Minimize crashes | No (`sendDefaultPii: false`; we never set a user; JS events rebuilt from an allowlist) | No | Sentry plan retention (Paul to confirm in Sentry settings) | Uninstall resets it |
| Sentry event ID, error codes, stack frames, OS/app/device model | Yes, on errors | Yes | Sentry | Minimize crashes | No | No | as above | — |
| Sentry-derived country/city (from IP) | Yes, until `docs/m5/sentry-location-change.md` is applied and verified | Derived at Sentry | Sentry | (side effect) | No | No | as above | — |
| Sentry sessions | **No** (`enableAutoSessionTracking: false`) | — | — | — | — | — | — | — |
| **Auth session** (Supabase access/refresh token, contains the user ID) | Yes | Yes, to our backend | Supabase (our backend) | Sign-in | **Yes** (it is the account) | — | Until sign-out/expiry; refresh tokens revoked on "sign out everywhere" and on deletion | Account deletion removes the account |
| **Push installation ID, device secret, Expo push token** | **No in this binary** (no permission, no token, no registration; `pushOff` tests, release check) | No | — | — | — | — | — | An earlier build's binding is retired with its own secret (`forget_push_device`) |
| Device metadata (OS, model, app version) | Only inside Sentry events and Expo headers (platform, runtime version) | Yes | Sentry, Expo | as above | No | No | as above | — |
| On-phone records (pending reservation, remembered payment, unverified marks, welcome flag, drafts) | Not collected (stay on the phone) | No | — | — | — | — | Removed on account deletion (WS13/WS7) | — |
| Backend diagnostic reports (website `report()`) | Server-side codes only, no app payload | No (from the app) | — | — | — | — | — | — |
| Account data (name, email, optional phone, sports/level, 18+ answer, bookings with prices, chat, game notes, reports, feedback) | Yes | Yes | Supabase | App functionality | Yes | — | Until deletion (financial records as the deletion policy states) | In-app and web deletion |
| Profile photo | **Server-switched** (app can upload; server refuses while off) | Yes when on | Website/Supabase storage | App functionality | Yes | — | As the photo policy | Removed with the account |

## 2. Apple App Privacy: exact answers for this build

Tracking: **No.**

| Data type | Collected | Linked to you | Tracking | Purposes |
|---|---|---|---|---|
| Contact Info → Name | Yes | Yes | No | App Functionality |
| Contact Info → Email Address | Yes | Yes | No | App Functionality |
| Contact Info → Phone Number | Yes (optional) | Yes | No | App Functionality |
| User Content → Emails or Text Messages (game chat) | Yes | Yes | No | App Functionality |
| User Content → Photos or Videos | Yes (optional; server-switched) | Yes | No | App Functionality |
| User Content → Customer Support | Yes | Yes | No | App Functionality |
| User Content → Other User Content | Yes | Yes | No | App Functionality |
| Identifiers → User ID | Yes | Yes | No | App Functionality |
| **Identifiers → Device ID** | **Yes** | **No** | No | **App Functionality, Analytics** (Expo's declaration for the client ID; Sentry's installation ID is App Functionality) |
| Purchases → Purchase History | Yes | Yes | No | App Functionality |
| Diagnostics → Crash Data | Yes | No | No | App Functionality |
| Location → Coarse Location | Yes (until the Sentry change is verified) | No | No | App Functionality |
| Other Data → Other Data Types (18+ answer, sports, level, rules acceptance) | Yes | Yes | No | App Functionality |

App's privacy manifest (`app.json` `NSPrivacyCollectedDataTypes`): the Device ID entry becomes `Linked: false`,
purposes App Functionality + Analytics, matching the table. That file and its test are Main's (#369); proposed, not
changed here.

**When push ships:** new native build; before it is released, Device ID becomes **Linked: Yes** (installation + token
stored with the account) in App Store Connect, the manifest and Play.

## 3. Google Play Data safety: exact answers for this build
- Collects or shares required data: **Yes**. Encrypted in transit: **Yes**. Deletion request: **Yes** (in app and web).
- Sharing: **No** (Supabase, Vercel, Sentry, Expo are service providers). Legal to confirm the club case, as before.

| Data type | Collected | Shared | Optional | Ephemeral | Purposes |
|---|---|---|---|---|---|
| Personal info → Name | Yes | No | No | No | App functionality, Account management |
| Personal info → Email address | Yes | No | No | No | App functionality, Account management |
| Personal info → User IDs | Yes | No | No | No | App functionality, Account management |
| Personal info → Phone number | Yes | No | Yes | No | App functionality |
| Personal info → Other info | Yes | No | No | No | App functionality |
| Financial info → Purchase history | Yes | No | No | No | App functionality |
| Messages → Other in-app messages | Yes | No | Yes | No | App functionality |
| Photos and videos → Photos | Yes | No | Yes | No | App functionality |
| App activity → Other user-generated content | Yes | No | Yes | No | App functionality |
| App info and performance → Crash logs | Yes | No | No | No | Analytics |
| App info and performance → Diagnostics | Yes | No | No | No | Analytics |
| **Device or other IDs** | **Yes** | No | **No** (client ID on every update check) | No | **App functionality, Analytics** |
| Location → Approximate location | Yes (until the Sentry change is verified) | No | No | No | Analytics |

Difference from `docs/m5/store-package.md` (#369): Device ID **not linked** and **not optional** (was linked and
"optional, only if notifications are allowed"); the Expo update client ID added as its source.

## 4. For Main
1. Add the expo-updates client ID (and failed-update text under Crash Data) to `docs/m5/store-package.md` §2 and §3.
2. Device ID row: Linked No, purposes App Functionality + Analytics, for the push-OFF binary; the manifest and
   `privacyManifest.test.ts` to match (or keep "linked" if Paul chooses to over-declare).

## 5. Decision for Paul
Enter §2 and §3 as written ("not linked", recommended), or keep "linked" (allowed over-declaration; the label then says
something the app does not do). Either way, update both stores before a push-ON build is released.
