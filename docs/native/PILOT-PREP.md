# Native: commercial pilot preparation (Aux, 7 Dec, afternoon)

Test levels:
- **U** unit / component (jest).
- **D** local database (real screens or the app's own calls, the real local Postgres/PostgREST; payment journeys also run the website's own payment engine).
- **P** device: not run here; no emulator or phone is available.

Nothing here was run on staging.

## §1 Availability (#342): implemented, verified D

Club page on `club_slots`; Courts list on `club_day_summary` (paged, all pages, joined by club id); cards drawn 50 at a time. Fallbacks for older servers are kept and tested.

Measured (D, test renderer, not a device). Courts → club → back → club:

| clubs | before (candidate 5 on 080int) | after (080c3) | after + proposal (080c3x) |
|---|---|---|---|
| 10 | 119 req · 702 kB · 1.18 s | 16 · 36 kB · 1.08 s | 16 · 37 kB · 1.07 s |
| 50 | 119 · 2,748 kB · 2.52 s | 16 · 57 kB · 1.61 s | 16 · 63 kB · 1.97 s |
| 100 | 119 · 5,307 kB · 4.65 s | 17 · 80 kB · 2.03 s | 17 · 93 kB · 1.82 s |
| 500 | 116 · 24,265 kB · 21.2 s | 21 · 267 kB · 3.25 s | 21 · 327 kB · 3.15 s |

Screen alone at 500 clubs: Courts 24.2 MB / 14.8 s / 15,269 elements → 0.24 MB / 2.2 s / 1,481 elements. Club page: 107 requests → 10.

Verified at D (AV-1..AV-4):
- the club page equals `club_day_slots` (3 days × 3 sport filters);
- the Courts card equals the old function;
- a time taken while browsing → the stale tap is refused, with one booking;
- a price change between seeing and booking.

**Defect fixed:** a price change between seeing and booking was silent. The confirmation now shows both amounts.

Component tests (U) cover:
- pages joined once;
- a failed page fails the whole read;
- the 20-page stop;
- older servers;
- the town filter;
- the card with and without `first_starts`.

Account switching during loading is the existing cache-clear on account change (U, `accountIsolation`).

## §2–§3 Payments (#342): verified D

- 18 journeys (`e2e/payments-db`), at 080c3 and 080int, with database records checked in each.
- Negative control: a new key on every tap fails P-08 and P-16.
- Recovery states:
  - confirmed;
  - pending (payment page open);
  - unknown ("Don't pay again", no Pay, no Release);
  - failed (nothing taken, retry allowed);
  - refund due;
  - refunded (fixed).
- The P-UI test shows the payment screen on the real database after a lost answer: no Pay button.
- Not covered:
  - the operating system closing the external payment page itself (device);
  - deep-link return on a phone (device). The return link proves nothing by design; the app always asks the server (U, `appReturn`).

## §4 Club actions (#342): verified D

W-1..W-5:
- a walk-in is invisible to players and removes the time;
- a move: the notice opens the booking, which shows the new court and time;
- a club cancellation: the notice opens the booking, which shows Cancelled with no Cancel button;
- the cutoff changed after booking: the screen shows the deciding value (0127) or the club's value (before 0127), matching the server at both stages;
- history lists the cancelled booking.

Walk-ins have no player account (guest name only), so no staff-made booking appears in a player's list.

## §5 Pilot simulation (#342): implemented, verified D

`e2e/payments-db/pilot-sim.journey.tsx`. Seeded and reusable (`SIM_SEED`, `SIM_DAYS`). Seven invariants are checked after every day. Runs:
- seed 7 × 4 days at 080c3 and 080int;
- seed 42 × 6 days at 080c3.

All invariants held.

## §6 Coaches: verified D (0.8.0); sport filter → next milestone

- Discovery only (approved).
- C-1..C-6:
  - only active coaches approved by a club are listed, at those clubs;
  - declined, removed, pending and inactive coaches never appear, including by direct link;
  - a club's coaches;
  - WhatsApp only from a valid number.
- The website has no coach sport filter either, so a filter is new UI: draft on the next-milestone branch.

## §7 First-time player: review (U/D), device walkthrough pending

Existing tests:
- registration completion (name, age, rules, level, favourite) runs in the simulation (D);
- "Before you book" asks only for what is missing (U `reserveDetails`);
- the notification question comes at the first booking, not at launch (U);
- Support and Report are present (U `routeAudit`).

No compulsory onboarding screen exists, and none was added. Reading the screens for a first-time player is a device task: device session X, `DEVICE-ACCEPTANCE.md`.

## §8 Lebanon formats: verified U

`lebanonFormats.test.ts` (27 tests) and the whole unit suite pass with the phone set to UTC, Stockholm, Beirut and Los Angeles. Covered:
- Beirut's midnight clock changes;
- day roll-over at Beirut midnight;
- USD;
- Lebanese and international numbers;
- WhatsApp with Arabic text;
- Arabic names (no script restriction).

**Defect fixed:** Arabic-Indic digits (٠٣ ١٢٣ ٤٥٦) were refused as a phone number. Fixed in the shared helper, in both copies (app and website).

## §9 International architecture: proposal (no code; nothing activated)

| Assumption | Where | Defective in Lebanon? | Future shape |
|---|---|---|---|
| Timezone | per club (`clubs.timezone`); app `BEIRUT` constant only as a fallback before a club is read | no | already per club |
| Currency | USD everywhere (`money()`, price columns `_usd`) | no | `clubs.currency` + amounts in minor units; `money(amount, currency)`; the payment provider per currency |
| Phone | Lebanese local forms → +961; others need + | no (Arabic digits fixed) | default country per club or device region |
| Date format | English, "EEE d MMM" | no | `Intl.DateTimeFormat` with the app language |
| Address / areas | governorates, districts, towns of Lebanon (`areas`) | no | areas per country (country code on governorates) |
| Sport names | admin catalogue (`sports.name_en`, `name_ar`) | no | already per language in the data |
| Language | English UI; Arabic and French user text displays as typed | no | string table (i18n keys) when approved; RTL layout pass |
| Payment provider | one provider per deployment (`app.payment_provider`) | no | per club or per country, when a second one exists |

## §10 Interruptions: existing coverage (U/D); device-only parts listed

| Flow | Background / termination | Network | Expired sign-in | Account switch | Hours / next day |
|---|---|---|---|---|---|
| Sign-in | auth recovery (U, 3 files) | U | U | U | session refresh (U) |
| Profile edit | — | U | U | U (`reserveDetails`) | — |
| Booking | token kept, re-read (U, D lifecycle) | D lost answer | U | D (booking lifecycle) | date strip rolls at midnight (U) |
| Payment | P-11 killed (D) | P-08 lost answer (D) | U | P-16 (D) | hold expiry P-09 (D) |
| Game creation | lost answer → check (U `postGame`) | U | U | U | — |
| Join | uncertain → re-read (U) | D (L-2, L-3) | U | U | past game L-4 (D) |
| Message | offline queue (D `messaging-offline`) | D | U (`chatSessionEnded`) | U | — |
| Photo upload | lost answer (U `photoLifecycle`) | U | U | U | — |
| Notification choices | — | offline state (U) | U | U | — |
| Account deletion | U (`accountClosing`) | U | reauth required (server) | U | — |

Background and termination on a real OS (the app killed by Android or iOS) are device-only: device session S.

## §11 Security: verified D, with a database-level negative control

S-1 (another player's booking) and S-2 (a game's chat from outside) pass at 080c3 and **fail on the local control stage** `control-ownership`, where ownership is deliberately broken.

Existing coverage:
- foreign payment (P-16, D);
- removed player's chat (CH-2, D);
- deep links (U);
- previous-account cache (U);
- delayed responses after a switch (U, isolation framework);
- photo visibility (U).

## §12 Dependencies and native configuration: reviewed

- `npm audit --omit=dev`: 22 moderate, 0 high, 0 critical, all build tooling (unchanged; `DEPENDENCIES.md`).
- No upgrade; no new dependency (no native one).
- Android requests coarse location only: fine location is listed but blocked, and blocking wins.
- No iOS background modes.
- Privacy manifest present.
- The production bundle excludes test tools (release-bundle check PASS).

## §13 Accessibility and visual: existing audits pass (D)

- The a11y journeys (13 screens + report sheet) are in the 88/88 run.
- New UI in this round has role, label and target size:
  - the "Show N more clubs" button: 48 dp, labelled;
  - "More times" / "+N more": labelled;
  - the price-change note: `alert`.
- Small screens, large text and the keyboard need a device: device sessions A and C.

## §14 Profile photos: verified U (existing)

- Every server answer (401/403/409/413/415/422/429/500/503), a lost answer, an account switch, rules and removal are covered (`photoLifecycle`, `playerPhoto`).
- Photos are read as bytes through `player_photo` for each version, so there is no URL to expire; removed, blocked or closed → initials.
- No screening call, no activation.

## §15 Benchmark: the perf harness (`e2e/perf`), D

- Screens: Home, Courts, club page, Bookings, Games, game, chat, Activity, Notifications, Messages, Profile, Coaches.
- Plus a navigation journey and account switches.
- Measured per screen: requests, kB, usable and idle times, elements, cache size, timers and channels left after leaving.
- `PERF_SET` runs a subset.
- Numbers are from the jest renderer (component and database level), not a device.

## §16 Developer-assisted device acceptance: prepared

- `DEVICE-ACCEPTANCE.md` (L1/L2/L3 with a starting state, actions and expected results).
- Starting states can come from the synthetic seeds here, through a separately authorised staging fixture procedure (not run; staging untouched).

## §17 Store package: no new store-visible feature in this round

- The listings in the project doc already advertise only what 0.8.0 has.
- Payment in the app stays off in distributed builds (`EXPO_PUBLIC_FEE_PAYMENTS` unset).
- The DeviceID declaration is corrected to "linked" (#320).
- Nothing submitted.
