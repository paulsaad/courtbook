# 0.9.0 App Store and Google Play readiness (Aux, 12 Dec; nothing submitted or published)

Base documents (still valid unless changed below): `STORE-READINESS-CHECKLIST-8-DEC.md` (0.8.0, 18 items),
`docs/m5/store-package.md` (URLs, privacy answers, age, reviewer access), `PRIVACY-DECLARATIONS-080-CORE-8-DEC.md`.

## 1. What 0.9.0 changes for the stores

| Area | 0.9.0 change | Store consequence | Status |
|---|---|---|---|
| Native libraries | MapLibre React Native 11.5.2 (map) | **Apple:** MapLibre's own privacy manifest must ship in the app. Checked on the first iOS build (`BUILD-PROCEDURE-090.md` §5); if absent, the app's manifest declares its required-reason APIs. **Google:** none (no Google SDK; no Play Services location) | 🔒 first iOS build |
| Network to a third party | The map's images come from OpenFreeMap. The app sends no account or position; the area on screen is visible to it (zoom-14 tiles, about 2 km) | **L-MAP1 (legal):** whether Apple "data collected" or Play "shared approximate location" must be declared, given that no SDK of OpenFreeMap's collects data. Until answered: no change proposed to either form | 🔒 legal |
| Location permission text (iOS) | "…When using the map, the map provider receives information about the area displayed." | Matches the privacy page. Without the map (`aux/090-p8-nomap`) the 0.8.0 text returns | ✅ |
| Permissions | unchanged from 0.8.0. Android coarse location only (MapLibre's fine location **blocked**); no camera, microphone or media | none | ✅ `check-native-config` PASS |
| Club workspace | Staff and owners of a club use the same app (calendar, walk-ins, drawer, reports) after an owner invites them | **Reviewer access** must show it, or the notes must explain that it needs a club invitation: a reviewer account with a demo-club staff role on the **live** demo club (Main), or "not reviewable without a club" in the notes. Apple rejects hidden features, so a role on the demo club is preferred | 🔒 decision (Paul) and Main |
| Push and icon badge | not active in 0.9.0 unless separately authorized (`PUSH-QUALIFICATION-090.md`) | If activated: Android `POST_NOTIFICATIONS` and the iOS push entitlement come with the build; the privacy answers add the push token (already drafted for 0.8.0, §2a of the store package) | 🔒 push decision |
| Payments | no online payment (pay at the club; "Online payment not available" for fee clubs) | The description must not mention in-app payment | ✅ wording audited (WS4) |
| Legal links | `https://matchslot.app/privacy`, `/terms`, `/delete-account` | Must be live on the production domain before submission; the privacy page includes the map items (#444) once legal clears L-MAP2 | 🔒 production website |

## 2. Listing text (draft for Paul's approval; replaces the CourtBook draft)

- **Name:** MatchSlot
- **Subtitle (Apple, 30):** Book courts. Find players.
- **Short description (Google, 80):** Book padel and tennis courts in Lebanon and find players for your game.
- **Promotional text (Apple, 170):** See which courts are free near you, book in seconds, and find players at your level for your next game.
- **Keywords (Apple, 100):** padel,tennis,court,booking,club,players,game,sports,Lebanon,Tripoli,Batroun,map
- **Description (both, ≤ 4000):**

> MatchSlot is the simple way to play padel and tennis in Lebanon.
>
> Book a court: see which courts are free, on a list or on a map, pick a time and book. You pay the club at the desk.
> Cancel from the app before your booking starts; the club's cancellation rule is shown before you confirm.
>
> Find a game: post a game for your level, or join one near you. Players in the game can chat to organise it.
>
> Know your club: opening hours, courts, prices, directions, and how to contact the club.
>
> For clubs: owners and their staff run the day from the same app, with the calendar, walk-in bookings, arrivals,
> the cash drawer and daily reports, each person with the permissions their role allows.
>
> Safe by design: MatchSlot is for adults (18+). Community rules apply to every chat. You can report a message, a game
> or a player, and block anyone.
>
> You can delete your account at any time from your profile.
>
> Map data © OpenStreetMap contributors, © OpenMapTiles, OpenFreeMap.

Without the map (if MAP-1–16 fail): remove "on a list or on a map," "map" from the keywords, and the last line.

## 3. Screenshots (to capture from the final build on the phones; none taken from the web)

| # | Screen | Account | Notes |
|---|---|---|---|
| 1 | Courts, List, today | player | free times visible |
| 2 | Courts, Map, Tripoli | player | only if the map is in the release |
| 3 | Club page with times and Reserve | player | Device Desk Club or the live demo club |
| 4 | Booking confirmed | player | no personal data of real people |
| 5 | Find a game | player | |
| 6 | Game chat | player | synthetic names only |
| 7 | Desk calendar | staff (demo club) | synthetic customers only |
| 8 | Daily report | owner (demo club) | synthetic amounts |

Sizes and devices: as in the store package §7 (Apple 6.9" and 6.5" sets; Google phone screenshots). Captured from
store builds, not staging (staging shows "MatchSlot Staging").

## 4. OTA compatibility and rollback

- **Runtime 0.9.0** (policy `appVersion`). Updates reach only 0.9.0 builds on their own channel.
  - Staging updates: Mobile update workflow, app `staging`, guarded by `ota-guard.mjs` (build guard on the update's environment, runtime and release checks, numbered backend).
  - Live updates: only from `main`.
- **Rollback:** `rollback-to-built-in` (that channel and runtime); `rollback-to-previous` with a group id on the same channel.
- **Map switched off by update:** `aux/090-p8-map-off` has p8's fingerprints, so it can ship as an update to p8 builds (`BUILD-PROCEDURE-090.md` §6).

## 5. Native or store-level blockers (none is code)

1. **L-MAP1–3** (legal): declarations, notice and transfers, terms and continuity.
2. MapLibre privacy manifest present in the iOS build (first build).
3. Reviewer access for the club workspace (Paul and Main).
4. Production: legal pages live on matchslot.app; the live database at the release stage; production builds (EAS production profile, Play app record and App Store Connect record: irreversible, Paul).
5. Push and icon badge: their own activation decision (not a store blocker if push stays off).
