# Store readiness for 0.8.0: the shortest checklist (Aux, 8 Dec)

Legend:
- ✅ done and verified in the repository;
- 🔒 needs Paul's account access or decision (not assumed done because a document exists);
- ⚠ open engineering.

| # | Item | Status | Evidence / next step |
|---|---|---|---|
| 1 | App identifiers | ✅ `app.matchslot.mobile` (iOS, Android); staging `.staging` | `app.json`, `app.config.ts` |
| 2 | Name | ✅ "MatchSlot" (approved) | `app.json` `name` |
| 3 | Icons and splash | ✅ approved artwork pinned (`assets/artwork-approvals.json`, `check-store-artwork.mjs`) | the notification icon is a **separate decision**, needed only for push |
| 4 | Version and build numbers | ✅ version `0.8.0`; build numbers come from EAS (`appVersionSource: remote`, `autoIncrement` on staging, production and pilot) | none |
| 5 | Runtime version | ✅ policy `appVersion`: a 0.8.0 update reaches only 0.8.0 builds | none |
| 6 | Signing | 🔒 Android: EAS keystore for `app.matchslot.mobile` (created at the first production build). iOS: distribution certificate valid to Nov 2027 (project records), a profile per bundle id | Paul runs the build when authorized |
| 7 | Permissions | ✅ Android: location coarse only (fine and background blocked), no camera, microphone or media read; the picker needs no permission. ✅ iOS: location while in use only | `app.json` `blockedPermissions`; the `expo-location` plugin text |
| 8 | Push capability while push is OFF | ✅ the app never asks (push-OFF switch). The iOS push entitlement and the Android POST_NOTIFICATIONS declaration come with the `expo-notifications` plugin; harmless, nothing requested. | `pushOff.test`; physical check PO-1 to PO-4 |
| 9 | Privacy answers | 🔒 App Store Connect App Privacy and Play Data safety are entered by Paul. Decision: Device ID "linked" or "not linked" for the push-OFF binary (`PRIVACY-DEVICE-ID-PUSH-OFF-8-DEC.md`). ⚠ The expo-updates client ID must be added to `docs/m5/store-package.md` (Main's file). | in-repo answers: `docs/m5/store-package.md`; manifest in `app.json` |
| 10 | Account deletion | ✅ in the app (Profile → Delete account; Apple revocation path off until configured) and on the web (`/delete-account`). 🔒 The deletion URL goes in Play's form. | `components/DeleteAccount.tsx`; legal links in `lib/legal.ts` |
| 11 | Sign in with Apple | ✅ in the iOS build (`usesAppleSignIn`). 🔒 The production Apple variables and the deletion acceptance with test Apple IDs (CONFIGURATION G9) are Paul's and Main's | earlier project records |
| 12 | Support, privacy, terms links | ✅ `https://matchslot.app/privacy`, `/terms`, `/delete-account` in the app. 🔒 They must be live on the production domain before submission; the production cutover is not done. | `lib/legal.ts` |
| 13 | Age policy | 🔒 Decision recorded earlier (18+ gate in the app: `AgeGate`). The store age rating questionnaires are Paul's. | `components/AgeGate.tsx` |
| 14 | Screenshots | 🔒 Plan exists (store-submission drafts, 7 Dec); captured from the final build on the phones | after device acceptance |
| 15 | TestFlight | 🔒 needs the App Store Connect app record (irreversible step, GO), a production iOS build, and export compliance (answered: `ITSAppUsesNonExemptEncryption = false`) | — |
| 16 | Play closed testing | 🔒 needs the Play app (the first upload fixes the package; GO), the Data safety form (all tracks except internal testing require it), and the closed-testing tester requirement for a new personal account (12 testers for 14 days before production access) | Paul's console |
| 17 | Release-bundle safety | ✅ no credentials, privileged JWT, test-only route or diagnostics panel in a release bundle; EAS upload rules checked | `check-release-excludes.sh` PASS; `noCredentials.test` |
| 18 | Production backend | 🔒 Main's 0123–0135 on live, the legacy door switch, the website deployed: Main's sequence, Paul's authorizations | #369 |

**Shortest path to TestFlight and Play internal testing** (each step is Paul's go):
1. Main's live migration sequence.
2. Candidate 7 cut.
3. Production builds (EAS).
4. App Store Connect app record (GO) and Play app (GO).
5. Privacy answers (decision 9).
6. Upload to TestFlight and Play internal testing.

Device acceptance on the staging build comes first (`DEVICE-SESSIONS-CORE-080.md`).
