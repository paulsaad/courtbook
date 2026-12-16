# #506 final qualification, staging OTA procedure, backlog and phone checklist (Aux, 16 Dec morning)

**Nothing was merged, published, built or applied, and nothing changed on staging or production.**

**Revisions**
- **#506** `aux/090-ota-3` at **`215c003b`**:
  - `95a11186` (reviewed) plus one commit that adds tests only;
  - app code is identical to `95a11186`.
- **#500** (Main) `fix/090-club-nav-access` at **`7c1ce0f4`**:
  - `src/` and `supabase/tests/web_e2e` only;
  - merges with #506 without conflict (tree `0aa2bad6`).
- **int** `int/pilot-26nov-staging` = **`58318699`** (the installed builds' commit).

## Results by item

**1–2. Map failure → list → "Try the map again" → recovery** (`courtsMap.test.tsx`, block "#506 acceptance")
- **Setup:** the map is made to throw on purpose while drawing.
- **The list appears** with "Try the map again". The map view is absent, the club list is present and usable, and one diagnostic is reported.
- **Three retries while it still throws:** each one shows the list again.
  - Each retry mounted a **new** `MapErrorBoundary`. Instances are tracked: 1 → 2 → 3 → 4.
  - Exactly one diagnostic per attempt, so there is no loop.
- **Once the cause is gone, retry recovers:**
  - a fresh boundary mounts in the not-failed state;
  - the map mounts once;
  - the markers are drawn;
  - nothing is reported.
- **Control:** the same file against #502's `courts.tsx` fails 5 tests.
- **Result:** `courtsMap` + `crash`: 92/92, run twice.

**3. The three kinds of failure**

| Kind | What catches it | What the person sees | Report | Proven here |
|---|---|---|---|---|
| JavaScript error while the map renders, or in its effects (ClubMap, MapLibre's JS components, markers, controls) | `MapErrorBoundary` (wraps `<ClubMap/>` only) | the list + "The map couldn't load … Here is the list." + Try the map again | fixed diagnostic "Map: failed while drawing, list shown" | yes (Jest, a deliberately throwing map) |
| Style or tile failure reported by MapLibre (`onDidFailLoadingMap`), a blocked style host, or nothing drawn within 20 s | ClubMap's own health check (`mapHealth.ts`); **the boundary catches nothing** | the same list and note | none | yes (Jest: the boundary stays not failed, 0 reports) |
| Native crash in MapLibre's own code (GL/EGL, SIGABRT) | **nothing in JavaScript**. The app process ends | the app closes | native crash report (Sentry), if the SDK captures it | **no, and not claimed** |

- **On the phone, the first two kinds look identical.** To tell them apart during acceptance, check staging Sentry:
  - the "Map: failed while drawing" message means kind 1;
  - its absence means kind 2;
  - the app closing means kind 3.
- No new wording or design was added.

**4. Remembered Map mode cannot trap anyone**
- **Setup:** Courts is opened three times with "Map" remembered and a map that keeps throwing.
- **Each open shows the list.** There is one report per open, and no crash or loop.
- **"List" is one tap** and is then remembered.
- Once the cause is gone, Map draws again.

**5. False "couldn't load" on Android after backgrounding** (F-R2-MAP-2, **wording corrected**)
- **Correction:** my round-2 note said the timer keeps running in the background. **That was wrong.** Both platforms stop JavaScript timers in the background:
  - Android: `JavaTimerManager.onHostPause` stops them; target time is on the monotonic clock.
  - iOS: `RCTTiming appDidMoveToBackground → stopTimers`; target time is on the wall clock.
- **What does happen:** an overdue timer fires on the **first frame after return**. So the 20 s load timeout fires at once if:
  - the map had not finished loading before the app left, **and**
  - more than about 20 s passed.
- The map then shows the list with "couldn't load", although it would have drawn a moment later.
- **Not corrected:**
  - Acceptance does not depend on it: checklist step P2 opens the map in the foreground and waits.
  - The state is recovered with one tap.
  - The fix (restart the 20 s window on return to the foreground) changes map timing logic that has never run on a phone. That would add risk to the very component being accepted.
  - It is in the backlog (B-6).

**6. Coordination with Main** (#500 comment, 08:40Z)
- **Combined candidate:** #500 `7c1ce0f4` + #506 `215c003b`.
- **Gate finding: #506 cannot be published from its own branch.** The official stage gate requires the published commit to equal int's attested commit except for the stage record:
  - `stage-attestation-check.mjs`, rule B (any other difference is contradicted);
  - rule A (attestation runs only on int).
  - Demonstrated with the real diff: `.github/tests/ota-candidate-provenance.test.mjs` (3/3).
  - #506's branch against `58318699` is contradicted, with 20 files differing. int with #506 merged plus a record commit is proven.
- **This corrects my round-2 procedure** (`WS12`, step 1).
- **Order proposed:** one freeze amendment and one attestation (§8).
- **Asked Main to confirm:** (a) the stage_attest/record steps with `mobile/` in int; (b) the website deploy gate; (c) the order.

**7. Identity and safeguards at `215c003b`**
- **Native identity:** recomputed this morning on both commits and identical (table). Version 0.9.0; runtime policy `appVersion`, so runtime 0.9.0 = Android build 4 and iOS build 5. `app.json`, `app.config.ts`, `eas.json`, `package.json` and the lock file show 0 changed lines versus `58318699`.

  | | `58318699` (builds 4/5) | `215c003b` |
  |---|---|---|
  | staging android | `858f6a5aacd2bb5f…` | `858f6a5aacd2bb5f…` |
  | staging ios | `36abc53a42684476…` | `36abc53a42684476…` |
  | manifest staging / pilot | `8bc51445…` / `76f56534…` | `8bc51445…` / `76f56534…` |

- **Official safeguards:**
  - stage attestation gate tests: 91/91;
  - OTA order check: 14/14;
  - approved-build gate: 36/36;
  - workflow structure: 19 update steps, with database stage, build guard, fingerprint and order checks all before Publish;
  - `otaGuard` + `buildGuard` + `variant`: 101/101;
  - release-excludes: PASS at `95a11186` (round 2), with no app-code change since;
  - identity × address isolation: 56/56 (round 2).

## 8. Staging OTA procedure (replaces round-2 WS12 §1–§2; stop conditions S1–S8 there still apply)

Each numbered step needs Paul's word. Steps 2–4 are Main's; step 5 is a read-only check by Paul; steps 6–9 are the mobile part.

1. **Merge** #500 at `7c1ce0f4` and #506 at `215c003b` into `int/pilot-26nov-staging`. This is one freeze amendment.
2. **Main: `stage_attest`** at the new int head. This is a read-only `Staging database` run.
3. **Main: the record commit**, changing `deployed-stages.txt` only. Then `release-verify`.
4. **Main:** website deploy and `deployed_accept`. The website goes first; the app does not depend on it (#500 changes no function the app calls).
5. **Paul, read-only:**
   - expo.dev → Builds, channel staging, 0.9.0: note the build IDs of Android 4 and iOS 5. Stop if there are other 0.9.0 staging builds.
   - Environment variables `development`: none of the push, payment or E2E switches. Stop if any is present.
6. **Check** (publishes nothing). GitHub → Actions → **Mobile update** → Run workflow:

   | Field | Value |
   |---|---|
   | Use workflow from | **`int/pilot-26nov-staging`** (at the record commit from step 3) |
   | action | **check** (the default is `publish`: change it) |
   | app | **staging** (the default is `live`: change it) |
   | platform | **all** |
   | approved builds | `<Android 4 ID>,<iOS 5 ID>` |
   | group, message | empty |

   Approve `eas`. The log must show:
   - "Database stage … proven". If it says **UNVERIFIABLE (too old)**, the attestation is over 24 h old: repeat step 2 and step 3, then step 6. If it says **contradicted**, stop.
   - Every app call present at stage 0149.
   - **1 matching** approved build per platform.
   - The build guard is clean.
   - The order check passes.

   Send me the run link.
7. **Publish:** the same form with **action publish** and message `0.9.0 staging (#500 + #506)`. Approve `eas`. Send me the update ID and group ID per platform.
8. **Phones:** open the app, close it fully, then open again. About must show 0.9.0 · Runtime 0.9.0 · Channel staging · **Code: Update** with the update ID. Then run the checklist below.
9. **Rollback**, each needing Paul's word:
   - **To built-in code:** action `rollback-to-built-in`, app `staging`, platform `all`, from int. Two cold starts; About shows **Code: Built-in**.
   - **To an earlier update:** `rollback-to-previous`, one platform at a time, with that platform's group ID.
   - The website rollback (`staging-web` back to `b25abf11`) is Main's and is independent.

**Exact sentences**
- "I authorize merging #500 at 7c1ce0f4 and #506 at 215c003b into int/pilot-26nov-staging as one freeze amendment."
- Main's attestation, record and deploy sentences, as Main words them.
- "I authorize publishing the 0.9.0 staging update from int/pilot-26nov-staging at <record commit> to channel staging, both platforms, approved builds <Android 4 ID>, <iOS 5 ID>."

## 9. Next-release backlog (not in 0.9.0)

| # | Area | Item | Owner | Evidence |
|---|---|---|---|---|
| B-1 | Daylight saving | F-R2-DST-1: the repeated 23:00 hour drawn on the same wall minutes (website and desk). Needs Paul's choice: A = close at the first 23:00, a server change; B = close at the second, and both clients place bookings by instant. Next occurrence 30 Oct 2027; not reachable at Cedars today | Paul → Main + Aux | `WS5-dst.md`, `localdbDstRepeatedHour` (A and B tests waiting) |
| B-2 | Daylight saving | F-R2-DST-2: the usage report's hour buckets on that night | Main | WS5 |
| B-3 | Daylight saving | F-C5-2: `clubLocalToUtc` depends on the phone's time zone. A device-independent helper is ready (0 mismatches in 52,608 pairs) | Main, then Aux mirrors | round 2 |
| B-4 | Performance | F-R2-PERF-1: chat rows compute day labels 3× per message. Labels computed once give identical output and are 3× faster (measured) | Aux | `WS9-chatrows.json` |
| B-5 | Performance | F-C9-1: unread counts poll ≈1.75× their design rate. Not worth changing at pilot scale | Aux | C9 |
| B-6 | Map | F-R2-MAP-2: restart the 20 s load window on return to the foreground (item 5 above) | Aux | this doc |
| B-7 | Map | A neutral sentence for a JavaScript map failure. Today it says "no connection … ?" (review nit 3) | Aux | review |
| B-8 | Tests | T-2: 10 suites only pass in file order (shared mocks and state). They pass in file order and in both time zones | Aux | round 2 WS13 |
| B-9 | Tests | T-1: `outcomeFromCheck` is an unused export (`lib/desk/walkIn.ts`) | Aux | WS13 |
| B-10 | Parity | Q1 close the whole club for a day, Q2 cancelled-bookings list, Q3 remove guest details: website only. Q4 late arrival and reschedule proposals: app only | Paul | `WS3-WS4-operations-parity.md` |
| B-11 | Release tooling | F-R2-OTA-1: Mobile update form defaults `publish` / `live`; `check` / `staging` would be safer. Every gate applies either way | Aux | WS12 |
| B-12 | Release procedure | Document in the workflow summary that an OTA is published from int only (rule B), so a candidate branch is never tried | Aux | item 6 |
| B-13 | Desk | F-R2-WS1-1: same-frame taps start several reads (reads only); F-C4-1: game-action single-flight key without account | Aux | round 1–2 |
| B-14 | Map data | W7-1/2/3 (Main): demo club coordinates, a point can be removed, coarse bounds | Main / Paul | Main WS7 |

## 10. Physical-device acceptance checklist (prioritized; after step 8)

**Stop and report** if the app closes, anything is booked or shown twice, or another account's data appears. Note the step, the phone and the time.

| # | Phone | Steps | Expected | If not |
|---|---|---|---|---|
| **P1** | both | About after two cold starts | Code: **Update**, the update ID from step 7 | stop; nothing else is valid |
| **P2** | both | Courts → **Map**, location off, wait 30 s **without leaving the app** | Map of Lebanon; pan and zoom work; clubs listed under the map | if the list shows "The map couldn't load", note the time: I check Sentry for kind 1 vs 2 (§3). If the app closes, that is kind 3 (native crash): stop |
| **P3** | both | (only if P2 showed the list) tap **Try the map again** twice | each time either the map or the list; never a closed app | |
| **P4** | both | Leave Map selected, close the app fully, reopen, go to Courts | the map (or, if P2 failed, the list with the note): **never a blank or closed screen**; **List** works in one tap | stop |
| **P5** | both | Map → airplane mode → back online → Try the map again | offline note, then the map again | |
| **P6** | both | From the map's club list open a club, go back | the map as you left it | |
| P7 | A17 | Map, then switch app within 5 s, wait 30 s, return | either the map, or "couldn't load" + Try again that works (F-R2-MAP-2, known) | note which |
| P8 | both | Club workspace, airplane mode: New booking, Overview, a booking | "You're offline" + Try again; recovers when back online | |
| P9 | both | Website (Main's #500 check) as the platform admin: open a club's calendar | the top bar shows only sections that open; no "Not found" | Main |
| P10 | iPhone | Profile | no Apple card at the top; "Connect Sign in with Apple" under Account and privacy; sign-in still works | |
| P11 | both | TalkBack / VoiceOver on Courts (list and map note), a booking sheet, Walk-in | every control named, in reading order | note screen |
| P12 | both | Largest text: Walk-in, Today's money, Edit profile | nothing cut off; keyboard does not cover fields | note screen |
| P13 | both | Android back / iOS swipe back from a booking sheet and a club page | goes back one screen | |

P2–P6 accept the map change. P1 and P8–P13 confirm the rest of #502/#506 and the 0.9.0 baseline.

## 11. Remaining blockers
1. **Paul's approvals** for §8 steps 1–9. Nothing can be published before int contains #506: that is the official gate.
2. **Main's confirmation** of §6 (a)–(c).
3. **Phones:**
   - whether MapLibre draws at all (P2) cannot be shown here;
   - a native crash is not catchable by #506.
