# 0.9.0 App Store and Google Play release package (Aux, 13 Dec; for review, NOT submitted)

Status labels:
- **READY**: text exists and is consistent with the app.
- **PAUL**: Paul approves or decides.
- **LAWYER**: legal review required.
- **BLOCKED**: needs something outside the code first.

Nothing here was submitted, uploaded or created on a real database. Legal URLs are **not** invented: the planned paths are
listed and must be live first.

| Item | Content | Status |
|---|---|---|
| App name | **MatchSlot** (live `app.json`; bundle/package `app.matchslot.mobile`) | READY |
| Subtitle (Apple, 30) | "Book courts. Find players." | PAUL |
| Short description (Google, 80) | "Book padel and tennis courts in Lebanon and find players for your game." | PAUL |
| Full description | `STORE-READINESS-090.md` §2 (map lines removed if the map is off) | PAUL |
| Release notes (first store release) | "First release of MatchSlot: book padel and tennis courts at clubs in North Lebanon, pay at the club, find players for your game, and chat with them. Club staff can run their day from the same app." | PAUL |
| Support contact | `support@matchslot.app` (used in the sign-in emails; works only after DNS step E1, `docs/rebrand/README.md`) and a support page (Apple requires a URL) | **BLOCKED** (E1) / PAUL (support page) |
| Privacy policy URL | planned `https://matchslot.app/privacy` | **LAWYER + BLOCKED** (must be live on the production domain) |
| Terms URL | planned `https://matchslot.app/terms` | **LAWYER + BLOCKED** |
| Account deletion | In the app: Profile → Delete my account (also from the age gate). On the web: planned `https://matchslot.app/delete-account` (Google requires a web URL) | in app READY; URL **BLOCKED** |
| Reviewer instructions | Below, §1 | PAUL |
| Player reviewer account | Below, §2 | **BLOCKED** (not created; never on a real database from here) |
| Club workspace reviewer account | Below, §2 | **BLOCKED** (needs a demo club on live, owner-approved) |
| Screenshots | §3: from the final release build on the phones, never the web | after builds |
| Notification permission text | Android: the system's own question (no app text). iOS: the system's own text. App context sentence proposed (`PUSH-QUALIFICATION-090.md` §6) | PAUL (proposal); push OFF in 0.9.0 unless authorized |
| Location permission text (iOS, as built) | "Allow MatchSlot to use your approximate location to find nearby clubs. MatchSlot does not store your coordinates or send them to its servers. When using the map, the map provider receives information about the area displayed." | READY / LAWYER (wording vs policy) |
| Android permissions | Coarse location only. Blocked in the manifest: fine and background location, camera, microphone, media, storage, overlay | READY |
| Map provider disclosure | Map images from **OpenFreeMap** (no account, no key, no cost). The phone asks it for the map area on screen: it sees the phone's IP address and the area, never the account or the position. Credits "© OpenStreetMap contributors · © OpenMapTiles · OpenFreeMap" under the map | READY / **LAWYER** (privacy policy must name it) |
| Data safety (Google) | 0.8.0 answers (`PRIVACY-DECLARATIONS-080-CORE-8-DEC.md` §3) plus the map: requests to OpenFreeMap carry the IP address and viewed area for app functionality, not stored by MatchSlot | **LAWYER** (whether the tile request counts as "shared") |
| App Privacy (Apple) | 0.8.0 answers (§2 of the same file); the map adds no collection by MatchSlot. MapLibre's own privacy manifest is checked in the first .ipa (`BUILD-PROCEDURE-090.md` §5) | READY / check at build |
| Age rating | 18+ (age confirmation enforced in the database) | PAUL |
| In-app payments | None. "Pay at the club"; fee clubs show "Online payment not available" | READY |

## 1. Reviewer instructions (draft)

> MatchSlot books padel and tennis courts at partner clubs in North Lebanon. Players pay at the club; there is no
> payment in the app.
>
> Sign in: tap **Sign in with a password** under the email form and use the reviewer account below.
>
> Try: Courts → choose a day → choose a club → choose a time → Reserve (the demo club confirms at once). Then Bookings
> → open the booking → Cancel. Games → post a game or join one; open its chat.
>
> Club workspace: sign in with the second account (a receptionist of the demo club). Profile → Club workspace →
> Calendar, walk-in booking, arrivals, Today's money. Staff accounts are created by their club; there is no sign-up for
> clubs in the app.
>
> Delete the account: Profile → Delete my account.
>
> Location is optional (Near me). Notifications are not used in this version.

## 2. Reviewer accounts (requirements only; nothing created)

| Account | Needs | On which database |
|---|---|---|
| Player reviewer | Password sign-in (`docs/m5/reviewer-access.md`), adult and rules confirmed, no real personal data, can book only at the demo club | **live**, created by Paul through the reviewed procedure; Main's privileges check after |
| Club reviewer | Receptionist of a **demo club** (synthetic, clearly labelled, not a partner club), password sign-in, no access to any real club or customer | **live**, created only with the owner role for the demo club approved by Paul |
| Both | Excluded from the club's real reports and from any real customer list; removable without trace in real data | Main's rule |

## 3. Screenshot capture on the phones (after the release builds)

1. Use the **release** build (store profile), signed in with the reviewer accounts on the demo club. Not the staging app:
   its name reads "MatchSlot Staging".
2. iPhone 11: side button + volume up. Apple needs 6.5"/6.7" sizes, so capture on a larger iPhone or use the 5.5" set
   if Apple still accepts it (PAUL: which device).
3. Galaxy A17: power + volume down.
4. The 8 screens in `STORE-READINESS-090.md` §3, light mode, phone text size normal, time 9:41 if possible. No real names,
   numbers or faces.
5. Name the files `<n>-<screen>-<A17|iP>.png`; one folder; Paul reviews before any upload.

## 4. Staging and test material cannot reach a public build (checked 13 Dec)

| Risk | Guard | Evidence |
|---|---|---|
| Staging name/icon/database in a store build | `APP_VARIANT=staging` only on the `staging` profile; the build guard refuses any other combination; the app refuses a variant/project mismatch | `buildGuard.test.ts`, `variant.test.ts` |
| Design preview route | Test builds only (`TEST_BUILD`); a store build sent to Home | `testBuild.test.tsx` |
| Emulator sample screens, push diagnostics, privacy probe | `EXPO_PUBLIC_E2E` only; the build guard refuses it for distributed profiles; OTA guard and (13 Dec) the runner check refuse it for updates | `buildGuard.test.ts` |
| Fault injection, native crash button | `TEST_BUILD` only | `testBuild.test.tsx` |
| Sample club data in the workspace | removed from releases (#401) | desk tests |
| Crash reports | Sentry staging only; scrubbed events (no tokens, no personal fields) | `crash.test.ts` |
