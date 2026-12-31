# MatchSlot 0.9.0: morning handover, 13 Dec (Aux)

**In one paragraph.** The final integrated candidate is **p9 (#456, code head `0d33730d`)**: p8 plus tonight's corrections and Main's
fix for the Saturday price journey. Its backend is Main's #441 final `6c1b7da5`, attested again from an empty database.
Every automated suite passes, and every deliberate-breakage control is caught. Native fingerprints are unchanged from p8, so
no native change was introduced. Nothing was merged, frozen, built, published, migrated, deployed or activated. On 0.8.0, the
corrected update is on both phones; the date fix is **not closed** until you report D1–D4 (session 0 below).

## 1. Exact commits and fingerprints

| Item | Value |
|---|---|
| **Candidate** | `cand/090-app-p9` code head **`0d33730dbb79aba92bd1ba829d1efe68f4205c0c`** (#456, DO NOT MERGE); the commit after it adds these documents only. Matrix on `ba760eff`; since then only the guard fix (`6526787f`, `c524991e`), re-qualified by the full local `checks` job and CI |
| Previous candidate | p8 #454 `6855d76c` (preserved) |
| **Backend** | Main's #441 **`6c1b7da5ecd16070fe664cd9948bf312e9d29806`**; drafts as at `b65541aa` |
| Draft hashes | 14/14 equal `docs/club/090/backend-manifest-090.json` |
| Schema fingerprint | **`bf891d4ddf74de03feca33454adcbdbd`** (fresh 0135 + 14 drafts) = manifest |
| Native contract | 82 operations, 83 signatures, PASS |
| Native fingerprints | live **`3b4eb563`**, staging **`ec72cce4`** (= p8; per platform, local: iOS `9cb61df0`, Android `8e1d3317`) |
| 0.8.0 on the phones | `build/080-c9` = `31002d48`; update groups iOS `58c96d89`, Android `53e289d5` (runs #67/#68) |

## 2. CI on p9

Head `0d33730d` (#456). All runs completed.

| Check | Result | Class |
|---|---|---|
| checks (2 runs: type check, 3736 unit tests, release excludes, native config, release node tests, bundles) | success | PASS |
| layout (2 runs) | success | PASS |
| web (2 runs) | success | PASS |
| browser-journeys (started 03:22 Beirut: the target day was **Saturday 19 Dec**) | success | PASS |
| database-regression | success | PASS |
| credentials, Vercel preview | success | PASS |
| stage-compat (3 runs) | failure: app 51 and website 60 calls **missing** at staging's 0135; **0 regressions**; the s7 parts 0 missing | EXPECTED STAGE-INCOMPATIBILITY |

Earlier heads, for the record: on `ba760eff`, `checks` failed (the workflow named the push switch); on `1e072df7`, it
failed on a type error in my new test. Both are fixed. The full `checks` job now runs locally, step by step, before every
push (`CI CHECKS (local): PASS`).

## 3. Local qualification on p9 (clean checkout, no untracked environment files)

| Suite | Result | Class |
|---|---|---|
| App tests | 3736/3736 | PASS |
| Website tests | 2410 + 1 skipped (pre-existing) | PASS, 1 SKIPPED |
| Type check, native config, shared copies, bundles, release excludes, the six release node tests, brand exports, staging clean-up | all pass | PASS |
| Layout checks | every size OK | PASS |
| Database matrix (55 suites) | 55/55: portal 143, access matrix 590, decisions 30, races 21, scale 23, cancellation abuse 13, DB enforcement 0 failing | PASS |
| Core database suite (with drafts) | 407/0 | PASS |
| Browser journeys + 7 controls | all 0 FAIL; controls caught | PASS |
| Price journey: 7 weekdays, 23:55 / 00:05 Beirut, ×5, reordered, control | all PASS; control caught | PASS |
| Club journeys | 210/0 | PASS |
| Player journeys | 157 passed, **6 skipped** | PASS, 6 SKIPPED |
| Lost-response recovery L1–L10 + 3 controls | 10/10, 3 caught | PASS |
| Deliberate-breakage controls | Main 59 caught/0 missed; Aux 9/9 | PASS |
| stage-compat | 0.9.0 calls at staging's 0135 | EXPECTED STAGE-INCOMPATIBILITY |
| Screen readers, push, map tiles, stores, cold start | — | REQUIRES PHYSICAL DEVICE |

**What changed tonight (code, each small and tested):**
- **Dates (WS6).** Desk screens, Bookings and the booking page left open kept stale "now" states: confirmed after the end,
  free cancellation after the cutoff, check-in actions, "now HH:MM". They now refresh every minute.
- **Accessibility (WS9).** On Android, TalkBack could reach the app behind the age gate and the welcome step; it can't any
  more. Courts now announces its map and location errors.
- **Release guard (WS13).** A feature or test switch set in the publishing step's own environment now stops publication.
  The 0.8.0 gap is closed for 0.9.0.
- **Recovery proof (WS5).** A deterministic test proves exactly-once booking when the answer is lost. Three breakage
  controls are caught.
- **Saturday price journey (WS3).** Main's fix, verified independently.

**One correction to my own earlier report:** on the first p9 head, CI's `checks` failed. My first version of the runner check
named the push switch inside the workflow, which the release-excludes check refuses. Locally I had read only the bundling
line of `check:bundle`, which does not run that check. The fix moved the check into the guard script. Every CI `checks` step
now runs locally, step by step.

## 4. 0.8.0 status (register corrected)

- **Published:** #448 (`31002d48`), preflight #67 and publication #68 both succeeded. Both phones show Code: Update
  (Android build 3, iPhone build 4).
- **Date rollover:** open until your D1–D4 (session 0).
- **Fixtures:** cleanup **completed** (#355, #356, #358, #359: 5 accounts, 2 clubs, 16 bookings, 8 games removed).
  **Unrelated-data preservation: pending** Main's review of the two census discrepancies.
- **Do not sign in to any 0.8.0 fixture account.** Rows 1.5 (price change) and 8.1–8.2 (lost answer) move to 0.9.0.

## 5. Remaining blockers

| # | Blocker | Who |
|---|---|---|
| B1 | D1–D4 on the corrected 0.8.0 | Paul (session 0) |
| B2 | Census discrepancies (unrelated data preserved?) | Main |
| B3 | 0.9.0 scope freeze of p9 | Paul |
| B4 | Promotion: drafts → numbered migrations 0136–0149 (the build refuses until then) | Main, Paul's authorization |
| B5 | Staging database to s8; 0.9.0 fixtures `dfx-090` and `dfx-090-club.1` | Main, Paul's authorization |
| B6 | Builds (Android, iOS) | Paul's authorization (§7) |
| B7 | Map privacy manifest checked in the first .ipa; map device rows (critical ones decide) | Paul |
| B8 | Push: icon choice, credentials, server sender, activation | Paul + Main (§9) |
| B9 | Store: production legal pages live, support email (DNS E1) and support page, reviewer demo club and accounts on live, lawyer review of privacy text and map disclosure | Paul + lawyer |
| B10 | Merge target: p9 is a proposal on `int/pilot-26nov-staging`; nothing merged | Paul |

## 6. Your phone sessions, in order
One sequence. Each session is 15–30 minutes and needs only what the sessions before it set up. The rows are defined in the
documents named; this list is the order to run them. Screenshots are named `<row>-<A17|iP>`, one folder per session.
**Never during a session:** a merge, a migration, a fixture change or an update, unless that session's own authorization
names it.

### Now, on 0.8.0 (no authorization needed)

| # | Session | Time | Rows | Pass when |
|---|---|---|---|---|
| 0 | **Date rollover on the corrected 0.8.0** (both phones show Code: Update) | 10 min this morning | **D2** first: the app was left in the background overnight. Open it: Courts, Home and Find a game show today (13 Dec) at once, without closing the app. Then **D3**: pick a day 3 days ahead on Courts; it stays selected after the next midnight. **D4**: Post a game, choose today and a late time; after midnight the day moves to the new today and the time is cleared. **D1** (Courts left open on screen across midnight: "Today" moves within a minute) needs a midnight: tonight | Any screen showing yesterday as "Today" = FAIL (send a screenshot). The real-device defect stays **open** until you report D1–D4 |

Do not sign in to any 0.8.0 fixture account: they were removed on 12 Dec.

### After the 0.9.0 builds are installed (needs: freeze, Main's promotion to s8, the 0.9.0 fixtures, builds; §7)

| # | Priority | Session | Time | Rows (document) |
|---|---|---|---|---|
| 1 | Install | 0.9.0 installed | 10 min | About: 0.9.0 / runtime 0.9.0 / staging / Built-in; your sign-in survives (`BUILD-PROCEDURE-090.md` §5) |
| 2 | **1. Booking safety** | Reservations that cannot double | 25 min | **R1–R6** (`RECOVERY-QUALIFICATION-090.md` §3): offline, kill during Reserve, triple tap, a second Reserve while one is unconfirmed. Then double tap and **two phones, one court** (Group B / P). Main checks the database after |
| 3 | **2. Financial integrity** | Receptionist's money | 30 min | **F1–F6, F8, R-L1** (`DEVICE-ACCEPTANCE-090.md` Groups F, R): cash, card, part payment, void, lost answer at Collect, blind drawer close, no refunds on the phone |
| 4 | **2. Financial integrity** | Manager and owner money | 20 min | **F7, F9, F10, R-O2**: weekly totals equal the website's; 93-day window for managers; owner sees all |
| 5 | **3. Security and isolation** | Who sees what | 25 min | **C1–C8, R-X1, R-P1, R-L2**: receptionist vs manager, other club invisible, a player has no desk, role removed while a screen is open (Main's fixture step), account switch staff → player |
| 6 | **4. Club functionality** | A receptionist's day | 25 min | **K1, K3, K4, K5, K6, K7, K9** (Group B): walk-in, move refused, arrival late, lost answer at Book, the list with "now", find a customer three ways, cancel with a reason |
| 7 | **4. Club functionality** | Manager and owner | 30 min | **K2, R-M1–R-M4, R-O1, R-O3, C2** (Groups B, R): shorten, closures with kept bookings, close a court, attendance, team invitation and role change, prices on the website, hours |
| 8 | **4. Player regressions** | 0.8.0 flows on 0.9.0 | 30 min | Group **P**, date rows **D1–D4** again, Cancel gone after the start |
| 9 | **5. Notification badges** | **only after push is activated** (separate authorization) | 2 × 30 min | **PQ-1–PQ-23** (`PUSH-QUALIFICATION-090.md` §4 and §6) with the 0.9.0 players P1–P4 |
| 10 | **6. Map** | The free map | 25 min | **MAP-1–20** (`DEVICE-ACCEPTANCE-090.md` Group M). Any **critical** row failing → List + Directions (map-off update), the pilot is not delayed |
| 11 | **7. Accessibility** | TalkBack (A17) | 30 min | **AX-1–13** (`ACCESSIBILITY-090.md` §3) on Android, including: the age gate and welcome step read nothing behind them; Courts reads "map couldn't load" when it appears |
| 12 | **7. Accessibility** | VoiceOver (iPhone 11) | 30 min | the same rows on iOS; then TX/SS/KB (largest text, small screen, keyboard) |
| 13 | **7. Presentation** | A new player's first day | 20 min | Fresh install → sign in → name and sports → Courts → book → Bookings → cancel → Find a game → post → chat → Profile → Delete my account (a throwaway account). Note anything unclear, a dead end or two messages that disagree |
| 14 | **7. Presentation** | Long-open and performance | 15 min | Leave the desk calendar open across a booking's end: its card changes within a minute (new: WS6). Cold start ×3 with a stopwatch; 20 background/foreground switches on Courts and the calendar (no duplicate booking, no stale day) |

## 7. Build authorization (in order; each sentence is one decision)

Details: `BUILD-PROCEDURE-090.md` §4–5 and §8.

1. **Freeze.**
   > I freeze the 0.9.0 scope at cand/090-app-p9 0d33730dbb79aba92bd1ba829d1efe68f4205c0c.
2. **Promotion and staging** (Main prepares; one authorization each, in his words): the drafts become numbered migrations; staging goes to s8; the 0.9.0 fixtures are loaded.
3. **The build branch.** The build workflow refuses unnumbered drafts by design, so the builds come from the promoted
   integration commit, not from p9 itself. Before you sign anything, I check that it carries p9's app tree byte for byte.
   I then give you its exact branch and sha for the sentences below.
4. **Preflight** (no build; every gate):
   > I authorize 0.9.0 staging build preflights (checks_only) for Android and iOS from <branch> at <sha>.
5. **Builds** (one each; next numbers: Android versionCode 4, iOS build 5; push and online payment OFF):
   > I authorize a 0.9.0 staging Android build from <branch> at <sha>.
   > I authorize a 0.9.0 staging iOS build from <branch> at <sha>.
6. **Before step 4, on expo.dev → courtbook → Environment variables → development:**
   - `EXPO_PUBLIC_PUSH`, `EXPO_PUBLIC_FEE_PAYMENTS`, `EXPO_PUBLIC_PAYMENT_PAGE_HOSTS` and `EXPO_PUBLIC_E2E` are **absent**;
   - `APP_VARIANT=staging` is present.

   Don't change anything there.

Staging cannot reach production:
- `staging` maps only to environment `eas`, channel `staging` and the staging database;
- live and pilot targets are refused from any branch but `main`;
- the app refuses a build/database mismatch at start.

## 8. Map: conditional acceptance

The map stays provisionally: MapLibre with OpenFreeMap, no key, no billing account, no card, no usage charges.
- **It ships only if every critical row passes:** MAP-1, 3, 7, 10, 11, 13, 14, 16, 17, 19 and 20.
- **If one fails:** List + Directions, through the map-off update (same fingerprint, so an OTA update) or, before any build, the no-map tree.
  **The pilot is not delayed for the map.**
- Both alternatives merge onto tonight's tree without conflict, and their fingerprints are unchanged: map-off = p9's, no-map = live `22fc3a40`, staging `cda6ff12`.
- No new health-detection mechanism will be added until the phones give evidence.
- The iOS privacy manifest is checked on the first .ipa (`BUILD-PROCEDURE-090.md` §5).

## 9. Push and icon badge: activation plan (nothing authorized)

1. **You choose the Android notification icon.** Sheet: `docs/native/img/notification-icon-options/notification-icon-alternatives-ABC.png`. **C (clock ring) recommended.**
2. **You decide on the one-line explanation before the system question** (`PUSH-QUALIFICATION-090.md` §6). Recommended: iOS asks only once, and the icon number depends on the answer.
3. **Credentials (read-only checks first, §2 of that file):**
   - iOS: the APNs key and the profile with Push;
   - Android: the FCM V1 key in EAS and the `MATCHSLOT_FIREBASE_ANDROID_STAGING` file (project `matchslot-staging`).
4. **Main readies the server sender;** `push_delivery` stays off until the end of step 6.
5. **A push build** from the frozen tree with the approved switch (`approvedFeatures` plus the EAS variable). It is separate from the first 0.9.0 builds.
6. **Session 9 (PQ-1–23)** on both phones; Samsung's native badge only, no workaround or paid service.

## 10. Store readiness (no submission)

`STORE-PACKAGE-090.md`.
- **Ready:** the name, the permissions as built (coarse location only), "no in-app payment", deletion in the app, and the guards that keep staging and test material out of store builds (all checked tonight).
- **Your approval:** the subtitle, the descriptions, the release notes and the reviewer instructions.
- **Blocked:** the privacy, terms and deletion URLs must be live on the production domain; `support@matchslot.app` must work (DNS E1) and a support page must exist; the reviewer demo club and its two accounts must be on live.
- **Lawyer:** the privacy policy text, the OpenFreeMap disclosure, and the Data safety answer for map requests.

## 11. Decisions only you can make

1. Freeze p9 (`0d33730d`) as the 0.9.0 scope, or ask for changes.
2. Authorize Main's promotion, staging s8 and the fixtures (in his sentences).
3. The Android notification icon (A, B, or C recommended) and the explanation before the system question.
4. Whether push is part of the pilot at all (if yes: §9).
5. Store text and support contact; the reviewer demo club on live.
6. Where a customer's removal request goes (not in the app; R-M4).
