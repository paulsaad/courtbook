# MatchSlot 0.9.0: final readiness register (Aux, 11 Dec evening)

> **Superseded by `REVIEW-REPORT-090-ROUND2.md` (11 Dec night)** wherever the two differ.

Item 13 of Paul's 11 Dec review. This is the one register for the 0.9.0 candidate. It replaces the registers in
`PILOT-090-NATIVE.md` §A3/§C and `READINESS-AND-DECISIONS-090.md` §A where they differ.

**Candidate:** `cand/090-app-p1` (draft #432); code head and tree are in `PILOT-090-NATIVE.md` §A1.
The candidate is **not frozen**. Nothing was merged, built, published, migrated, loaded, assigned or activated.

## 1. Completed (with evidence)

| # | Item | Evidence |
|---|---|---|
| 1 | CI stage-compat failures classified | Every failure is an 0.9.0 draft object. Drafts live in `supabase/drafts`, while the gate checks the newest migration (0135) against `deployed-stages.txt`, which says staging=0122.<br>Mobile: 51 missing + 1 manual. Website: 52 missing + 1 manual.<br>At Main's stage s7: mobile and website both 0/0/0/0; mobile also 0/0/0/0 at s8.<br>No gate was weakened. #426 has one **added** step that gates at s7; the original step is unchanged and still fails. Comment to Main: #423 (7627544094) |
| 2 | Candidate manifest reconciled | `PILOT-090-NATIVE.md` §A1. #407 `52c572ce` and #408 `e0be5ca5` are ancestors of the candidate; so are candidate 9 `56e79127`, `b4a7498d` and `9a9dc854`, all unchanged |
| 3 | 0.9.0 version and runtime separated; no OTA path to 0.8.0 | Review package §6.3. Checks: `releaseRuntime.js`; `ota-guard` refuses; stale-metadata matrix of 7 cases; conflicting environment variables; wrong or unknown channel.<br>N7 on the prebuilt manifest shows 0.9.0. Negative control: app.json at 0.8.0 fails the release checks |
| 5 | Calendar refined, not redesigned | List view has "In progress · now HH:MM", "Next (n)", ended folded behind Show/Hide, cancelled folded. Cards are denser. Arrival status (amber when urgent) and payment words (plain ink) are separate texts.<br>Filters: changing the day keeps sport, court and view; choosing a sport clears a single-court filter.<br>Tests: `deskDayList` 11. The filter rule has no automated test (device row K6) |
| 6 | Booking search | Placeholder "Search a name or a phone, e.g. Rania or 03 123 456"; ✕ clear control; no "· walk-in" suffix.<br>Journeys K16 (+961, 00961, 0…, Arabic-Indic, bare digits give the same results), K17 (prefix only), K18 (Tripoli receptionist refused at Cedars) |
| 7 | Setup checklist simplified | A state line, the missing count, missing items listed, recommended items behind a toggle.<br>"Open club setup on the website" is shown to **managers and owners only** and goes to `<origin>/staff/<slug>/setup` for the build's own environment (null for an unknown build).<br>Receptionists and players see no owner actions. `deskSetup` 7 tests |
| 8 | Reception can identify customers | The day list and arrival names come from the club's money record `customer`, then the walk-in name, then "App player". The card says "Name · app" for app players. Privacy follows the server's club-scoped answer; no email is shown |
| 9 | Privacy and deletion review (native side) | `deskPrivacyReview` 5 tests. Storage writers are limited to context, durable store and payments. Payment records keep only the fields at, booking, cents, id, method, rev, seen, tries. Walk-ins are forgotten on account change. Notes, customers, history and the day list never write storage. No persisted query cache.<br>Crash reports keep neither note text nor request bodies (`deskNotes`, `deskCustomers`, `crash`). The deletion pipeline part is with Main (D3) |
| 10 | Payment-history previews | Web previews on synthetic local data: booking 8f607391 with payments $20 and $16, then a void of −$16 "charged twice by mistake".<br>4 sizes × reception and manager, 72 images (`e2e/screens/shoot-desk.mjs`, `SHOTS_BOOKING`). Labels in §6 |
| 4, 11 | Device acceptance strengthened and tied to fixtures | `DEVICE-ACCEPTANCE-090.md`: groups F, S, B, P; for each row the starting account, role, booking and money state. Phase A and Phase B are both required before commercial launch |
| 12 | #407/#408 review package | `REVIEW-PACKAGE-407-408-PILOT.md` §6: heads, function-level changes, the merge resolution, CI, negative controls, limits of the EAS credentials checks |
| — | Test results on the candidate | Jest: 3430/0/0 (local).<br>club090 journeys against the candidate tree: 207/207.<br>Native contract: PASS.<br>Bundle scan: 103/103.<br>Release-engineering checks: all PASS.<br>`check-native-config`: PASS locally after the N7 fix |

## 2. Unresolved engineering defects

| # | Defect | Owner | Effect |
|---|---|---|---|
| E1 | The stage-compat gates on #401, #426 and #432 stay red. The record says 0122 and 0.9.0's objects are drafts. | Main (#419 record; draft promotion order and final names) | Correct behaviour of the gate, but CI is not green until Main promotes the drafts and the record moves. Not bypassed |
| E2 | CI N7 / release-checks failed on the candidate at `dabe5ee4` and `d1b4c746` (a typed "0.8.0") | Aux | **Fixed** at `65754441`. CI checks on that head: green (§7) |
| E3 | 2 jest tests skipped in CI on every pilot run; not yet identified | Aux | Not counted as passes. To identify before the freeze |
| E4 | One runtime test, the one that reads `b4a7498d`'s app.json, returns early in a shallow CI checkout | Aux | Effective only locally. The fixed-value assertions still run in CI |
| E5 | `photoPreapproval` round 4 failed once in CI on `457708e8` | Aux | Passed locally (repeated runs) and in CI on the next pilot head `dd3f29ea`. Flaky, not reproduced; to watch |
| D3 | B7: notes are not purged at account closure (deletion pipeline); policy for walk-in-guest notes and for staff notes after closure | Main | Asked on #423 (7627826597). Privacy launch blocker |
| D4 | `owner_money_entry` revision field; staff range report | Main | The native side waits on the contract |

## 3. External dependencies

| # | Dependency | Who |
|---|---|---|
| X1 | Staging at s7 through Main's reviewed release order | Main, then Paul's authorization |
| X2 | `dfx-090-club.1` club fixture set, written and rehearsed like `dfx-080-c9.1` | Main writes, Aux checks |
| X3 | Expo runtime matching behaves as documented; EAS `update:list` keeps `createdAt` and our message format | Expo / EAS (documented, not exercised live) |
| X4 | Apple portal state of the live certificate and profile | Apple. Seen only by the checks-only run, which is unauthorized |
| X5 | GitHub environment protection rules as documented | Paul's repository settings |

## 4. Product decisions (recorded as given on 11 Dec)

- Reports use Monday–Sunday weeks in the club's timezone.
- Refunds, waivers and adjustments are on the website only for the initial pilot.
- Multi-day staff-specific reports are deferred.
- Drawer counting stays blind.
- Club setup is a read-only checklist on mobile. Courts, prices, photos and publication are on the website.
- Push and online payments stay OFF.
- 0.9.0 ships as **new binaries only**, never as an OTA to 0.8.0.

Open, not mine to decide: B5, the Device ID store answer and the 0.9.0 privacy text (Paul).

## 5. Operations that need Paul's authorization (none done)

| # | Operation | Prepared by |
|---|---|---|
| A1 | Freeze the candidate after independent review | Aux |
| A2 | Merge #419 (stage record), then Main's draft promotion and staging migrations to s7 | Main |
| A3 | Load `dfx-090-club.1`, and `dfx-080-c9.1` after S1 | Main |
| A4 | EAS staging builds of 0.9.0 (Android + iOS) from the frozen candidate | Aux |
| A5 | Dispatch #407's checks-only workflow (read-only signing fit) | reviewer, then Paul |
| A6 | Physical-device Phase A and B sessions | Paul |
| A7 | First owners for real clubs (only before real clubs use the desk; not needed for qualification) | Paul |
| A8 | Any store submission, production migration, push or payment activation | Paul, later |

## 6. Visual evidence labels

| Evidence | Kind | Data |
|---|---|---|
| Desk screens 00–09 × 4 sizes × reception/manager | **Web preview**: Chrome at phone sizes, the app's web build | Local disposable database, synthetic club090 data |
| Club mode on an Android emulator or an iOS simulator | **none** | — |
| Club mode on a physical device | **none** | — |
| Player mode 0.8.0 on physical devices | from earlier sessions (c9 builds) | Not 0.9.0 evidence |

**No web preview is a device screenshot.** Fonts, safe areas and native controls differ on phones.

## 7. CI on the current heads (read 11 Dec, evening)

| Head | checks (unit + native config + release) | stage-compat | other |
|---|---|---|---|
| Candidate `65754441` (#432) | **success ×2** (jest 3418 passed, 2 skipped; native config PASS) | mobile newest-migration gate fails (E1); **s7 gate passes**; website gate fails (E1) | credentials, layout, web: success. browser-journeys and database-regression were still running when this was written |
| Pilot `dd3f29ea` (#426) | success ×2 | same as the candidate: s7 gate passes | browser-journeys and database-regression running |
| Native `b1e26b9e` (#401) | success ×2 | mobile newest-migration gate fails (E1) | browser-journeys and database-regression running |
| #407 `52c572ce`, #408 `e0be5ca5` | success | success | success |
