# MatchSlot completion and defect register + release acceptance matrix (Main, 21 Dec 2026)

One shared register for Main and Aux. It supersedes `MASTER-FEATURE-REGISTER.md` (13 Dec). **Main** owns the database
and website rows and columns. **Aux** owns Android and iOS; Aux is asked on #517 to confirm or correct every app cell
marked `†`. **22 Dec: Aux confirmed every `†` cell (#517, 21 Dec 21:46Z); the marks are removed. D3 and D6 are P in the app by design (ownership transfer and walk-in removal requests are website only).**

Requirements are spec v0.1 (9 Nov) as changed by Paul's later decisions, which are cited where they change a row.
Nothing below counts as done because code exists. "Done" needs the evidence named in the row.

## 0. Where things run (verified 21 Dec, read only)

| Place | State |
|---|---|
| Production database | **0093** (`deployed-stages.txt`) |
| Production website | `main` `b3640276` (28 Nov) |
| Staging database | **0162** (154 migrations applied, `4c4124b4…`, attested run 50534877937) |
| Staging website | `staging-web` `4f807928` (W15, 19 Dec) |
| Legal-only site (`matchslot.app`) | `legal-web` `1223403a` (**draft**). Final text prepared on `prep/094-legal-final-2` `bb38d563`, not published |
| Staging apps | builds 4 (Android) and 5 (iOS) + OTA s12.1 (R13 `326c5127`) |
| Closed-test app | c5 `bc699b09` on `release/closedtest` (frozen); **not built** |
| Development only | staging candidate `prep/097-staging-candidate` (Aux's `aux/097-staging-ota` + `dev/096-coach-requests-all`): s14 = 0163 lesson requests + CR-3, 0164 admin phone access, 0165 hardening (332 client functions); website requests UI; Aux's app; staging-db steps prepared (manifest 0163) |
| Push | on for **staging** (#415). Off by code for **closedtest**. Production has no push tables |
| Photos | add, crop, replace, remove; screening | ready (uploads on, verified 22 Dec) | production photo project configured | open |

## 0a. Paul's decisions, 21 Dec (late)
1. Arabic interface is required for the public launch (H2: S2).
2. The release plan needs 4 EAS builds (2 closed-test, 2 staging), with spare capacity for failed builds.
3. The next staging release gets new native builds (Android 6, iOS 7), not an OTA (option A).
4. Staging preparation and authorized operations continue right after the protected joint-build window, subject to verified c5 compatibility. No wait for external testing.
5. Coaching is accepted by Paul on his phones after integration.
6. **All release guards must pass before the final candidate is accepted.**
7. This register must be complete for Android and iOS (Aux).
8. Admin access to players' phone numbers: only for legitimate operational need, logged (G6).
9. Production push, badges and everything previously agreed must be ready before the public launch (G2, G3).

## 1. Status vocabulary

| Code | Meaning |
|---|---|
| **C** | complete: implemented, tested, deployed where the row says |
| **P** | partially implemented |
| **M** | missing |
| **D** | implemented but disabled (switched off by decision or configuration) |
| **X** | defective |
| **RS** | superseded by a recorded decision |
| **DF** | deliberately deferred |
| `stg` | on staging |
| `dev` | development branch only |
| `prod` | live in production |

**Severity** (open items only):
- **S1**: blocks the closed test;
- **S2**: blocks public production;
- **S3**: should be fixed before production;
- **S4**: improvement.

## 2. Completion and defect register

### A. Players: registration, authentication, profiles

| # | Requirement | Backend | Website | Android | iOS | Status | Sev | Owner | Resolution / next |
|---|---|---|---|---|---|---|---|---|---|
| A1 | Sign in (spec: phone OTP → **email code**, Paul 21 Nov) | C stg, prod (older) | C | C | C | **C** stg | — | — | production gets the current auth with the 0093→0162 path (L1) |
| A2 | Google sign-in | C | C | C (D5 fix in c5) | C | **C** stg | — | — | D5 (Android return) is fixed in c5 |
| A3 | Apple sign-in + token revocation (0112) | C stg | n/a | n/a | C | **P** | S2 (iOS public) | Paul | Apple revocation configuration for production (I10) |
| A4 | Profile: name, sports, levels | C | C | C | C | **C** stg | — | — | — |
| A5 | 18+ confirmation (0080) | C | C | C | C | **C** | — | — | — |
| A6 | Contact phone before first court booking | C | C | C | C | **C** | — | — | privacy wording updated (DI-1) |
| A7 | Sign out of this device / everywhere | C | C | C | C | **C** stg | — | — | the 13 Dec check of branch `signout-this-device` was never closed; record its result (S4) |

### B. Courts: discovery, maps, availability, booking, cancellation

| # | Requirement | Backend | Website | Android | iOS | Status | Sev | Owner | Resolution / next |
|---|---|---|---|---|---|---|---|---|---|
| B1 | Club discovery: list, areas, Near me, favourites | C | C | C | C | **C** stg | — | — | — |
| B2 | Club map | n/a | **M** (no website map, by decision 13 Dec) | C (OpenFreeMap) | C | **P** | S4 | Paul | website map not planned; the apps have one |
| B3 | Club page: courts, hours, prices, location | C | C | C | C | **C** | — | — | — |
| B4 | Real club logos and photos | C | C | C (logo or initials; real logos are content) | P | **P** | S2 | Paul/Aux | real content at first-club onboarding; app logos (Aux) |
| B5 | Availability grid and booking: quote → reserve; exclusion constraint | C (0130, 0126) | C | C | C | **C** stg | — | — | concurrency covered by races suites; D1/D3/D4 device checks (Paul, A17) |
| B6 | Booking confirmation and notices | C | C | C | C | **C** stg | — | — | — |
| B7 | Cancellation until start; free-cancel cutoff snapshot (0127, 0083) | C | C | C | C | **C** stg | — | — | the terms text matches `cancel_booking` (verified 21 Dec) |
| B8 | Reschedule proposals (club → player) (0145) | C | C | C | C | **C** stg | — | — | `club090/reschedule.sh` |
| B9 | My bookings | C | C | C | C | **C** | — | — | — |
| B10 | Credits / booking fee online (spec v0.1) | D (M12) | D | D | D | **RS/D** | — | Paul | credits superseded; online fee off until company, provider and contract exist |
| B11 | WhatsApp/SMS confirmation (spec) | — | — | — | — | **RS** | — | — | replaced by in-app notices (and push where on) |

### C. Finding players, games, chat

| # | Requirement | Backend | Website | Android | iOS | Status | Sev | Owner | Resolution / next |
|---|---|---|---|---|---|---|---|---|---|
| C1 | Post, join (approval), leave, close games | C | C | C | C | **C** stg | — | — | — |
| C2 | Game chat, inbox, read state (0121) | C | C | C | C | **C** stg | — | — | — |
| C3 | Bell, Activity, realtime (0122) | C | C | C | C | **C** stg | — | — | — |

### D. Clubs: registration, approval, management, schedules, staff, walk-ins

| # | Requirement | Backend | Website | Android | iOS | Status | Sev | Owner | Resolution / next |
|---|---|---|---|---|---|---|---|---|---|
| D1 | Club application, admin decision, publication guards (0148, 0150, 0154) | C | C | C (scope: apply and follow; approval is website/admin) | P | **C** stg (web) | — | Aux | confirm app scope |
| D2 | Staff calendar: day/week, walk-ins (request ids), blocks, move, cancel | C | C | C (desk) | C | **C** stg | — | — | — |
| D3 | Roles owner/manager/receptionist, invitations, ownership transfer (0136) | C | C | P | P | **C** stg (web) | — | Aux | confirm app scope |
| D4 | Reception money: payments, drawers, daily closing (0137, 0143) | C | C | P | P | **C** stg (web) | — | — | — |
| D5 | Arrival, no-show undo, late arrival, shorten, notes (0139–0145) | C | C | P | P | **C** stg | — | — | — |
| D6 | Customers / Find, walk-in removal requests (0146) | C | C | P | P | **C** stg | — | — | — |
| D7 | Weekly hours and closures (0139) | C | C | P | P | **C** stg | — | — | — |
| D8 | Late walk-in entry, same club day (G-17a) | — | — | — | — | **DF** | S4 | Paul | separate approval |
| D9 | Club-side data-protection terms (club as controller of walk-in data) | — | — | — | — | **M** | **S2** | Paul + counsel | see `PRIVACY-OPS-PLAN-096.md` §6 |

### E. Independent coaches: registration, approval, management

| # | Requirement | Backend | Website | Android | iOS | Status | Sev | Owner | Resolution / next |
|---|---|---|---|---|---|---|---|---|---|
| E1 | Coach application, admin approval, independent listing (0159) | C | C | C (`register-coach`) | C | **C** stg | — | — | coaching K1–K35 (36/36) |
| E2 | Self-made coach refused (0162, C8) | C | — | — | — | **C** stg | — | — | — |
| E3 | Coach block that holds; suspension effects (0153, 0160) | C | C | C | C | **C** stg | — | — | — |

### F. Coaching: discovery, lessons, calendar, clients, requests

| # | Requirement | Backend | Website | Android | iOS | Status | Sev | Owner | Resolution / next |
|---|---|---|---|---|---|---|---|---|---|
| F1 | Coach discovery and profile, WhatsApp contact | C | C | C | C | **C** stg | — | — | — |
| F2 | Weekly hours, days off, offerings and prices | C | C | C (coach-ws) | C | **C** stg | — | — | — |
| F3 | Coach-made lessons, calendar, group lessons, attendance, payments recorded | C | C | C | C | **C** stg | — | — | the CR-3 words for these paths are `dev` |
| F4 | Clients and link codes | C | C | C | C | **C** stg | — | — | — |
| F5 | Lesson chat (0160) | C | C | C | C | **C** stg | — | — | — |
| F6 | **Player books a coach** (spec phase 4 test; Paul 20 Dec: request → coach confirms) | C `dev` (0163) | C `dev` | C `dev` | C `dev` | **P** (`dev`) | **S2** | Main/Aux → Paul | s14 (0163–0165) to staging, new staging builds 6/7 (option A), Paul's acceptance on his phones |
| F7 | CR-1: one attempt sent twice at once is one request | C `dev` | — | — | — | **fixed** `dev` | — | Main | `e1e8d9c7` |
| F8 | CR-2: app offered times from the wrong source | — | — | fixed `dev` | fixed `dev` | **fixed** `dev` | — | Aux | `0cd187cd` |
| F9 | CR-3: one player never has two confirmed lessons at once | C `dev` | words C `dev` | words C `dev` | words C `dev` | **fixed** `dev` | — | Aux proposal, Main adopted | `d7e4b925`; R25–R30 |
| F10 | Lock order: multi-player writes cannot deadlock | C `dev` | retry words C | retry words C | C | **fixed** `dev` | — | Main/Aux | ordered `create_lesson` locks + ordered refresh; R28 |
| F11 | Residual: `client_time_taken` tells a coach that a linked client has another lesson at that time (no coach named) | — | — | — | — | **accepted** | S4 | — | inherent to Paul's CR-3 rule |

### G. Photos, notifications, moderation

| # | Requirement | Backend | Website | Android | iOS | Status | Sev | Owner | Resolution / next |
|---|---|---|---|---|---|---|---|---|---|
| G1 | Single profile photo with automatic screening | C | C | C | C | **C** stg: `photo_uploads_paused` = **off** on staging (read-only check, run 50913228494, 22 Dec, Paul's approval) | — | — | uploads are on for the closed test |
| G2 | Push notifications (pilot requirement, 13 Dec; **Paul 21 Dec: required before public launch**) | C stg | n/a | C stg | C stg | **D** closedtest (by code); **M** production (no config) | **S2** | Paul/Aux | production: APNs/FCM keys, Expo token, live push migration path; any native entitlement change belongs in staging builds 6/7 (Aux's native list) |
| G3 | App icon badges (**Paul 21 Dec: required before public launch**) | — | n/a | C (code; device check on the A17) | C (code; device check on the A17) | **M** | **S2** | Aux | with G2; native parts in staging builds 6/7 |
| G4 | Report, block, moderation, suspensions | C | C | C | C | **C** stg | — | — | — |
| G5 | Message filter | **P** `dev`: draft 0168 matching (normalisation, shadda kept) + 105-term list (kos removed), not loaded; game and lesson chat end-to-end 5/5 (`dev/097-message-filter` `3e433100`) | S2 | Paul | approve the list and defaults; then a reviewed migration and a data load with GO |
| G6 | Admin reads players' account phones (**Paul 21 Dec: only for legitimate operational need, logged**) | C `dev` (0164: own-row profile policies, masked deletion board, `admin_player_contact` with a case and a reason, every read recorded; A1–A9 9/9, 3 controls) | C `dev` (deletion board: masked, "Show full number" with a reason) | — | — | **P** (`dev`, s14) | S2 | Main | s14 to staging; production with the production migration path (J1) |

### H. Language

| # | Requirement | Status | Sev | Owner | Resolution / next |
|---|---|---|---|---|---|
| H1 | English interface | **C** (website and apps) | — | — | — |
| H2 | Arabic interface (**Paul 21 Dec: required for the public launch**) | **P**: app catalogue complete (3,147 entries, coverage gate, staging channel only; Aux); website: every page translated from the shared catalogue + 398 website entries, RTL checked at 4 widths, legal pages English by design (`10f2ce30`, Main). Offered on staging only | **S2** | Paul (review of the Arabic text), Main, Aux | native layer in builds 6/7 (Aux); Paul's review; remaining English text nodes (20 on 10 scanned pages) |

### I. Account deletion, privacy, legal

| # | Requirement | Backend | Website | Android | iOS | Status | Sev | Owner | Resolution / next |
|---|---|---|---|---|---|---|---|---|---|
| I1 | Account deletion, one confirmation (0079, 0086), worker | C stg (worker active) | C | C | C | **C** stg; production older | — | — | production deletion schedule (needs the production web address) |
| I2 | Deletion leaves no orphan (bookings as "Former player", lessons "Former member/client", requests gone, CR-3 occupancy cleared) | C | — | — | — | **C** | — | — | R30 (`dev`); earlier WS-M10 |
| I3 | Legal pages final and public | — | prepared (`bb38d563`) | links C | links C | **M** (unpublished) | **S1** | Paul → Main | Paul's approval, D2, GO AUTH-LEGAL-WEB, Vercel switch |
| I4 | Privacy text for lesson requests (DI-3) | — | C `dev` | — | — | **P** | S2 | Main | publish with s14 / coaching release |
| I5 | GDPR-level operations (retention periods, data-subject requests, incidents, provider agreements) | **P**: provider register v2 (13 providers); retention draft 0166 R2–R12 with dry run (6/6); closed-test tester deletion draft 0167 (5/5) (`dev/097-retention` `7ff29553`) | S2 | Paul/Main | Paul's periods and counsel; then migrations with GO |

### J. Operations and production

| # | Item | Status | Sev | Owner | Next |
|---|---|---|---|---|---|
| J1 | Production migration 0093 → 0162 (+ s14) | prepared, rehearsed locally | **S2** | Main/Paul | live backup, then staged applies (`MAIN-24H-REPORT-094` §9) |
| J2 | Production configuration: auth, SMTP, env, push, photos, deletion schedule | **M** | **S2** | Paul/Main | values by Paul |
| J3 | Domain move: `matchslot.app` from the legal-only site to the production site | **M** | **S2** | Paul GO | — |
| J4 | Daily backups schedule; fresh live backup | **D** / missing | **S2** | Paul | `BACKUP-READINESS-FINAL-13DEC.md` |
| J5 | Production store reviewer accounts | **M** | S2 | Paul | — |
| J6 | Dependency warnings (26 moderate in app tooling, 1 low on the website; none high) | open | S4 | Aux/Main | after the test |

### K. Defects found and resolved in this work package (21 Dec)

| Id | Defect | Severity | Fix | Evidence |
|---|---|---|---|---|
| K-1 | CR-1: identical requests at the same moment refused with a misleading message | S3 | `e1e8d9c7` | R20 + control `tokenfirst` |
| K-2 | CR-3: one player could hold two confirmed lessons at once with two coaches | S2 (Paul's rule) | Aux `d00a1dde`/`5ffb6f27`, adopted in `0f37a228` | R25–R27, R29; Aux's `localdbCr3` 7/7 |
| K-3 | Possible deadlock: coach-made group lessons listing shared players in opposite orders | S3 | ordered `lesson_lock_players` (`0f37a228`) | R28 + control `nosortlock` (deadlock reproduced) |
| K-4 | Website had no words for `client_time_taken`, `link_time_taken`, `player_time_taken` or deadlocks | S3 | `35136e91` | `coachingWords.test.ts`, parity with the app |
| K-5 | CR-2: app offered start times from `coach_availability` (ignores workspace hours; ignores lessons) | S2 | Aux `0cd187cd` | `localdbCoachRequests` CR-2 case |
| K-6 | `push_volume` V2 flake (#518): the asserted bound was not what the design guarantees | test only | `fix/095-push-volume-v2` `d0548707` | default 14/14; `PUSH_VOLUME_LOST=0.3` 14/14; control `dupnoloss` fails |
| K-7 | Coaching K10/K11 fail locally with a template older than 4 days (fixture closure lands on K10's day) | test only | `fix/095-coaching-k10-blocks` `8b5aae77` | 36/36 |
| K-8 | Legal text: unsupported accounting-retention claim, absolute double-booking promise, missing legal bases, rights, transfers and closed-test notice | S1 (with I3) | `bb38d563` | legal 99/99, legal site 9/9 |

## 3. Release acceptance matrix: closed test vs public production

Each row is accepted only with its evidence. "Device" means Paul's Galaxy A17 or iPhone 11 on the named build.

| Area | Closed test (Android, 99tests, staging data) | Status | Public production | Status |
|---|---|---|---|---|
| Legal | 4 pages final and public; app gate `check-legal-pages --mode fail` green | **open** (I3) | same pages, plus counsel's answers (Sweden/Lebanon), club terms (D9), retention periods (I5) | open |
| Build | c5 `bc699b09`: checks-only green; one fresh `stage_attest`; build database stage "proven"; AAB verified (fingerprint `d86296ce…`) | open (Paul's GOs) | production profile build from `main`-line candidate; production attestation | not started |
| Sign-in | email code, Google (Android return D5), no Apple on Android | ready (c5) | + Apple revocation (iOS) | open (A3) |
| Booking | book, cancel, slot taken refusal (B1–B7 of the tester guide), no double booking | ready (staging 0162) | production at 0162+: J1 | open |
| Games and chat | post, join, chat, report, block | ready | same on production | open (J1) |
| Coaching | discovery, lesson view, lesson chat (no tester becomes a coach) | ready | **player books a coach** (F6) + everything in F | open (F6, s14) |
| Photos | add, crop, replace, remove; screening | code ready; staging activation to confirm (G1) | production photo project configured | open |
| Notifications | in-app Bell and Activity; **no push** (by design) | ready | push + badges (G2, G3), required | open |
| Deletion | in app and by email; worker on staging | ready | production deletion schedule (I1) | open |
| Club side | not in the closed test (testers are players) | n/a | club onboarding with real content (B4), club terms (D9) | open |
| Language | English | ready | Arabic interface, required (H2) | open |
| Operations | refresh plan R1 + weekly; support procedure | ready (after build) | backups (J4), monitoring, incident procedure (PRIVACY-OPS §5) | open |
| Known defects | no S1 known in c5 | — | no S1/S2 open | open (F6, G2, G3, G5, G6, H2, I3, I5, J1–J5, D9) |

**Closed-test readiness:** after the legal publication (I3) and Paul's build GOs, nothing technical is open on the
backend or website side. Photo uploads are on (G1, verified 22 Dec).

**Public-production readiness: not ready.** The S2 items above remain, and coach booking (F6) needs s14 on staging and
then production, plus Paul's product approval.
