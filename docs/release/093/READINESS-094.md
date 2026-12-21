# Closed-test store readiness — overnight campaign (Aux, 19→20 Dec)

Reference for the first closed-test store builds (Android Play closed testing for 99tests, iOS TestFlight). Every
value below was read from the repository at `dd721601`, the workflows, or CI/run evidence; nothing assumed.

> **Update 20 Dec (Paul's decision: include F4).** The build candidate is now **`aux/094-closedtest-c4` =
> `614a06659527c104df4e3a9cd164dc2a31fd04f0`**: `dd721601` + F1 `bfacc8c0` + int `9201bb0c` (c3 `87382c2c`, Main ACCEPT
> 09:58Z) + F4 crash environment (`50930596`, `614a0665`). **Main ACCEPT of c4: 20 Dec 10:30Z; frozen.** Fingerprints unchanged.
> **`release/closedtest` = `614a0665` since 20 Dec (Paul's GO; fast-forward from `dd721601`; tree `e137f17f`).**
>
> **20 Dec evening — proposed successor c5 `e087195e8…` (`aux/094-closedtest-c5`)**: c4 + D5 Android Google sign-in
> return fix (`+native-intent`, reproduced through the real router) + D9 slot refresh after `slot_taken` + two test
> commits. `mobile/` only (8 files). Native fingerprints **identical** to c4 (android `d86296ce`, iOS `25230d0e`), so B′,
> the attestation (§2a) and the build steps (§14) are unchanged apart from the commit. CI: Mobile ✓, Website ✓; jest
> 4303 passed; release-doctor closedtest: identity, version/runtime, channel, separation, native config, type check PASS.
> **Paul's choice (20 Dec): c5 = `bc699b09`** (`aux/094-closedtest-c5-d4`: the above + D4 Lebanon-time line on club
> screen, booking detail and game card; 15 files, `mobile/` only; fingerprints identical; CI ✓; jest 4312, also under
> TZ=Asia/Kolkata). Verified on this tree: the Google return address and code never survive crash scrubbing
> (authReturnPrivacy 9/9); the Lebanon-time clock equals the app's court clock and an independent Lebanon-offset
> calculation through 2026–2027 with the phone in India (zoneIndia). **Awaiting Main's formal ACCEPT of `bc699b09`, then
> Paul's GO `release/closedtest 614a0665 → bc699b09` (fast-forward).** **DONE 21 Dec: `release/closedtest` = `bc699b09`**
> (Paul's GO; fast-forward; CI Mobile 50867362957 ✓, Website 50867362909 ✓). c5 is frozen. Every command below that names
> `614a0665` now means `bc699b09`.
> The paid build needs a separate GO after: legal pages public, the configuration checklist (§12.3, incl. C1
> `LIVE_CRASH_REPORTING`), and a passing free checks-only run.

## 1. Release identity sheet (WS-A01) — the single reference for the first binaries

| Item | Value | Source |
|---|---|---|
| Repository | `paulsaad/courtbook` | — |
| Branch | `release/closedtest` | Paul's GO 19 Dec; only branch the closedtest app builds from (`secret-guard.sh`) |
| Commit | `dd721601ca3019375884bd263c4ce3f1aa75da0d` (tree `679c8bfb`) | Main: ACCEPT (#517, 21:28Z) |
| Contents | accepted 46adeeb8 + int R14 `63484d0c` (s13) | merge parents |
| App version / runtime | `0.9.0` / `0.9.0` (policy appVersion) | `mobile/app.json` |
| Expo project | owner `paulsaad`, slug `courtbook`, projectId `e55084d2-3e65-4c58-aa2e-5529dcafc77f` | `app.json` |
| Build profile | `closedtest`: store distribution, Android app-bundle, `autoIncrement`, EAS environment `development` | `mobile/eas.json` |
| Update channel | `closedtest` | `eas.json`; also gates push off and the staging database (lib/push/switch.ts, lib/variant.ts) |
| Backend | staging Supabase `pwznauyioqykdwodwpvx`; website API `https://staging.matchslot.app` (**after fix F1, §9**) | EAS `development` env; `checkConnection` |
| Database requirement | stage **s13**: migrations 0001–**0162**, schema `a48138f1…`, staging recorded `0162`, 154 applied | `release/requirements.json`; R14 |
| Android package | `app.matchslot.mobile` | `app.json`; `closedTestPrivacy` path in `app.config.ts` |
| iOS bundle | `app.matchslot.mobile` | same |
| URL scheme | `matchslot` (`matchslot://auth-callback`) | `app.json`; `lib/authRedirect.ts` |
| Android fingerprint | `d86296ce1aed9e7f98e17aca487828e78808f8b5` | `expo-updates fingerprint:generate`, `APP_VARIANT=staging EAS_BUILD_PROFILE=closedtest` |
| iOS fingerprint | `25230d0ea3ab0ecfd43df8e37d346ddf3c198c11` | same |
| Native config identity | closedtest: A1 (INTERNET, VIBRATE, coarse location only), P1 camera text only, I1 14 types / Device ID not linked, isolation = live package | `check-native-config.sh` PASS |

**Integrity:** no app change since Main's acceptance (release branch = dd721601; CI Mobile 50542289723, Website
50542289755, Workflow 50542289746 ✓). One defect found tonight (F1, §9) needs a JS correction before building.

**Main's ct-094 guard (int `d607b695`, after R14).** It changes only `.github/scripts/ct-094/*`, the ct-094 test and
fixture files: no app code, no migration, no `staging-db.yml` or `stage-attest.sh`. It does **not** change the mobile
build requirements or fingerprints. **But B′ still matters at build time:** the closed-test gate accepts a staging
attestation only if the attested int commit is **contained** in the build (GitHub compare `ahead`/`identical`). The
fresh `stage_attest` needed right before the builds will run at the then-current int head (≥ d607b695, e.g. after
`ct_094_setup`), which dd721601 does not contain, so the gate would refuse. No new candidate is made now; at build time
the release branch needs one no-app-change merge of exactly that int commit (plus F1), fingerprints rechecked, Main's
review and Paul's GO. This is a property of the safeguard, not of the guard's content.

## 2. First native build: operational readiness (WS-A02)

**Workflow:** `.github/workflows/mobile-build.yml`, `workflow_dispatch` on `release/closedtest`, inputs
`app=closedtest`, `platform=android|ios`, `checks_only=true|false`. Jobs and stops (each failure stops the run; nothing
falls back to another environment):
1. **Database stage** (no secret): the staging stage proven by its attestation (B′ for closedtest, ≤ 24 h, no later
   staging-db run); every app call works at the recorded stage (mobile-stage-compat).
2. **Target** (no secret): app/branch/secret placement (`secret-guard.sh`: closedtest only from `release/closedtest`).
3. **Build** (environment `eas`, Paul approves): Expo token present → `eas-app-env.sh closedtest` (EAS env
   `development`, channel `closedtest`, profile `closedtest`, refuses unless the env's Supabase URL is staging and no
   forbidden variable) → `secret-guard` → iOS entitlements from config → **signing credentials read-only check**
   (APP_STORE profile fits: `aps-environment`, `applesignin`) → type-check → unit tests → release bundling →
   **legal pages final and public** (`--mode fail`) → **website APIs answer at the app's origin** (staging for
   closedtest) → artwork → numbered migrations → feature scope → `checks_only` stops here → `eas build --profile
   closedtest --non-interactive --wait`.

**Costs:** checks-only runs, CI, local checks, fingerprints: free. `eas build` (non-checks-only): a cloud build (Paul's
build GO). `eas submit`/uploads: no EAS build credit, but an external action (Paul).

**Prepared requests (not dispatched):**
- Checks-only, after "legal pages ready": `gh workflow run mobile-build.yml --ref release/closedtest -f app=closedtest -f platform=android -f checks_only=true` (then `ios`). Paul approves `eas` ×2.
- Real builds, after Paul's build GO and a fresh `stage_attest` (Main dispatches at the int head that release/closedtest
  contains; nothing on staging-db afterwards): the same with `-f checks_only=false`, Android first, then iOS, within 24 h.

**Build numbers:** `appVersionSource: remote` + `autoIncrement`: EAS assigns versionCode / buildNumber (first build
for `app.matchslot.mobile`; no number in the repo). **Artifact verification (Aux, before any upload):** EAS build page
shows commit, profile `closedtest`, channel `closedtest`, runtime 0.9.0, the fingerprint above; Android `.aab`
(`bundletool dump manifest`: package, versionCode, permissions = INTERNET, VIBRATE, ACCESS_COARSE_LOCATION,
POST_NOTIFICATIONS, CAMERA and no READ_MEDIA/RECORD_AUDIO/FINE/BACKGROUND, **no `AD_ID`**; `targetSdkVersion` 36, Google's requirement for new apps since 31 Aug 2026); iOS: entitlements in the build log
(`aps-environment`, `applesignin`), `ITSAppUsesNonExemptEncryption=false`.

## 2a. Fresh pre-build database attestation (Paul, 20 Dec: never rely on an earlier attestation)

Purpose: the build's B′ gate accepts the staging stage only from an attestation **≤ 24 h old**, made at an int commit
**contained** in the build, with **no staging-db run after it**. Today's #428/#429 attestations are not used; one fresh
read-only `stage_attest` is run immediately before the builds.

**Preconditions (all true before step 1):**
1. `release/closedtest` has been moved to the Main-accepted candidate on Paul's GO, and its CI is green.
2. int is `9201bb0c` (or a later int commit that the build contains; any change means a new merge, review and GO).
3. No staging-db run is in progress or planned between the attestation and the last build (no `ct_094_refresh`, no
   backup, no migration). Main confirms none is queued.
4. Legal pages final and public; free checks-only has passed for the platform.
5. Paul is available for about 2 hours to approve each gate (attestation, then the build(s)), within 24 h.

**Procedure:**
| Step | Who | Action | Expected result |
|---|---|---|---|
| 1 | Main | Dispatch `staging-db.yml` at `9201bb0c`, `action=stage_attest` (read only) | run waits for approval |
| 2 | Paul | Actions → that run → Review deployments → tick `staging-db` → Approve and deploy | run starts |
| 3 | Main | Read the log line `STAGE ATTESTATION:` | `staging=0162 contiguous=yes applied=154 applied_sha256=4c4124b4…`; artifact `stage-attestation-<run id>-1` uploaded |
| 4 | Aux | Confirm `9201bb0c` is an ancestor of `release/closedtest` and protected paths are identical (as §1) | both true |
| 5 | Aux | Dispatch the real Android build (`checks_only=false`), then iOS when authorized; Paul approves `eas` | Database stage job: "proven" (B′ PASS) |
| 6 | All | **No staging-db run** until the last build's database-stage job has passed | — |

**Stop conditions:** any value different in step 3 (stage, count, sha), a staging-db run after step 1, the 24 h window
passing, or B′ reporting UNVERIFIABLE/contradicted: stop, do not retry the build, tell Paul; repeat from step 1 only
after the cause is known.

## 3. Environment matrix (WS-A03), from source

| Configuration | Staging app | Closed-test app | Production app |
|---|---|---|---|
| App identifier | `app.matchslot.mobile.staging` | `app.matchslot.mobile` | `app.matchslot.mobile` |
| Name / scheme | MatchSlot Staging / `matchslot-staging` | MatchSlot / `matchslot` | MatchSlot / `matchslot` |
| EAS profile / env | `staging` / development | `closedtest` / development | `production` / production |
| Backend project | staging `pwznauyi…` | staging `pwznauyi…` (only; `checkConnection` refuses others) | live `lgujfbwu…` |
| Update channel | `staging` | `closedtest` | `production` |
| Website API origin | `staging.matchslot.app` | **today `matchslot.app` (defect F1)**; after F1 `staging.matchslot.app` | `matchslot.app` |
| Auth redirect | `matchslot-staging://auth-callback` | `matchslot://auth-callback` (in staging Redirect URLs, G1) | `matchslot://auth-callback` (live project, R5) |
| Push | on (EXPO_PUBLIC_PUSH, staging) | **off** (channel gate: no prompt, token, registration) | per release approval |
| Photos | on | on (approved for closedtest) | not approved yet |
| Camera ("Take a photo") | needs a new binary (builds 4/5 lack it) | in the binary | in the binary |
| Payments | off | refused (feature scope) | off |
| Crash reports (Sentry) | on, environment `staging` | on (shares `development`), environment **`closedtest`** (F4) | **off**: DSN absent unless repo variable `LIVE_CRASH_REPORTING` = `on`; would be `production` |
| Legal links | `matchslot.app/privacy|terms|delete-account` | same | same |
| Support | `matchslot.contact@gmail.com` | same | same |
| Distribution | EAS internal (APK / ad hoc) | Play closed testing (.aab) / TestFlight | stores |

**Proving the binaries:** artifact checks in §2; then on the phones the first-launch checks in §7 (name, no
notification prompt, sign-in returns to MatchSlot, a photo upload works — that last one exercises the API origin).

## 4. Android signing and .aab checks (WS-A04)
- **Signing:** EAS upload keystore for `app.matchslot.mobile` (JKS, default, created 19 Dec 11:16Z; checks-only #39
  read it). With **Play App Signing**, Google signs the delivered app; the EAS key is the upload key. Nothing open.
- **Google sign-in:** browser PKCE to `matchslot://auth-callback`; no SHA-1, no Android OAuth client. G1/G3 done.
- **Permissions:** camera asked only on Take a photo; photo picker without permission; POST_NOTIFICATIONS declared but
  never requested while push is off; coarse location only on Near me.
- **Before upload:** §2 artifact verification; Play Console accepts the bundle signed with the registered upload key
  (first upload registers it).
- **Paul (only if wanted, read-only):** Play Console → MatchSlot → Test and release → **App integrity** → App signing:
  after the first upload it shows "Releases signed by Google Play". Nothing to change.

## 5. iOS signing and TestFlight (WS-A05)
**Proven:** distribution certificate valid to 2027-11-13; APP_STORE profile for `app.matchslot.mobile`, active,
entitlements `aps-environment`, `beta-reports-active`, `applesignin` (#40); Sign in with Apple key associated with
`app.matchslot.mobile` (A3); Apple client IDs in staging Supabase (A1); `APPLE_CLIENT_ID` deployed (A2, #424 41/41);
export compliance exempt in the build; app record "MatchSlot: Book Courts & Play" (S8).
**Only on the real build:** signing succeeds; upload accepted; processing; Apple sign-in, Google return, deletion.

**Sequence:** EAS build done → Aux verifies (§2) → Paul: `npx eas-cli@latest submit --platform ios` (Windows, select
the posted build, reuse the ASC API key) → "Submitted" → App Store Connect → TestFlight: build "Processing" (10–60 min)
→ "Ready to Submit"/"Testing" → Internal group (Paul) → TestFlight app on the iPhone 11 → Install.

| Problem | What it means | What to do |
|---|---|---|
| Signing mismatch / profile missing capability | profile changed since #40 | do not regenerate blindly: Paul runs `eas credentials` (closedtest, iOS) and lets EAS sync; re-run checks-only |
| Upload rejected (version/build exists) | build number reused | rebuild (autoIncrement takes the next) |
| Processing > 2 h | Apple delay | wait; check email from Apple for an invalid-binary notice |
| "Missing Compliance" | key not read | answer "None of the algorithms" (exempt) once in TestFlight |
| Build not shown to tester | not in the internal group | TestFlight → Internal Testing → add the build to the group |
| Apple sign-in fails | client ID or key | Main checks Supabase Auth logs (audience `app.matchslot.mobile`) |
| Google return opens the wrong app | staging app also installed? both have distinct schemes | check the scheme in the sign-in URL is `matchslot://`; uninstall nothing; report |

## 6. Store packages (WS-A06 – A08)
**Google Play application content — consolidated for Paul (no change to decided answers):**
App access: restricted → reviewer sign-in (STORE-093 §8, reviewers only) · Ads: No · Content rating: as STORE-093 §4
(user interaction Yes; location sharing No; digital purchases No) · Target audience: 18+ · Government: No ·
Financial features: none (booking/lesson payment *records* are not financial features; nothing is paid in the app) ·
Health: none · Data safety: STORE-093 §5b (Personal info incl. **Other info** = 18+ answer, sports, levels; Purchase history Yes = booking/lesson payment records; User payment info No;
photos optional; messages = game and lesson chat; Device ID not linked in this build) · UGC: chat, photos, notes —
report on every message/player/game/coach/club, block, automatic photo screening; human review of reports **without a
promised time** · Account deletion: in app + `https://matchslot.app/delete-account` (bookings, payment records, lessons and lesson chat, and reports are kept without the name) · Privacy policy:
`https://matchslot.app/privacy` · Category: Sports.

**Discrepancies found (documentation only):**
1. STORE-093 §3 says Android location "coarse/fine"; the build declares **coarse only** (fine is blocked). Correct §3.
2. Release notes and TestFlight "What to Test" invite testers to "follow your lessons / My lessons and the lesson chat";
   99tests testers have no lessons (ct-094 coaches have no clients). Use the tester-specific text in TESTER-PACKAGE.
3. The full description's "MatchSlot checks every coach before they are listed" is true only with 0162 (now on
   staging); keep it, and keep 0162 a precondition of the closed test.

**Listing quality (A07):** name, short/full description, icon 512 (RGBA) and feature graphic exist and are READY. Phone
screenshots do **not** exist yet as final assets: the set must be captured from the closed-test build with the demo
reviewer account (synthetic data), per STORE-093 §6 (8 screens; #8 Profile must show the simplified photo sheet).
Nothing to regenerate tonight; capture during Paul's device session.

**Apple (A08):** name, subtitle, keywords, promotional text READY (STORE-093 §2); privacy per §5b; age rating per §4
(18+ override if offered); support URL `https://matchslot.app/support`, privacy `…/privacy`.
**Reviewer instructions** (credentials only in the store's private sign-in field): STORE-093 §8 / Main's text: sign in
with email + password → Courts → "Cedars Sports Club (demo)" → a free time → Reserve (pay at club) → Bookings → cancel;
Games → the demo padel game and its chat; Home → Find a coach; Profile → Coach workspace; report from any message,
game, coach or club; Profile → Account and privacy → Delete my account (do not delete the reviewer account).
**Stages:** internal TestFlight (no review) → external TestFlight (Beta App Review; What to Test, feedback email,
privacy URL, reviewer sign-in) → public App Store (a separate **production-profile** build on the live database; never
this closed-test build).

## 7. Permissions vs disclosures (WS-A09)
Camera only on Take a photo (P1 text = legal text); picker without library permission; no microphone; location coarse,
when in use, optional; no notification prompt in the closed test; Apple privacy manifest = §5b (I1 PASS). No permission
exists only for a future feature except `POST_NOTIFICATIONS`/push entitlement, which are inert in this build and
needed by the same binary family later (declared, never requested). Device checks: DEVICE-ACCEPTANCE-093 rows C5, D3, D4.

## 8. Issue handling after the first builds (WS-A14)
| Category | Usual fix | New native build? |
|---|---|---|
| Wording, docs, listing | docs / store listing update | no |
| Website page or API | website deploy (Main, GO) | no |
| Database rule or data | staging migration / fixture (Main, GO) | no, unless the app needs a new stage contract |
| App JS (screens, logic, origins) | OTA on channel `closedtest` (GO), **only if the fingerprint is unchanged** | no |
| Native config (permissions, plugins, entitlements, SDK, icons, app.json native fields, package versions) | new binary | **yes** (fingerprint changes) |

Procedures: failed Android/iOS build → read the failing step; precondition failures stop before EAS; fix on a branch,
review, re-run checks-only. Wrong environment in a built app → do not upload; rebuild after the fix. App installs but
cannot sign in → Main reads Auth logs (redirect URL, provider); app-side only if the return URL is wrong. Legal link
fails → Main's legal site (no app change). Store rejection for missing info → update the console form; no build.
Significant defect during the test → triage (TESTER-PACKAGE §4), fix route as above, every publication on Paul's GO.

## 9. Findings
| # | Severity | Finding | Status |
|---|---|---|---|
| F1 | **Blocker (fixed)** | The closed-test binary picks its website API origin from the bundle ID (`installedVariant` = production), so it would send **profile-photo upload/removal, iOS Apple account deletion (token revocation), Apple token capture, Activity web links and desk invite links to `https://matchslot.app`**, which serves only the legal pages (all API paths → 307 `/support`), while its database is staging. The build's API-origin check probes staging for closedtest, so the gate cannot catch it. | Fix prepared (JS only, fingerprints unchanged): `serverVariant` = staging for the live bundle on the closedtest channel. Committed on Paul's GO as `bfacc8c0` (server variant = environment of the connected database); Main **ACCEPT** 20 Dec 09:33Z; in c3/c4 |
| F2 | Medium (process) | B′ containment means a no-app-change merge of the then-int head is needed right before the builds (§1) | done: c3 contains int `9201bb0c` (Main ACCEPT); fresh attestation procedure §2a |
| F3 | Low | STORE-093 §3 location row said coarse/fine | corrected in STORE-093 (docs branch) |
| F4 | Medium | Closed-test crash reports were filed under environment `production` (live bundle ID) in the one Sentry project; they would mix with real production reports once live reporting is on | Fixed on Paul's decision: environment `closedtest` for the closedtest channel (`50930596`, `614a0665`); in c4; Main ACCEPT 20 Dec 10:30Z |
| F5 | Info | Payments choose their server by bundle ID too; payments are refused for closedtest, so no effect now. Fix together with F1 if payments are ever approved for the closed test | note |

## 10. Timelines (WS-A16) — no dates where Google or Apple decide

**Android** (owner in brackets)
1. Legal pages final and live (Paul decisions + counsel; Main publishes on GO AUTH-LEGAL-WEB).
2. F1 approved and merged into a successor with the final int commit (Paul GO; Aux prepares; Main reviews) → release/closedtest moved (Paul GO).
3. ct-094 created and verified (Paul GO; Main).
4. Free checks-only android (Paul GO + `eas` approval; Aux).
5. Build GO (Paul) → fresh `stage_attest` (Main; Paul approves) → Android build (Aux; Paul approves `eas`).
6. Artifact verification (Aux).
7. Play closed-testing track: app content, testers list, India + Lebanon, upload, **review** (Paul; Google decides the time).
8. Paul's A17 acceptance (Paul).
9. 99tests: email list, opt-in link, onboarding (Paul ↔ 99tests; **planned start 26 Dec**, subject to Google Play availability).
10. 14 consecutive days with ≥ 12 testers opted in (99tests testers; Main/Aux triage).
11. Production-access application (Paul; Google decides) — the production app is a separate production-profile build on the live database.
12. Public release authorization (Paul).

**iOS** (independent of 99tests)
1. Legal pages (as Android 1) — required for external TestFlight and Apple review; internal TestFlight needs no review, but the build gate still requires the legal pages.
2. Same successor and checks-only ios.
3. Build (shares the fresh `stage_attest` with Android if within 24 h and no staging-db run between).
4. Artifact verification → EAS Submit (Paul) → processing (Apple) → internal TestFlight → Paul's iPhone 11 acceptance.
5. External TestFlight if wanted (Beta App Review, Apple decides).
6. Public App Store: a production-profile build on the live database, after Android's production readiness (Paul).

**iOS can progress independently** once the legal pages exist: it needs no tester recruitment and no Google review.

## 11. Release scope: coaching in the closed-test candidate (recorded 20 Dec, Paul)

No new coaching functionality enters this candidate. What testers get, and why:
| Coaching part | In the closed-test build | Reason |
|---|---|---|
| Find a coach (list, filters, profile, offerings, prices, weekly times) | **Available** | Shipped feature; six test coaches (ct-094) |
| Contact a coach (WhatsApp) | Feature present; **not usable in the test** | Test data: the ct-094 coaches have no WhatsApp number (decision C1); shows "This coach has not shared a contact number yet." |
| Players booking a lesson in the app | **Does not exist (by design)** | Player and coach agree lessons directly; the coach records them |
| Coach workspace (clients, client link code, record lesson, payments recorded, attendance) | Present in the app; **not exercised** | Testers cannot become coaches (applications go to the real admin queue); test coaches have no clients (verify check 11) |
| My lessons and lesson chat (player side) | Present; **empty for testers** | Appears only when a coach records a lesson for that player |
| Report this coach | **Available** | Shipped (0116) |
Later, outside this candidate: C1 (one test coach with a number Paul controls), on Paul's decision.


## 12. Release-branch advancement, build and submission sequence (prepared 20 Dec; nothing executed)

### 12.1 Authorization Paul gives (only after Main's formal ACCEPT of c4 and green Mobile CI)
Exact text to send:
> **GO release/closedtest dd721601 → 614a0665.** Fast-forward only, no other change.

What Aux then does (the only operation):
```
git fetch origin
git rev-parse origin/release/closedtest        # must print dd721601ca3019375884bd263c4ce3f1aa75da0d
git merge-base --is-ancestor dd721601ca3019375884bd263c4ce3f1aa75da0d 614a06659527c104df4e3a9cd164dc2a31fd04f0   # fast-forward
git push origin 614a06659527c104df4e3a9cd164dc2a31fd04f0:refs/heads/release/closedtest   # refused if not a fast-forward
git ls-remote origin refs/heads/release/closedtest  # must print 614a0665…
```
Expected: tree `e137f17f…`; CI on the branch green (Mobile, Website, Workflow). If the branch is not at `dd721601`, stop
and report. Undo, if ever needed: only on Paul's GO (a move back is a non-fast-forward and needs a new decision).

### 12.2 Remaining sequence (each line is a separate authorization unless stated)
| # | Step | Who | Authorization | Cost | Expected |
|---|---|---|---|---|---|
| 1 | Legal pages final and public at matchslot.app | Paul decisions; Main | GO AUTH-LEGAL-WEB | free | privacy, terms, delete-account final, indexable |
| 2 | Move release/closedtest (12.1) | Aux | GO release/closedtest | free | 614a0665 |
| 3 | Configuration checklist (12.3) | Paul + Aux | none (read only) | free | every row as expected |
| 4 | Checks-only Android (`checks_only=true`) | Aux | GO checks-only; Paul approves `eas` | free | stops before `eas build`; all gates green (legal `--mode fail`, API origin staging) |
| 5 | Build GO | Paul | **GO build android** | one EAS cloud build | — |
| 6 | Fresh `stage_attest` at `9201bb0c` (§2a) | Main | Paul approves `staging-db` | free | `staging=0162 … 154 … 4c4124b4` |
| 7 | Android build (`checks_only=false`) within 24 h of step 6, no staging-db run between | Aux | Paul approves `eas` | the build | database stage "proven"; `.aab` produced |
| 8 | Artifact check (§2): commit 614a0665, profile/channel closedtest, runtime 0.9.0, fingerprint `d86296ce…`, manifest permissions | Aux | none | free | all match |
| 9 | Refresh fix `54935afa` → int, then first refresh on it (order agreed with Main, #517) | Main | Paul's GO / approval | free | refresh PASS; testers' slots untouched |
| 10 | Play Console: app content, Data safety (STORE-093), closed-testing track, countries India + Lebanon, testers list, upload `.aab`, send for review | Paul | his own action (external submission) | — | "In review" |
| 11 | Paul's A17 acceptance (DEVICE-ACCEPTANCE-093) on the Play-installed build | Paul | — | — | rows pass |
| 12 | Opt-in link into the onboarding package; send to 99tests | Paul | his own action | — | testers opt in; target 26 Dec, subject to Google |
| 13 | iOS (TestFlight), if and when decided: checks-only iOS, build GO, attestation still within 24 h or a new one, upload | Aux / Paul | separate GOs | one build | — |

### 12.3 Consolidated configuration checklist (before step 4; read only)
| # | Item | Where | Expected | Who |
|---|---|---|---|---|
| C1 | **`LIVE_CRASH_REPORTING`** | GitHub → repo Settings → Secrets and variables → Actions → **Variables** | **absent, or any value other than `on`** (production crash reporting off; the store app build deletes a stray DSN) | Paul (Aux cannot read variables through this session) |
| C2 | Crash environments in the candidate | `closedTestServer.test.ts` (CI) | staging → `staging`, closedtest → `closedtest`, pilot/live → `production` | Aux (CI) |
| C3 | Push off for closed test | `lib/push/switch.ts` gate + feature-scope (build) | no permission prompt, no token | Aux (build gate) |
| C4 | Payments refused for closed test | feature scope (build) | refused | Aux (build gate) |
| C5 | Photos approved for closedtest | `release/requirements.json` | `approvedFeatureApps`: photos `["staging","closedtest"]`, push `["staging"]` only, no payments (read at 614a0665) | Aux |
| C6 | Supabase staging Redirect URLs | Supabase (staging) → Authentication → URL Configuration | contains `matchslot://auth-callback` (G1) | Paul (done 19 Dec; recheck) |
| C7 | Google sign-in for any account | staging consent screen, email + profile scopes only | works for a non-listed account (G3, verified) | — |
| C8 | Staging email rate limit | Supabase (staging) → Rate Limits | 30/hour (unchanged) | Paul |
| C9 | Website API origin for closedtest | build gate `check-api-origin` | `https://staging.matchslot.app` answers | Aux (build gate) |
| C10 | Legal pages | build gate `--mode fail` | final and public | Main/Aux |
| C11 | Staging database stage | §2a attestation | 0162, 154 applied, `4c4124b4…` | Main |
| C12 | No staging-db run queued between attestation and last build | Actions → Staging database | none pending | Main |
| C13 | ct-094 data | `ct_094_check` (read only, optional) | 6 clubs, 6 coaches, games upcoming | Main |
| C14 | Reviewer/owner/admin credentials | — | never in tester materials (ONBOARDING Part B checked) | Paul |
| C15 | **EAS build allowance** (restored 21 Dec, Paul) | expo.dev → your account → Billing → Usage (or Settings → Usage) | at least **4 builds** left this billing period (2 closed test + 2 new staging, STAGING-097 §2) on the account that owns project `e55084d2…`; a build that cannot start because the allowance is used up costs a day | Paul (read only; Aux cannot see the account) |

## 12b. Joint build window: Android + iOS on one attestation (Paul, 21 Dec; proposed to Main on #517)
Both builds from the frozen `bc699b09`, under **one** fresh `stage_attest`, if both are ready and the EAS allowance has
≥ 2 builds (C15). **No test-data refresh correction between them.**
1. Legal verified by Main (`check-legal-pages --mode fail` green) → 2. checks-only Android and iOS (free; Paul approves
`eas` twice) → 3. Paul: allowance ≥ 2, `GO build android closedtest bc699b09` (+ `GO build ios closedtest bc699b09` if
wanted) → 4. Main: one `stage_attest` at `9201bb0c` (Paul approves `staging-db`) → 5. Aux: Android build, then iOS
build, both within 24 h; **no staging-db run of any kind until both finish** → 6. Aux posts "both done, database stage
proven" → only then `GO int refresh-balance` and R1.
**Why the order matters (guard, not compatibility):** the refresh fix changes only `ct-094/refresh.sql`, its hash, tests
and docs — no migration, no `mobile/` file; the app is unaffected. But B′ (`stage-attestation-check.mjs`, closedtest
B-check) requires the attested run's commit to be *contained* in the built commit; after the fix, int's head is not in
`bc699b09`, so a later attestation would refuse `bc699b09`. The remedy is a no-app-change merge (new commit → Main's
acceptance → Paul's GO); the rule is never relaxed. Building both before the refresh avoids it.

## 13. Android configuration matrix — closed-test build `614a0665` (WP-A02; read from source 20 Dec, Aux)

Resolved with `expo config --type public` (`EAS_BUILD_PROFILE=closedtest APP_VARIANT=staging`, as EAS runs it), `eas.json`,
`eas-app-env.sh`, `lib/*`. "Gate" = a build step that refuses the build if the value is wrong.

| Item | Value | How it is enforced |
|---|---|---|
| Package | `app.matchslot.mobile` | `app.json`; `closedTestServer.test.ts` resolves it; verify_aab |
| Display name | `MatchSlot` | `app.config.ts` (live identity for the closedtest profile) |
| Build profile | `closedtest`: store, app-bundle, `autoIncrement`, EAS env `development` | `eas.json`; `eas-app-env.sh closedtest` |
| Channel / runtime | `closedtest` / `0.9.0` (policy appVersion) | `eas.json`; verify_aab reads both from the manifest |
| Version / versionCode | `0.9.0` / assigned by EAS (`appVersionSource: remote`, auto-increment; first build for this package) | EAS; recorded at the artifact check |
| Signing | EAS-managed Android upload keystore for `app.matchslot.mobile` (JKS, default) | `eas-credentials-check.mjs` (Android only for an Android build); verify_aab prints the certificate SHA-256 |
| Backend | staging Supabase `pwznauyioqykdwodwpvx` only | `eas-app-env.sh` WANT=staging; `checkConnection` refuses any other pairing at runtime; verify_aab: bundle has staging ref, never live |
| Website API origin | `https://staging.matchslot.app` (F1: from the connected database) | `serverVariant`; `closedTestServer.test.ts`; build gate `check-api-origin` |
| Auth callback | `matchslot://auth-callback` (scheme from config; in staging Redirect URLs, G1) | `lib/authRedirect.ts` |
| Legal URLs | `https://matchslot.app/{privacy,terms,delete-account}` (public pages, never the API origin) | `lib/legal.ts`; build gate `check-legal-pages --mode fail` |
| Support | `matchslot.contact@gmail.com` | `lib/brand.ts` |
| Crash reports | on (shares the `development` DSN), environment `closedtest` (F4) | `crash.ts`; real-config test |
| Push | off: no prompt, token or registration on the `closedtest` channel | `pushOn()`; feature-scope (build) |
| Photos | on: upload/remove to the staging website | `approvedFeatureApps.photos` incl. `closedtest` |
| Payments | refused | feature scope (build); `PAYMENT_SERVER_BY_APP` has no closedtest server |
| Deep links | only the `matchslot` scheme; no http/https app links, no associated domains | config; verify_aab |
| Permissions (app's own) | INTERNET, VIBRATE, ACCESS_COARSE_LOCATION; libraries add POST_NOTIFICATIONS, CAMERA; FINE/BACKGROUND location, media, audio, storage removed | `check-native-config.sh` A1/L1 (CI); verify_aab on the merged manifest |
| Network | HTTPS only; no cleartext, no custom network security config | verify_aab |
| Debug / test tools | off: `isTestBuild(dev=false, channel closedtest, variant production)` = false; release bundle excludes sample/e2e/push-diagnostic code | `lib/testBuild.ts`; `check-release-excludes.sh` (CI) |
| Secrets | only public values (anon key, DSN, update URL) in the bundle; service-role, secret keys, tokens never | `secret-guard.sh`, `eas-app-env.sh` forbidden list; verify_aab secret scan |
| Source maps | not uploaded for closedtest (token deleted, `SENTRY_DISABLE_AUTO_UPLOAD=true`; staging-only) | `eas-app-env.sh`. Consequence: closed-test crash stacks are minified (accepted; reproduce on staging) |

**Production isolation.** A closedtest binary cannot reach production services: the live database is refused by
`checkConnection`, the API origin follows the database (F1), payments have no server, and crash reports are filed
under `closedtest`. **Android is independent of Apple:** the credentials check reads only Android credentials for an
Android build; iOS entitlements run only for `platform=ios`.

**Gap found (test only, not a defect):** no unit test pins `isTestBuild` for the `closedtest` channel (the logic is
right by reading). Added on `aux/094-hardening-tests` for the next candidate; not in c4.

Sign-off: Aux 20 Dec, from source at `614a0665`. Re-confirmed on the real `.aab` by verify_aab (§15).

## 14. Android build sequence — exact inputs, outputs and stop conditions (WP-A03)

| # | Step | Exact action | Expected | Stop if |
|---|---|---|---|---|
| 1 | Candidate accepted | Main ACCEPT of `614a0665` on #517 | — | any finding |
| 2 | Release branch | Paul: **`GO release/closedtest dd721601 → 614a0665`**; Aux runs §12.1 | `ls-remote` shows `614a0665`; CI green on the branch | branch ≠ `dd721601` before the push; push refused |
| 3 | Configuration | §12.3 rows; Paul checks C1 `LIVE_CRASH_REPORTING` | all rows as expected | any row differs |
| 4 | Checks-only (free) | `gh workflow run mobile-build.yml --ref release/closedtest -f app=closedtest -f platform=android -f checks_only=true`; Paul approves `eas` | every step green up to "checks_only stops"; no `eas build`. B′ may warn UNVERIFIABLE (allowed only in checks-only) | any gate red (legal `--mode fail`, API origin, credentials, feature scope) |
| 5 | Build GO | Paul: **`GO build android closedtest 614a0665`** | — | — |
| 6 | Fresh attestation | Main: `staging-db.yml` at int `9201bb0c`, `action=stage_attest`; Paul approves `staging-db` | `STAGE ATTESTATION: staging=0162 contiguous=yes applied=154 applied_sha256=4c4124b4…` | any value differs; any other staging-db run starts afterwards |
| 7 | Build | same command with `-f checks_only=false`, within 24 h of step 6; Paul approves `eas` | database-stage job prints "Database stage PROVEN …" (B′: contained commit); `eas build` queued; one build page on expo.dev | B′ UNVERIFIABLE/contradicted (never retry blindly: find the cause) |
| 8 | Artifact | download the `.aab` from expo.dev; §15 | verify_aab exit 0 | any FAIL |
| 9 | Internal testing | PLAY-CONSOLE-094 §0 | Paul installs from Play | install fails |

**Build numbers:** `appVersionSource: remote` + `autoIncrement`: EAS stores the Android versionCode for
`app.matchslot.mobile` and increments it per build; the first build takes EAS's initial value. The number in the repo is
not used. A failed or abandoned build can still consume a number; Play only requires each upload's versionCode to be
higher than the last uploaded one.

**Cost:** checks-only and CI are free. Each real build uses the EAS plan's build allowance or is billed per build;
Aux cannot read the plan from here. **Paul: expo.dev → Account → Billing → Usage** shows what remains. One Android build
is needed for 26 Dec; iOS is a separate, later decision.

**Attestation (verified in `stage-attestation-check.mjs`):** only the *latest* staging-db run must be ≤ 24 h old; the
recorded run (#423) only has to match the applied set (`4c4124b4…`). So step 6 needs no new stage record and no int
change. Any staging-db run after step 6 (refresh, check, audit) becomes the "latest" and must also satisfy B′; at a
commit not in the build (e.g. `54935afa`) it blocks the build. Hence: no staging-db run between steps 6 and 7.

## 15. Android artifact verification (WP-A04)

Tool: `mobile/scripts/release/verify_aab.py` (branch `aux/094-aab-verify` `b3e7ce79`; standard library + `keytool`).
```
python3 -I mobile/scripts/release/verify_aab.py MatchSlot-closedtest.aab \
  --cert-sha256 <upload certificate SHA-256 from expo.dev → Credentials → Android → app.matchslot.mobile> \
  --manifest-out artifact-manifest-android.json
```
Checks (27 on the test bundle): package, versionName, versionCode; target API ≥ 36 and minSdk reported; exact
permissions, no AD_ID / media / audio / fine or background location / storage; Advertising ID answer; expo-updates channel,
runtime, update URL; staging-only database in the JS bundle and embedded config; not debuggable; no cleartext;
exported components listed; only the `matchslot` scheme; no ad SDK classes in dex; every 64-bit native library 16 KB
aligned (Google Play: new apps and updates targeting Android 15+ since 1 Nov 2025); no secrets in the bundle or assets;
upload certificate equals EAS's. The manifest JSON holds the file's sha256, size and every result.

**Same file everywhere:** the sha256 in the manifest is recorded on #517. The file uploaded to internal testing is that
file; promotion to closed testing reuses the **same release** in Play (no new upload, no rebuild). Play's App bundle
explorer shows the version code to match.

**Limits, stated:** the tool was proven on synthetic bundles and a jarsigner-signed bundle (27/27), and its ELF reader
matches `readelf` on real libraries; it has not yet read a real EAS `.aab`. On the first real file, Aux reads each line
against the EAS build page before declaring PASS.
