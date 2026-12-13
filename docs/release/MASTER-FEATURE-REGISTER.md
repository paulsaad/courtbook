# MatchSlot master feature register (13 Dec 2026, Main; updated 13 Dec afternoon: coach C-1–C-3, my_clubs, W-1, push/badges as pilot requirements)

**Purpose.** No feature counts as done because its code exists. Each row says how far it has actually got, layer by
layer, and the exact next action. Main owns the database and website; Aux owns Android and iOS. Aux is asked to confirm or
correct the app columns (sent on #456). Rows marked † rest on earlier registers, not on a fresh check today.

## Where things run today (verified facts)

| Place | State |
|---|---|
| **Production database** | migration **0093** (`deployed-stages.txt`) |
| **Production website** | `main` `b3640276` (28 Nov) |
| **Production apps** | none public; no store submission |
| **Staging database** | **0135** (0.8.0 complete on 9 Dec; legacy doors closed, S1) |
| **Staging website** | `62c3fefb` (0.8.0 M1 build, 9 Dec) |
| **Staging apps** | 0.8.0 candidate 9 builds installed on Paul's Android and iPhone; 0.8.0 OTA correction #448 prepared, not published |
| **0.9.0** | backend #458 (`983b821b`); preparation tree #459; app candidate p9 #456 (Aux). Not integrated, not on staging, not built |

## Status vocabulary (one per layer, and an overall status)

- **NS** not started
- **ID** in development
- **DV** developed, not integrated
- **IN** integrated, not deployed
- **DD** deployed but disabled
- **CP** configuration pending
- **PA** physical acceptance pending
- **OP** operational
- **DF** deliberately deferred
- **RS** rejected or superseded
- **n/a** not applicable

Layer columns:
- **DB** database;
- **Web** website;
- **And/iOS** apps;
- **Test** automated evidence;
- **Rev** independent review;
- **Stg** staging deployment;
- **Phys** physical acceptance;
- **Prod** production availability.

## A. Player

| # | Feature (requirement) | DB | Web | And | iOS | Test | Rev | Stg | Phys | Prod | Overall | Next action | Target |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| P1 | Sign in by e-mail code (spec: phone OTP → **RS**, decided 21 Nov) | OP | OP | OP | OP | yes | yes | yes | yes† | yes (website) | **OP** (staging, production web) | — | done |
| P2 | Google sign-in | OP | OP | OP | OP | yes | yes | yes | yes† | web yes | OP | — | done |
| P3 | Apple sign-in + token revocation (0112) | 0112 staging | n/a | n/a | OP | yes | yes | yes | yes (3 Dec)† | **no** (live 0093) | **PA→Prod** | live path to 0112 | pilot |
| P4 | Profile: name, level 1–10, sports | OP | OP | OP | OP | yes | yes | yes | yes† | yes (older form) | OP | — | done |
| P5 | Age 18+ (0080); 13+ proposal | OP / 13+ **DF** | OP | OP | OP | yes | yes | yes | yes† | yes | OP; 13+ DF | 13+ needs a product and legal decision | later |
| P6 | Club discovery: list, areas, Nearby, favourites | OP | OP | OP | OP | yes | yes | yes | yes† | partly (live 0093 lacks some) | OP on staging | live path | pilot |
| P7 | Club map (0.9.0 app) | n/a | **NS** (website has none) | DV | DV | yes (MAP tests) | partly | no | MAP-1–16 pending | no | **DV** | Paul: keep the map in 0.9.0 or ship the no-map branch; website map **not planned** | 0.9.0 (app) |
| P8 | Club page: courts, hours, prices, location, info | OP | OP | OP | OP | yes | yes | yes | yes | yes (older) | OP | — | done |
| P9 | Real club logos and photographs | OP (club_media) | OP (upload by manager/admin) | shows them | shows them | yes | yes | yes | not with real content | no | **CP**: no real club content yet | collect the first club's logo and photos during onboarding | pilot |
| P10 | Availability grid and booking (quote → accept price → reserve, 0130) | OP | OP | OP | OP | yes (race, price, lost answer) | yes | yes | most cases; D1/D3/D4 pending | **no** (live 0093) | **PA** | D1, D3, D4 on phones; live path | pilot |
| P11 | Booking confirmation and notices (0115, 0123) | OP | OP | OP | OP | yes | yes | yes | yes† | no | PA→Prod | live path | pilot |
| P12 | Cancellation with cutoff (0127 snapshot) and wording | OP | OP | OP | OP | yes | yes | yes | yes† | no (older rule live) | PA→Prod | live path | pilot |
| P13 | My bookings | OP | OP | OP | OP | yes | yes | yes | yes | yes (older) | OP | — | done |
| P14 | Credits wallet (spec v0.1) | **RS** | RS | RS | RS | — | — | — | — | — | **RS**: replaced by service fee at desk / online (M12) | — | — |
| P15 | Online payment of the service fee (M12, 0105–0110, 0114, 0132) | DD (staging) | DD | DD | DD | yes | yes | yes, off | no | no | **DD**: off by decision | provider, company, contract; decision L1 for live schema | after pilot |
| P16 | Find players: post, join requests, accept, leave, cancel | OP | OP | OP | OP | yes | yes | yes | yes† | partly (live older) | OP on staging | live path | pilot |
| P17 | Game chat, Messages inbox, read state (0121) | OP | OP | OP | OP | yes | yes | yes | yes (0.7.0)† | no | PA→Prod | live path | pilot |
| P18 | Bell, Activity, realtime (0122) | OP | OP | OP | OP | yes | yes | yes | yes† | no | PA→Prod | live path | pilot |
| P19 | **Push notifications** (0124, 0135) | DD | n/a | DD | DD | yes (P-801 qualified, push-off proven) | yes | yes, off | not done (push off) | no | **DD**: deliberately off | qualification on staging devices (badge counts included), then Paul's separate activation approval | **pilot requirement** (Paul, 13 Dec) |
| P20 | **App icon badges** | n/a | n/a | DV/DD | DV/DD | partly | partly | with push only | no | no | **DD** (depends on push) | qualify with push; activation separately approved | **pilot requirement** (Paul, 13 Dec) |
| P21 | **Single profile picture** (0101, 0111, 0117; route; screening) | DD (staging; uploads paused) | DD | DD | DD | yes (45 + 20 + route mutants) | yes | yes, paused | no | no (live 0093) | **CP**: Google Cloud federation, quotas, cut-off; then calibration and acceptance | see `PROFILE-PHOTO-ACTIVATION-090.md` | decision: pilot or 0.9.1 |
| P22 | Coach discovery and WhatsApp contact | OP | OP | OP | OP | yes | yes | yes | not done end to end | no | **DV**: C-1, C-2, C-3 fixed in 0153 (#461 `879f8ae5`; coach_visibility 56/56 + 4 controls); W-1 WhatsApp button above the tab bar (#460, journey 187/187) | staging promotion; acceptance scenario on phones; Aux: native coach screen check | pilot |
| P23 | Report content, block, moderation (R3) | OP | OP | OP | OP | yes | yes | yes | partly† | no | PA→Prod | live path | pilot |
| P24 | Message filter (R3 draft, `store/moderation-filter-draft`) | **DV** (draft, 30 Nov) | — | — | — | local check | no | no | no | no | **DV, inactive branch** | decide: revive for store submission or reject | store launch |
| P25 | Account deletion, one confirmation (0079, 0086) + worker | OP | OP | OP | OP | yes | yes | yes (worker active since 24 Nov) | yes† | 0086–0092 live | OP | — | done |
| P26 | Sign out of this device / everywhere | OP | OP | OP | OP | yes | yes | yes | yes† | ? | OP on staging; branch `signout-this-device` has 10 commits not in int, **to check** | check its content against int (`git cherry`) | — |
| P27 | WhatsApp/SMS booking confirmation (spec) | n/a | wa.me links where used | same | same | — | — | — | — | — | **RS** for SMS (spec phase 2 never chosen); in-app notices instead | — | — |

## B. Coach

| # | Feature | DB | Web | And | iOS | Test | Stg | Phys | Prod | Overall | Next action |
|---|---|---|---|---|---|---|---|---|---|---|---|
| C1 | Become a coach; profile (sports, levels, price, bio, WhatsApp) | OP (0020–0023) | OP (`/coach`) | **NS** (no coach editor in the app: the website only) | NS | yes | yes | no | no | **PA** (web) | acceptance scenario; app editor is a 0.9.1 decision |
| C2 | Request listing at clubs; withdraw | OP | OP | NS (website) | NS | yes | yes | no | no | PA | same |
| C3 | Weekly availability per club, exceptions | OP | OP | NS (website) | NS | yes | yes | no | no | PA | same |
| C4 | Coach bookings (spec v0.1) | **RS** | RS | RS | RS | — | — | — | — | **RS** (Paul 9 Nov: discovery only) | not without approval |
| C5 | Coach reports (0116) | OP | OP | OP | OP | yes | yes | no | no | PA | — |

## C. Club staff (receptionist), manager, owner

| # | Feature | DB | Web | And | iOS | Test | Stg | Phys | Prod | Overall | Next action | Target |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| S1 | Desk calendar (day/week), walk-ins with request ids (0128), blocks (0076–0077), move (0099), cancel | OP | OP | partly (0.8.0 app desk) | partly | yes | yes | yes† | 0.7-era live | OP on staging | live path | pilot |
| S2 | **0.9.0 roles** owner/manager/receptionist, invitations, ownership transfer (0136) | DV (#458) | DV (#459) | DV (p9) | DV | 53/53 suites, controls | no | no | no | **DV** | freeze → staging promotion | 0.9.0 |
| S3 | Reception money: payments, drawers, money day, daily closing (0137, 0143) | DV | DV | DV | DV | conservation, races | no | no | no | DV | same | 0.9.0 |
| S4 | Arrival, no-show undo, late arrival, shorten, reschedule proposals, notes (0139, 0141, 0142, 0144, 0145) | DV | DV | DV | DV | yes | no | no | no | DV | same | 0.9.0 |
| S5 | Customers and Find (0146), guest removal requests | DV | DV | DV | DV | yes (+ F-A1) | no | no | no | DV | same | 0.9.0 |
| S6 | Desk history (0147) | DV | DV | DV | DV | yes | no | no | no | DV | same | 0.9.0 |
| S7 | Weekly hours and closures (0139) | DV | DV | DV | DV | yes | no | no | no | DV | same | 0.9.0 |
| S8 | Late walk-in entry, same club day (G-17a) | proposal | — | — | — | 14/14 | no | no | no | **DF** (outside 0.9.0, Paul) | separate approval | later |
| S9 | Coach approval at club | OP (0.8.0) / DV (0.9.0 rank) | OP | partly | partly | yes | yes | no | no | PA | coach scenario | pilot |
| S10 | Reports and CSV (usage, period, payments) | OP / DV | OP / DV | n/a | n/a | yes | partly | no | no | DV | same | 0.9.0 |
| S11 | Payouts to clubs | DD (payouts off, OD) | — | — | — | yes | — | — | — | **DD** (no online money) | with online payments | after pilot |

## D. Platform administrator

| # | Feature | Status | Next action |
|---|---|---|---|
| A1 | Create club; onboarding approval and publication guards (0148); first owner (0140) | DV (0.9.0) | freeze → staging |
| A2 | Sports catalogue (0100) | OP staging; not live | live path |
| A3 | Deletions board, reports board, notices, monitoring pages | OP staging† | — |
| A4 | Photo moderation (hide, evidence) | DD (uploads paused) | with P21 |
| A5 | Suspensions; club powers barred while suspended or closing (F-R1/R-2) | DV (#458) | freeze |
| A6 | Support access to club data: recorded, masked (F-A1) | DV (#458) | freeze |
| A7 | Admin reads players' account phones (`profiles: read … or is_admin()`) | OP (0.8.0) | **decision**: keep as account administration, or record and mask like F-A1 (not in 0.9.0 without approval) |
| A8 | Demo club hide switch | OP staging | — |
| A9 | Coach block that holds (separate from the coach's own pause) | **DV** (0153: admin_block_coach / admin_unblock_coach, guard; Reports page buttons) | staging promotion, acceptance |

## E. Operations and commercial

| # | Item | Status | Next action |
|---|---|---|---|
| O1 | Verified encrypted backups (workflow) | OP for hand-started runs; daily schedule **DD** (commented out, variable gate) | `BACKUP-READINESS-FINAL-13DEC.md` steps; Paul decides A/B |
| O2 | Fresh live backup | **missing** since 20 Nov | before the pilot |
| O3 | Production migration path 0093 → 0.9.0 (48 steps) | prepared, rehearsed locally; `live-db.yml` not on `main` | `PRODUCTION-PATH-FINAL-13DEC.md` |
| O4 | Legal pages (privacy, terms, cancellation, walk-in data) | drafts; release gate test exists | Paul / counsel |
| O5 | Store listings, reviewer accounts, screenshots | drafts (7 Dec)†, nothing submitted | after pilot decision |
| O6 | Monitoring (Sentry, health, notice health) | OP† | — |
| O7 | Real online payments | DD (needs company, provider, contract) | after pilot |

## Inactive branches with possibly unintegrated finished work (not revived; to check)

Of 373 remote branches not merged into int, most are superseded candidates, rehearsals and evidence branches. Branches
whose subject names a user-facing feature and whose commits are not all in int:
- `store/moderation-filter-draft` (P24);
- `signout-this-device` (P26);
- `staff-move-concurrency-activation` (26 Nov, staff move concurrency: likely superseded by 0099 and 0134, **to check**);
- `app/single-indicator` (49 commits, 5 Dec, Activity: likely superseded by OTA 2, Aux to check);
- `web/support-page` (the `/support` page; `src/app/support` exists on int, so likely integrated another way).

Method for each:
1. `git cherry -v origin/int/pilot-26nov-staging origin/<branch>`;
2. a content diff of the touched files;
3. classify as integrated another way / superseded / finished but unintegrated.

Nothing is merged or revived without approval.

## Update, 13 Dec evening (Main): readiness of the eight operational features

Layers: **I** implemented in code · **C** configured (credentials, settings) · **A** activated · **T** physically tested
on phones. Nothing below was configured or activated today.

| Feature | I | C | A | T | Finding today | Next action (owner) |
|---|---|---|---|---|---|---|
| Single profile photo (P21) | yes (0101, 0111, 0117; route; screening) | no (Google Cloud federation, quotas, cut-off) | no (uploads paused) | no | reviewed against `PROFILE-PHOTO-ACTIVATION-090.md` §2: type checked by decoding, 256 px WebP, EXIF/GPS dropped, visibility rule, fail-closed screening, versioned replacement/removal, removal on closure; gaps: no hate-symbol detection (reports + admin hide), cost cut-off not armed | Paul's decision pilot vs 0.9.1, then the separately authorized steps of that document (Paul) |
| Club logos (P9) | website yes (club media); **app shows none** (Aux register) | n/a | yes on the website | no | Direction A+ shows logos in the app (discovery, club page, bookings): needs app work after approval | Aux, after visual approval |
| Club photos (P9) | yes (club media, screening) | as photos | website yes | no | no real club content yet | collect at first-club onboarding (Paul) |
| Coaching (P22, A9) | yes; C-1/C-2/C-3 fixed (#461), retired clubs excluded (club/090-c8) | n/a | on staging after promotion | no | Aux CB-1..4 journeys on #461 pass | acceptance scenario on phones |
| Push notifications (P19) | yes (0124/0135, sender route, kill switch; app installed) | no (APNs/FCM keys, Expo token, Firebase app; Aux X1–X11) | no | no | **sender schedule: Vercel Hobby allows a schedule every 15 minutes at most** (`src/lib/deletion/schedule.test.ts`), so the planned one-minute push schedule (`PUSH-SENDER.md` step 3, Aux X8) is not possible on the current plan | Paul decides: Vercel Pro (paid), a database-side one-minute trigger (pg_cron + pg_net calling the route; a migration), or a 15-minute schedule (push up to ~15 min late) |
| App icon badges (P20) | yes, with push | with push | no | no | qualification with push (badge counts after read, logout, account switch: Aux PQ-24/25) | with push (pilot requirement) |
| Club map (P7) | app yes (react-native-maps; Android needs a Maps key) | partly | no | no | retired test clubs now excluded from the data the map uses (club_discovery / clubs read) | Paul: keep map in 0.9.0; Maps key (Paul) |
| Daily backups (O1) | workflow yes; daily schedule prepared (#453) | no | no | n/a | staging reviewer kept (Paul); private B2 design proposed (`docs/ops/BACKUP-B2-PROPOSAL-090.md` on `ops/backup-b2-proposal`) | Paul: the repository-secrets screenshot, then decide B2 |

Push review points (token ownership, logout, account switching, revocation, privacy, duplicates) are Aux's on the app
side (`docs/native/PUSH-ACTIVATION-SEQUENCE-090.md`, PQ-24/25); server side they are covered by 0124's tests (tokens bound
to the account, forgotten on sign-out and closure, generic texts, at-least-once with collapse ids). Not repeated here.
