# Android and iOS columns of the master feature register (Aux, 13 Dec; updated 13 Dec evening for p11)

Answers Main's `docs/release/MASTER-FEATURE-REGISTER.md` (#459): the app columns, confirmed or corrected, with Paul's
stage words.

**Stages.** These are cumulative: a stage counts only when every earlier one is done.
1. **developed**: the code exists on a branch.
2. **integrated**: it is in the current successor `aux/090-p10-wip`.
3. **built**: it is in a native build.
4. **installed**: that build is on Paul's phone.
5. **configured**: outside settings, keys and content are in place.
6. **tested**: Paul passed it on that phone.
7. **activated**: switched on for users.
8. **operational**: used by real people.

**Builds on the phones today.**
- Android (Galaxy A17) and iPhone 11 both run the 0.8.0 candidate 9 staging builds.
- 0.9.0 is not built.
- A dagger (†) marks a physical test from an earlier session on older code of the same feature.
- No feature is operational: there are no public apps.

## Corrections to Main's app columns

| Row | Main wrote | Correction | Why (evidence) |
|---|---|---|---|
| P9 club logos and photos | "shows them" | Club **cover photo and gallery**: shown. Club **logo**: the app shows it **nowhere** | `lib/clubInfo.ts` reads `cover_url` and `club_media`; no screen renders `kind = "logo"`. It is a gap, not a defect. Adding it to the club header and the Courts list is a JS-only change, proposed in the visual scope (V-9), not done |
| P19 push | DD | 0.8.0: built, installed, **not configured** (no Firebase or APNs credentials in the staging project), not activated. The push code is in 0.9.0 p10 too, still off | `EXPO_PUBLIC_PUSH` unset; `pushOff.test.tsx` |
| P20 icon badges | DV/DD | Developed and integrated; **built and installed only as part of push, and dormant**. They need push for the server's count. Paul's 13 Dec decision: **a pilot requirement** | `lib/push/tray.ts`. Explanation card integrated in p10 |
| P21 profile picture | DD | Upload and display built and installed in 0.8.0. **Uploads paused** server-side. Display in 0.9.0: players list, join requests, chat only | `components/Avatar.tsx`, `avatarPlaces.test` |
| P22 coach discovery | OP | Built, installed. **Not physically tested end to end** on either phone. Detail below | §2 |
| P26 sign out this device / everywhere | "branch to check" | **Integrated** (content present). The branch `signout-this-device` adds nothing missing | `lib/signOut.ts`: `signOutThisDevice` (`scope: "local"`) and "Sign out of all devices". All 23 touched files exist in p10 |
| P7 club map | DV | Developed and integrated in p10. Not built. Android needs a Maps key (list-only until then). Kept conditional on MAP-9–14 | `components/ClubMap.tsx`, `MAP-FREE-090.md` |
| S1–S7 0.9.0 club workspace | DV | **Integrated** in p10 on the reviewed backend `983b821b`. Not built | p10 attestation `393d0c55` |
| C1–C3 coach profile, listing, availability | NS | Confirmed: **not in the app, by design**. Coaches create and edit on the website only | §2 |

## Register by row (app-facing rows only)

| # | Feature | Android | iOS | Remaining step |
|---|---|---|---|---|
| P1 | E-mail code sign-in | tested† | tested† | — |
| P2 | Google sign-in | tested† | tested† | — |
| P3 | Apple sign-in and revocation | n/a | tested (3 Dec)† | live path (Main) |
| P4 | Profile, level, sports | tested† | tested† | — |
| P6 | Discovery, areas, Nearby, favourites | tested† | tested† | — |
| P7 | Club map (MapLibre with OpenFreeMap tiles: free, no key) | integrated | integrated | **kept for the pilot (Paul, 13 Dec)**; native build; MAP rows in session 12 |
| P8 | Club page | tested† | tested† | — |
| P9 | Cover and gallery / logo | installed / **integrated in p11** (`aux/090-club-logos`) | installed / integrated in p11 | real content at onboarding; Paul approves the screenshots |
| P10 | Availability and booking | installed; D1, D3, D4 pending | installed; D1, D3, D4 pending | device sessions 1–2 |
| P11–P13 | Confirmation, cancellation, My bookings | tested† | tested† | — |
| P15 | Online fee payment | installed, disabled | installed, disabled | after pilot |
| P16–P18 | Games, chat, Bell | tested† | tested† | — |
| P19 | Push | installed, not configured | installed, not configured | **in the pilot scope (Paul, 13 Dec)**: X1–X11 of `PUSH-ACTIVATION-SEQUENCE-090.md` before the build; Main's channel and schedule fixes |
| P20 | Icon badges | installed (dormant) | installed (dormant) | with push; a pilot requirement (Samsung: number only while notifications are in the tray) |
| P21 | Profile picture | installed, uploads paused | installed, uploads paused | **uploads stay paused for the pilot (Paul, 13 Dec)**; initials shown |
| P22 | Coach discovery, WhatsApp | installed; journeys 10/10 on #461 (suspended, closing, blocked hidden) | same | device sitting 3 |
| P23 | Report, block | tested† | tested† | — |
| P24 | Message filter | not developed in the app | not developed | product decision |
| P25 | Account deletion | tested† | tested† | — |
| P26 | Sign out this device / all | tested† | tested† | — |
| C5 | Report a coach | installed | installed | session 9 |
| S1 | 0.8.0 desk (partial) | installed† | installed† | — |
| S2–S7 | 0.9.0 club workspace | integrated | integrated | freeze, build, sessions 4–8 |
| S9 | Coach approval at a club | not in the app (website) | not in the app | — |
| — | Fixture-only fault switch (staging) | integrated (staging builds only) | integrated (staging builds only) | session 3 |
| — | Notification explanation card | integrated | integrated | wording review (Paul) |
| — | Android notification icon | C recommended, not chosen | n/a | Paul's choice (X1) |
| — | Direction A (visual) | integrated in p11, pending screenshot approval | same | Paul approves |
| — | Arabic interface / RTL | **not developed** (English only). An Arabic-language phone mirrors the layout today (Android) | not mirrored (no Arabic localization declared) | Paul: D8; recommended LTR lock in the 0.9.0 build |
| — | Dark mode | not supported; the app stays light (`userInterfaceStyle: light`) | same | none for 0.9.0 |

## 1. Inactive branches (identified, not revived)

| Branch | Finding | Classification |
|---|---|---|
| `app/single-indicator` (5 Dec, 49 commits, 28 unique patches) | Contained in every `app/080-*` branch. Its content (one indicator, server unread count) evolved into 0.8.0 | **integrated another way** |
| `signout-this-device` (27 Nov, 10 commits) | All 23 files present in p10; "Sign out of all devices" and local sign-out are in `lib/signOut.ts` | **integrated another way** |
| `aux/090-nomap` | The no-map alternative to the club map | kept as a fallback for Paul's decision |
| `store/moderation-filter-draft` | Server draft only; nothing in the app | Main's row P24 |

## 2. Coach functionality on mobile (Main's audit confirmed)

| Check | App behaviour | Evidence |
|---|---|---|
| Home → Find a coach | Home tile "Find a coach" opens `/coaches` | `app/(tabs)/index.tsx`; coaches.test |
| Through a club | the club page shows "N coaches" when the club has some and opens `/coaches?club=` | ClubCoachesLink tests |
| Directory and profile | `coaches_directory`, `coach_card`, `coach_availability`. **RPCs only**: the app never reads the `coaches` table directly, so gap C-2 is not reachable from the app | `lib/coaches.ts` |
| Several clubs | a club chooser on the profile; each club's week read separately | test "several clubs" |
| Weekly availability and exceptions | the next 7 days from `coach_availability` (weekly windows and exceptions merged by the server), empty days kept | `weekRows` tests |
| WhatsApp | `wa.me` with a prefilled line naming the club and signed with the player's name; failure to open says so | 4 tests |
| Missing phone | the button is replaced by "This coach hasn't added a WhatsApp number" | test "no usable number" |
| Hidden clubs | not listed (server filters visibility in all three RPCs) | Main's audit |
| Suspended or blocked coach | **still listed today (C-1, C-3, server)**. The app needs no change: it shows what the RPCs return. After Main's fix the coach disappears at the next read | to verify on Main's new revision |
| Sign-in | signed out: a sign-in prompt and no call | 2 tests |
| Loading, offline, error | loading; offline says so and loads on reconnect; error with Try again; "Coach not found" | 5 tests |
| WhatsApp button at device size and large text | The footer stops above the navigation bar or home indicator (the root layout pads every stacked screen). Defect found: the scroll area used a fixed 120 pt, so at large text, or when the "couldn't open WhatsApp" line shows, the last rows and "Report this coach" could sit under the footer. **Fixed** (`aux/090-fixture-fault` bbe1460f, merged in p10): the padding follows the footer's measured height. New test | coaches.test (25/25) |
| Coach editing | **website only, documented**. The app has no coach editor and makes no coach writes | — |
| Coach booking or payments | not present, not introduced | — |
