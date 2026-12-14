# 0.9.0 successor proposal p12 (Aux, 13–14 Dec night): DO NOT MERGE

**Status:** proposal only. It awaits Paul's acceptance of the implemented screens and an independent review. Nothing has
been done beyond the branch itself:
- nothing frozen, merged, built, published or submitted;
- nothing migrated, deployed or activated;
- push off;
- photo uploads off;
- no credential touched.

**Preserved and unchanged:**
- P11: #462, `cand/090-app-p11`, tested code `8ed86be5`, documents `d7a7ed92`;
- `aux/090-push-approved` `6a546e26`;
- `aux/090-arabic-ltr` `385a649a`;
- Direction A `aux/090-direction-a` `fcae7f57`, superseded by A+ and not used;
- `aux/090-visual-lab` (never to merge);
- p9 #456, p8 #454, `build/080-c9`.

## 1. Exact commits

| Item | Commit |
|---|---|
| **p12 code head (qualified)** | **`fa0759b7`** on `aux/090-a-plus` / `cand/090-app-p12`. The app's files are identical at `de401b0a`; `fa0759b7` changes only the layout-check script. Commits after it are documents only |
| Base | P11 `d7a7ed92` (code `8ed86be5`) |
| Approved notification changes | `aux/090-push-approved` `6a546e26`, merged at `8a51dbb0` |
| Arabic left-to-right correction | `aux/090-arabic-ltr` `385a649a`, merged at `d5ac02a4` |
| Backend | Main's **#467 `club/090-c9` `852f69d32b025003bf696f17248fbe9030c7e428`**, merged at `577e4707`. Main's #464 / #469 preparation trees and #466 (B2) are **not** in the app candidate |
| Schema | **`ae0d9b0491245be5e59a8613edd449c6`**, reproduced by Aux from a clean 0135 build plus the 14 drafts applied one by one (`psql -1`) |
| Native contract | 1.1.0, PASS against that database: 82 operations, 83 signatures (sha `852f69d3`, PR 467) |
| Visual specification | Main's `design/090-a-plus` `6e0600f8`, `SHARED-VISUAL-SPEC-090.md` (A+ revision 2 and the six-point amendment, approved by Paul on 13 Dec) |

## 2. What changed since P11

### A+ implementation (app), following the shared specification

| Spec | App |
|---|---|
| §1 colours | `lib/theme.ts`: bg `#F0F3F2`, surface white, surface2, ink `#141E19`, ink2 `#4B5752`, ink3 `#626E69`, disabled, line `#E1E7E4`, line2, emerald `#063D30` and its tints, notification red `#D9252A` (red text only on white), brand red `#FF0000` only for the slogan's separators, ok/warn/err pairs |
| Amendment 2 (card edge) | every card is hairline + soft shadow (`elevation.card`); the ticket and sheets use `elevation.floating`. A test refuses a card style that draws the hairline without the shadow |
| §2 type | headings and titles 600 (only "MatchSlot" and badge numbers are Bold); 12 px floor (badges 11 Bold); the tab labels are 12 |
| §3 radii | chip 10 · button/input 14 · tile 16 · slot 12 · card 18 · sheet 20 · status pill 7 |
| §4 icons | Phosphor 2.1 via `phosphor-react-native` 3.0.6 (MIT, pure JavaScript on the existing react-native-svg), one icon per meaning (Courts = court-basketball, coach = chalkboard-teacher, flag = report…); fill weight for the selected tab and favourite; nothing mirrored |
| §5 navigation | five signed-in tabs unchanged; active = filled emerald icon + emerald 600 label, **no red bar** (also in the club workspace's own tabs) |
| §5 header | Home lockup: emblem 64, MatchSlot 24 Bold, FIND • BOOK • PLAY 12 px / 0.18 em with #FF0000 separators; the lockup keeps its size at every text size (artwork); bell and messages 44 px with red numeric badges |
| §5 ticket | emerald stub (weekday, day, month) with notches, white body: the time range (600), club, logo, sport and Confirmed pills; the booking's own rows below. Used on the confirmation, Home's next booking and pay screen |
| §5 slots / date strip | white tile with a tint border, time and price; not free = dashed edge, struck through, "Not free"; selected emerald; chosen day emerald, red dot under today |
| §5 status / report | status pills with icon and words; Report game / Report coach: a flag button in the header **and** a full row with the reasons |
| §5 avatars | initials on the emerald tint while uploads are off; club logos with initials fallback |
| §6 prices | words only: at a pay-at-the-club club the button reads "Reserve: you pay at the club" and the footnote "Confirmed straight away · nothing is paid through the app · free cancellation until N h before". The quote, prices and every money rule are unchanged |
| Screens | Home: date, greeting, three actions (Book a court, Find a game, Find a coach), the free-today line, areas and the next-booking ticket. Light cards replace the four dark heroes: game summary, club information, profile account and guest games. Chat: mine on emerald |

### Other changes

- **Profile photos.** In scope, uploads **off**. The `EXPO_PUBLIC_PHOTO_UPLOADS` switch:
  - is refused by the build guard and the update guard unless `release/requirements.json` approves `photos`, and it does not;
  - is checked by release-excludes;
  - when off, the sheet says the website's words, "Profile photos are not available yet.";
  - when off, there is no camera mark or picker, and removing one's own photo stays possible.

  The upload path itself stays qualified, with its tests run with the switch on.
- **Notification card.** It stays below the booking details, with the approved wording and voluntary behaviour (E6).
- **Re-attestation.** On #467, as listed in §1.

### Preserved, checked

| What | How it was checked |
|---|---|
| MapLibre/OpenFreeMap map, List/Map, sport filter, Near me, list fallback | `courtsMap` and `clubMap` tests pass (in the 3797). The map architecture is unchanged |
| Club logos | The logo tests pass |
| Five tabs, original branding, launcher icon | Tests pass |
| Player and club staff features, and every booking, money, security and privacy safeguard | Full qualification (§3) |
| The four lost-response files | `verify-lost-response-files.sh` at `fa0759b7`: **UNCHANGED**, so the 13 Dec acceptance carries over |

### Tests changed because the approved specification changed them

Each change below follows Paul's approval of A+ revision 2 and the amendment. No safety assertion was weakened.

| Test | Was | Now |
|---|---|---|
| `brandIdentity` | ground `#F7F8F5`; hairline ≥ 1.25:1 to the page; `redInk` on the page ≥ 4.5 | Amendment 1–3 values. Every card style must carry the shadow. Red text is on white only, and the one red text style is pinned. Titles are 600. Only the lockup may fix its text size |
| `Ticket`, `largeText` F7, `ticketSeparator` (removed) | 5 Dec band with one red line | The A+ stub and notches, with no red on the ticket. The time is still ONE text (no baseline row), wraps at the dash and is never cut. The full label for screen readers stays |
| `homeRedesign`, `homeActivityBell` | emblem 72, slogan scale 1.3, stacked at large text | 64/24/12 at a fixed size, stacked only below 340 pt |
| `buildGuard`, `releaseRequirements090` | five forbidden switches; contract PR ≤ 441 | Adds `EXPO_PUBLIC_PHOTO_UPLOADS`; contract #467 |
| booking-screen harnesses (7 files) | mocked React Query without `useQuery` | Answer the ticket's logo read with "pending" (initials) |
| `unverifiedRecovery` | `/Court 2/` unique | Unique again after the final ticket rows |
| layout `check-ticket.mjs` | start, end and red separator geometry | The A+ time range is whole and clear of the stub and logo at 375 to 430 pt, ×1.3 and ×1.6 |
| emulator flows | "Reserve court" | "Reserve: you pay at the club" |

## 3. Full qualification on `de401b0a` / `fa0759b7` (13–14 Dec)

| Suite | Result |
|---|---|
| club090 database matrix | **57 of 57 suites passed** (see the two notes below) |
| Core database suite with the drafts | OK (SUITE OK) |
| Website browser journeys (with controls) | PASS |
| Website vitest / tsc | 199 files, **2418 passed, 1 skipped** (the GitHub-only Chrome check) / clean |
| Server push-channel test (PQ-26: it reads the app's `ANDROID_CHANNELS`) | 18 of 18 |
| Native contract | PASS, 82 operations / 83 signatures |
| Native club journeys | **210 PASS, 0 FAIL** |
| Player journeys, 090m | **166 passed, 0 failed, 6 skipped**: the same six as P11, explained in CANDIDATE-090-P11 §1 |
| Recovery journeys, 090m (`recovery-run.sh`) | 5 of 5 with the door allowed, 5 of 5 with it refused |
| Revocation journey | **11 of 11** |
| Lost-answer gate | 15 of 15, 6 controls caught |
| Fault-gate controls | 6 of 6 caught |
| Aux adversarial controls | 9 of 9 caught |
| Main's controls runner | **72 of 72 caught**, 0 not applied |
| DB compatibility at 0135 and 090m | 0 FAIL |
| CI `checks` job, step by step | PASS: typecheck, **jest 3797 / 3797**, staging-cleanup, check-shared, legal pages, store artwork, Firebase, release manifest, release checks, API origin, native config, release excludes, brand exports, bundle |
| Layout checks | PASS |
| Native fingerprints | staging `8bc51445`, pilot `76f56534` |

**Notes on the matrix:**
- `portal.sh` builds the website. The workspace that ran the matrix shares the website packages through a link, which Turbopack does not follow. The suite was run again on the same commit in a workspace with its own packages: **PASS**. This is a workspace setup issue, not a code issue.
- Main's `test.sh` failed **M7, M7c and M12e** when it ran at 23:5x Beirut time. Run again at 00:05: 63 of 63 pass. It depends on the time of day near midnight. The database is unchanged from Main's qualified #467. This is reported to Main and is not app code.

The native fingerprints changed from P11 (`6d61fa16` and `8fd44ee0`). 0.9.0 needs new native builds anyway (MapLibre, runtime 0.9.0), so nothing new is required.

## 4. Visual acceptance

The screenshots are at https://claude.ai/artifact/Y6ahYLwbUpfqiaFwcczEXH (29 screens). They are a web render of the app's code
(Expo web export, Chrome, 414 × 896), **not** native device screenshots. Three things show only on a phone:
- the map tiles (the web version draws a labelled schematic);
- exact large-text sizes (approximated at ×1.35);
- the notification card (push builds only; its place is fixed by test E6).

## 5. Points for Main and Paul

1. **Hairline.** `#E1E7E4` + shadow is adopted as proposed. No device comparison has been made yet; the A17 sitting will show it.
2. **Club workspace header.** It stays dark emerald, as the staff-mode marker; its tabs follow A+. Say if the website's staff pages differ.
3. **Booking review.** The prototype's separate "Review booking" screen is **not** introduced, because it would be a new workflow. The in-page panel takes the shared wording (§6).
4. **"Not free".** The slot word stays "Not free" (the prototype says "Booked"), because availability cannot tell a booking from a closure.
5. **Greeting.** "Good morning / afternoon / evening" without a first name, so Home makes no extra read.

## 6. Rollback

P11 (`cand/090-app-p11` `8ed86be5`) is intact and qualified. The p12 branch can be dropped without effect.
