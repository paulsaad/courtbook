# 0.9.0 release preparation: inputs, review, integration, build, install, rollback (Aux, 15 Dec night)

**Nothing here was executed against staging, production, EAS, Apple or Google.** Everything ran locally on scratch
databases or read GitHub read-only. Branch `aux/090-final-prep` (draft PR, DO NOT MERGE). Every authorization stays
separate: freeze, promotion, website deployment, each build, installation, push, photos.

## 1. Release-input register (WS7)

| Input | Exact revision | Category | Re-attestation needed by the app |
|---|---|---|---|
| Backend SQL (drafts 0140–0153) | #467 `852f69d32b025003bf696f17248fbe9030c7e428`, `supabase/drafts` tree `8e2f2d37` | database | no: identical in #472 `b23ca75e` and #477 `d529fd86` (tree compared, not only the fingerprint) |
| Numbered migrations 0001–0135 | tree `c986c569` (same in #467, #472, #477) | database | no |
| Promotion manifest | `docs/club/090/backend-manifest-090.json`, identical #467 → #477; order = the app's `release/requirements.json` order; 14 sha256 = the files (checked tonight) | database | no |
| Schema fingerprint | `ae0d9b0491245be5e59a8613edd449c6` | database | no (same SQL) |
| Shared contracts | push channel map `src/lib/push/expo.ts` unchanged since #467; no RPC added, removed or renamed in #470–#477 | shared | no |
| Website (#470 A+, #475 polish) | `web/090-polish` `dcbb9328` | website only (incl. `src/lib/playerDetails.ts` signed-out handling) | no |
| Push monitor (#471) | `club/090-c10` `bb11ec58` | backend runtime, active only when push is on | at push activation only |
| Infrastructure preparation | #472 `.github` (device fixtures, staging-db workflow, promotion rehearsal) | preparation | no (not in the app) |
| Test-only (#476) | `qual/090-overnight` `4eadfaa6`: booking_safety_ws5, untrusted_client_ws6, sustained_ws7, dr_faults_ws18, **T1 fix** (`club090/test.sh`), lost-response script self-test | tests | no; Aux reviewed the T1 fix and the script change (below) |
| App | this branch: P12 + #474 + tonight | mobile | the final successor itself |

Preparation trees (#464, #469, #472, #477) are not release inputs and are not consumed.

## 2. Independent review of Main's work (WS8–WS12)

**Booking-related backend (WS8).** Unchanged since #467, which the app was attested against on 13 Dec. Tonight's new
mobile-side evidence against those exact drafts, with **0144 applied last** (as the release order has it; Main's
`club090/build.sh` omits 0144, so the club journeys had been running one step short of the final stage — not a defect,
the app is now proven at both): club journeys **210/0**, owner **34/0**, reopen adversarial **33/0**, revocation
**11/0**, money adversarial **9/0**; a 30-minute mixed client workload (241,162 operations, 0 unexpected,
all invariants 0; `sustained.mjs`). No backend defect found.

**Authorization (WS9).** Every function with a `p_club` argument that `authenticated` may execute (82 at the final
stage) was called as a Cedars receptionist and as a player with **Tripoli's** id: 51 refuse as an authorization
refusal; the rest refuse for another reason or return nothing for a club the caller does not belong to (public reads
such as hours of a visible club return public data only). Targeted probes, all refused or empty: reception making
itself manager or owner, removing the owner, inviting an owner, inserting or updating `club_staff`, reading another
club's staff, payments, blocks, weekly closures or bookings, reading `club_ledger` directly, updating another profile,
reading other people's notifications; a player reading or posting in a closed game it is not in, or setting itself
admin (the row update is silently reset: roles stay `{player}`). **No security finding.**

**Contract inventory (WS10).** `docs/native/CONTRACT-INVENTORY-090.md`, generated from the code and the final-stage
database: 135 functions; 80 exist at 0135 unchanged, 6 exist at 0135 and are redefined, 49 exist only after the
drafts; none missing at the final stage. Callable without sign-in: public discovery, prices, hours of visible clubs,
push sign-out cleanup only.

**Migration compatibility (WS11).**
- The intended range is **draft 0140–0153 → numbered 0136–0149** (14 files); draft 0144 (internal helper grants) is
  applied last and becomes **0149**. The values in the campaign brief ("0136–0149", "0144 last") are both right; they
  name the numbered and the draft side.
- 0.8.0 on staging during promotion: Main's promotion rehearsal runs the 0.8.0 suites at every stage (59 of 59).
- 0.9.0 against a missing migration: every call goes through `call()`; a missing function is `unavailable`, never a
  guess (CI `stage-compat`: 62 missing at 0135, 0 regressions). The build itself is refused until the stage is
  numbered (`config/backendStage.js`, preflight F18–F20).
- Schema cache: the API learns new functions only after its schema cache reloads following each file; a phone that
  calls a function before that gets `unavailable` and simply reads again later. Nothing is written in between.
- Feature switches default off server-side (`push_delivery`, `photo_uploads_paused = on`, online payment absent).

**Lost-response protections (WS12).** The four files are byte-identical (blob and sha256) at the accepted `2881a8ee`,
P11 `8ed86be5`, P12 `65d06c92`, #474 `a608ea4b` and every commit tonight. Around them: no file that imports them changed
their use (six importers changed for visual reasons only); the build guard, OTA guard and release-excludes only gained
checks (photo uploads); no route was registered or unregistered; fixture authorization untouched. Main's script change
(refuses unless exactly four files were checked) is correct; Aux's controls (changed, missing, replaced) still fail it.

**Main's T1 fix (WS22).** Correct: the date is computed once as a literal, and a run starting within 10 minutes of
Beirut midnight waits until after it. It cannot straddle midnight any more.

## 3. Integration (WS13)

Trial merge of the app branch into Main's latest tree (`d529fd86`) in a throwaway worktree:
- **one conflict**, `supabase/tests/m1/m1_0126_verify_cases.sh` (Main's test file; both sides edited the same lines in
  earlier rounds). Resolution: **Main's side** (int's F-TW1 club-local 10:00), as his #455 rehearsal already chose;
- merged `mobile/` = the app branch's exactly; `supabase/drafts` and `migrations` = #467's exactly.

Order when Paul authorizes:
1. Freeze the app successor (this branch's head after review) and Main's integration head.
2. Main's promotion commit renumbers the drafts (0136–0149). In the app: `node scripts/release/number-stage.mjs`
   (refuses unless the 14 numbered files equal the reviewed drafts byte for byte), commit, rerun the release checks.
3. `bash scripts/release/expected-delta.sh <head>` must PASS; `docs/release/ws7/verify-lost-response-files.sh` must say
   UNCHANGED.
4. Builds from that exact head.

## 4. Expected delta (WS14)

`scripts/release/expected-delta.sh <candidate>` lists every changed path against P12 and fails on anything not in the
reviewed list, on any backend other than #467's (or its exact reviewed numbering), on a changed lost-response file, on a
feature switch where a build reads it, or on changed assets. Tonight: **PASS** on this branch and on the numbered
rehearsal; **FAIL** on an old branch (control).

Intended changes since P12: reopen (calendar tap → confirm → remove → re-read) and its hardening; reception may close
and reopen; club logo on the workspace overview; two-letter coach initials; the notification card's words in a leaf
module and an inert preview on the test-build page; the fingerprint lockfile guard; release tooling; documents; tests.

## 5. Versions, build numbers, fingerprints (WS15, WS16)

| Item | Value |
|---|---|
| Version / runtime | 0.9.0 / 0.9.0 (`runtimeVersion.policy: appVersion`) |
| Identifiers | staging `app.matchslot.mobile.staging` "MatchSlot Staging"; live and pilot `app.matchslot.mobile` "MatchSlot" |
| Channels | staging `staging`, pilot `pilot`, production `production` |
| Build numbers | EAS remote (`appVersionSource: remote`, `autoIncrement`). Read-only from GitHub run logs: staging **Android last versionCode 3** (run 21, 10 Dec); **iOS last buildNumber 4** (run 23; run 22 consumed 3 and failed). Next: **Android 4, iOS 5**, as `BUILD-PROCEDURE-090.md` §8.1 says. A build started outside GitHub would also count; only expo.dev shows that |
| Native fingerprint | staging **`8bc51445fe839a8fd6442c7787a03dbb27db6462`**, pilot **`76f56534835646eca7f6b8658f8260a99fa7c37a`** (supersede §8.1's `ec72cce4`/`3b4eb563` of 12 Dec) |

**Reproducibility.** A fresh worktree with `npm ci` at the root and in `mobile/` gives exactly these values, the same
as P12 after `npm prune`. The screenshot workspace gave `119de865` on the same commit: the layout tools had added
`react-native-web` and friends without saving (16 packages not in the lockfile, one at another version), and `npm ls`
reported nothing. `release-manifest.mjs generate` now **refuses** to take a fingerprint unless every installed package is
in `package-lock.json` at its version (control: the screenshot workspace is refused with 17 mismatches; the clean
checkout passes). A hand-edited file inside a package is not detectable this way; the release fingerprint is the one
the build workflow takes after its own `npm ci`.

Procedure: `git worktree add /tmp/fp <head> && cd /tmp/fp && npm ci --ignore-scripts && cd mobile && npm ci && node scripts/release-manifest.mjs generate --profile staging`.

## 6. Build preflight (WS17, WS20)

`node scripts/release/preflight-faults.mjs` runs the real guards against one correct staging configuration and 29
wrong ones (in a tree whose stage is numbered; until then F18 is the expected refusal). Tonight, in the numbered
rehearsal: **32 of 32 as expected** — correct staging, live and staging artwork and this tree's manifest pass; refused
with a clear message: live database in a staging build, missing database, live package or bundle, wrong channel,
unknown or unnamed profile, staging profile building the live app, fixed runtime, wrong version, push / photos /
payments switched on, a switch in `eas.json`, the emulator bundle, every forbidden variable, a distributed development
client, drafts, missing final hardening, an invented migration, staging icon in the live app, live icon in the staging
app, a different fingerprint.

Earlier build failures and their guards: run 19/20 (APP_VARIANT leaked into a unit test: test fixed); run 22 (iOS
profile lacked Push: capability now on the profile, entitlements computed and checked before the build, workflow step
"iOS entitlements this app needs"). Both stay covered.

**Exact inputs, when authorized** (GitHub → Actions → "Mobile build (Expo)" → Run workflow): branch = the frozen
successor branch; `app` = `staging`; `platform` = `android` (then again `ios`); `checks_only` = **true first** (every
check, no build, no cost), then the same with `false`. Environment `eas` asks Paul to approve each run.

## 7. Installation and rollback (WS18, WS19)

| | Samsung Galaxy A17 | iPhone 11 |
|---|---|---|
| App to look for | "MatchSlot Staging" (STG icon) | "MatchSlot Staging" (STG icon) |
| Version / build | in the app: Profile, bottom rows: App "MatchSlot Staging (test database)", version 0.9.0, build **4**, channel staging, commit | same rows, build **5** |
| Install | EAS install page (QR) → download APK → install over 0.8.0 (same package, higher versionCode: data kept) | EAS install page → install over 0.8.0 (same bundle, ad hoc profile; the phone is registered) |
| Right backend | the STAGING badge on the logo and the "(test database)" row; a staging test account signs in | same |
| Fresh install needed? | Only for the first-run tests (welcome, permission card from scratch, location prompt): session 0 of the physical plan does them once on each phone | same |

**Upgrade 0.8.0 → 0.9.0 (WS19).** Nothing to migrate: 0.9.0 keeps 0.8.0's stored keys and formats
(`courtbook.pending-reservation.v1.*`, `courtbook.unverified-bookings.v1.*`, `courtbook.fee-payment.v1.*`,
`courtbook.closing*`, `discovery_prefs_v1`, `post-game`); it adds `matchslot.desk.*` (unconfirmed desk items),
`matchslot.courts.view.v1` (list or map), `matchslot-badge-sync`. Staff rank and the selected club are never stored
(memberships read fresh at every entry), no query cache is persisted, prices are always quoted by the server, the
session is the same Supabase session. So stale local data cannot show staff data, apply an old price, or switch a
feature on; no forced sign-out is needed.

**Rollback (WS42, 15 Dec).** 0.9.0 has runtime 0.9.0, so no over-the-air update can bring back 0.8.0 code: going
back means installing the 0.8.0 build again. What the staging channel serves 0.8.0 today: Android versionCode 3 / iOS
build 4 **plus the 0.8.0 update Paul published on 12 Dec** (run 68, `31002d48`: date rollover and payment wording); a
reinstalled 0.8.0 app downloads that update on its first or second start.

- **Android (Galaxy A17):** Android refuses to install a lower versionCode over a higher one, so the 0.9.0 app must be
  **uninstalled first**. Uninstalling deletes everything the app keeps on the phone: the sign-in (you must **sign in
  again**), saved areas on this phone, the list/map choice, and any record of a reservation, walk-in or desk payment
  whose answer had not arrived. Before uninstalling: open Bookings and the club workspace and check that nothing is
  shown as still being checked; if something is, wait until it resolves. Bookings, games, messages and payments
  themselves are on the server and are not lost.
- **iPhone 11:** install the 0.8.0 build from its EAS page. If iOS refuses because a newer build is installed, delete the
  app first; the same consequences and the same check apply.
- **Backend:** nothing to undo. The 0.8.0 app works with the database at 0149 (Main's promotion rehearsal runs the 0.8.0
  suites at every stage); 0.9.0-only features are simply not reachable from 0.8.0.
- **A JavaScript-only fault in 0.9.0** (no native change): the update workflow's `rollback-to-previous` on the staging
  channel, per its own authorization (BUILD-PROCEDURE §8.3).
- **Signing:** the same EAS-managed keystore (Android) and the same ad hoc distribution (iOS) as 0.8.0, so 0.9.0 installs
  over 0.8.0 without uninstalling, keeping the sign-in and local data.

## 8. Map, notifications, photos (WS28–WS32)

**Map.** No change since P12 (`MAP-090.md`, `MAP-VERIFICATION-090.md`). Verifiable without a build and done: MapLibre
11.5.2 config, OpenFreeMap style URL, attribution shown, coarse location only (FINE blocked in the manifest; no
background location), the map works with location refused, list fallback on tile failure, a club without coordinates (or outside Lebanon) is left off the map and stays in the
list, clubs at the same point share one marker with a count, hidden and retired clubs are excluded by the server
(`club_discovery`). Position never sent to MatchSlot; the tile provider sees the area displayed (permission text says
so). Only a phone can show: street detail in Tripoli, Al Mina, Batroun; gestures; memory; return from background.
Device checks MAP-1–16 stay in session 2.

**Notifications (WS30–WS31).** Icon C (`assets/notification-icon.png`, staging copy in `assets/staging/`), channels
`messages`, `games`, `bookings` equal to the website's map (PQ-26), card wording as approved, push off: no permission
prompt, no token, no registration. Mobile prerequisites for staging push, in order, each authorized separately
(`PUSH-ACTIVATION-SEQUENCE-090.md` §2): `approvedFeatures.push = true` in `release/requirements.json` by reviewed PR;
`EXPO_PUBLIC_PUSH=1` in the EAS **staging** environment only; a new staging build (the switch is inlined; the build
guard and OTA guard refuse it otherwise); Firebase client file from the EAS file variable (staging project); Main's
sender schedule (#468) and monitor (#471) on, `push_delivery` on. Stop conditions: any push to a signed-out phone, any
push naming another account's booking, a token registered without the card's "Enable notifications", the monitor's
missed-run alert. Deep-link cases (valid booking, cancelled booking, game request, deleted game, message, someone else's resource) are
covered by `notificationDestinations.test.ts` and `deepLinkSafety.test.tsx`; on the phone they are session 5.

**Photos (WS32).** Uploads off ("Profile photos are not available yet."); the picker is never opened; the app asks no
photo-library permission at all today: Android media and storage permissions are blocked in `app.json`; on iOS the
image picker plugin has `photosPermission: false` and `cameraPermission: false`, so no usage string is even declared
(the system picker hands over only the chosen image). Activation: Main's screening and storage staging plan P13–P17,
`EXPO_PUBLIC_PHOTO_UPLOADS=1` by the same route as push, then session 6.

## 9. Blockers register (WS45)

| # | What remains | Owner | Next action | Blocks freeze | Blocks builds | Blocks phones | Blocks pilot |
|---|---|---|---|---|---|---|---|
| B1 | Visual acceptance of the screens (incl. emblem and notch sizes) | Paul | look at the package, say yes or list changes | yes | yes | yes | yes |
| B2 | Independent review of the successor (this branch) and of Main's integration head | reviewer | review `aux/090-final-prep` against P12 with `expected-delta.sh` | yes | yes | yes | yes |
| B3 | Freeze of both heads | Paul | authorize | — | yes | yes | yes |
| B4 | Backup before promotion | Paul + Main | authorize the backup run | no | yes | yes | yes |
| B5 | Staging promotion 0136–0149 (per file) | Paul + Main | authorize file by file | no | **yes** (numbered stage) | yes | yes |
| B6 | App numbering commit (`number-stage.mjs`) and its checks | Aux | run after B5's commit | no | yes | yes | yes |
| B7 | Staging website deployment | Paul | authorize | no | no | yes | yes |
| B8 | Staging builds Android 4, iOS 5 (checks_only first) | Paul | authorize each | no | — | yes | yes |
| B9 | Physical sessions 0–6 | Paul | run on the A17 and iPhone 11 | no | no | — | yes |
| B10 | Push activation on staging | Paul + Main | separately, after session 4 | no | no | session 5 only | yes (if in pilot scope) |
| B11 | Photo activation on staging | Paul + Main | separately | no | no | session 6 only | no (pilot can start without photos) |
| B12 | Production promotion (0094–0149 on live) and pilot builds | Paul + Main | after B9 | no | no | no | yes |

Optional, not blockers: G2–G4 (owner money screens), the "Closures" list, older test debt beyond T2.

## 10. Shortest safe path to staging (WS46)

Parallel now: B1 (Paul looks at the package) ‖ B2 (review) ‖ B4 preparation (Main).
Then sequential: B3 freeze → B4 backup → B5 promotion (with B7 website deployment right after) → B6 numbering commit
(about 15 min, Aux) → B8 checks_only for both platforms → B8 builds (both platforms can run at the same time)
→ B9 sessions. Fixtures for the sessions (synthetic accounts) are loaded after B5, before B8 finishes.
Each arrow is a separate authorization; nothing is implied by an earlier one.
