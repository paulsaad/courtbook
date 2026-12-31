# MatchSlot 0.9.0: proposed candidate `cand/090-app-p7`, and the separate 0.8.0 correction (Aux, 12 Dec)

**Proposals only. Nothing merged, frozen, promoted, built, published or written to staging.** p6 is preserved at
`f14f2d07` (#447); earlier candidates are unchanged.

## A. The isolated 0.8.0 correction: PR #448 (base `build/080-c9`)

| Commit | What |
|---|---|
| `c187d389` (`fix/080-date-rollover`, from `b4a7498d`) | Date rollover: Courts, Post a game, Home, coach week and Find a game follow `useToday`. A passed selection moves to today; a later choice stays. Home and Find a game re-read on a new day |
| `3028d912` (`fix/080-payment-wording`, from `b4a7498d`) | Payment-disabled wording: the club's desk, never the website or "the next update" |
| **`31002d48`** (`fix/080-ota-corrections`) | The two merged: the tree an OTA would publish |

**Evidence on `31002d48`:**
- jest **2709/2709**; tsc; check:shared; check:bundle (iOS and Android);
- player journeys at stage `080t`: **147 passed, 0 failed, 6 skipped** (interfaces not on that stage; not passes);
- CI: checks, layout, web and **stage-compat green**, so it is compatible with the staging database's recorded stage.

**Date tests (all pass):**
- R1–R9 on Courts:
  - midnight with the screen open;
  - overnight in the background;
  - 31 Dec → 1 Jan;
  - Beirut summer time starting (29 Mar) and ending (25 Oct: the repeated 23:00 hour does not move the day early);
  - phones set to Los Angeles, Stockholm, Kiritimati and UTC;
  - a slow answer for the old day, which is never shown for the new day;
  - no extra reads within a day.
- P1–P2 Post a game; H1–H4 Home, Find a game, coach week.

**Controls:**
- With the original Courts screen, 11 of 12 Courts tests fail. The one that passes, R9, only checks that nothing is re-read within the same day.
- With each other screen's file reverted, its tests fail.

**OTA compatibility:** JavaScript only.
- Native fingerprints are identical to `b4a7498d`: live `b1e083cb`, **staging `f9a193d7`**, which is the installed builds' value. Runtime 0.8.0.
- No new server call.
- An update from `31002d48` would reach both installed phones without a new build.

Publishing needs Paul's authorization through the update workflow, with the approved builds #21 and #23.

## B. p7 (draft PR, base `int/pilot-26nov-staging`)

| Part | Commit |
|---|---|
| p6 | `f14f2d07` |
| 0.8.0 date correction merged | `ae3853d7` (c187d389) |
| Payment wording (WS4), device register, guide corrections (WS3) | `d5c89978` |
| Date rollover in the club workspace (`useFollowingDay`; every desk screen reads today through `useToday`; guard: no screen reads today only once) | `f6900812` |
| Map health (WS6): ready only with roads or place names drawn; a check after every move plus a 30 s backstop | `d2025691` (also on #444 as `43d31f30`) |
| App-icon badge plan (WS5) | `571a4878` |
| #441 final `84c9c0d6` merged | `b43e0739` |
| Requirements → `84c9c0d6` | `d66896d8` |
| This document | head of the PR |

### Backend attestation (Aux, from scratch on `84c9c0d6`)
- 0001–0135 were rebuilt from nothing; the 14 drafts were applied in manifest order, each with `psql -X -1`.
- Schema **`a59464b58b32eb194b0268298dbc0ca6`**, equal to Main's manifest.
- All 14 sha256 values equal the manifest. Only 0151 changed: `b89651ee…`.
- `attest.py compare`: equal. Native contract 1.1.0 at `84c9c0d6`: **PASS** (82 operations, 83 signatures). `numbered` stays false.

### Qualification (local unless marked CI)
| Check | Result | Class |
|---|---|---|
| Jest (native), also without any local `.env` | **3692 / 3692** | pass |
| Vitest (website) | 2390 passed, 1 skipped | the skip is Main's existing conditional `skipIf`; not a pass |
| tsc, check-native-config, check:shared | pass | |
| club090 suites | **52 / 52** (+ the promotion-manifest report): portal **138/138**, decisions **30/30**, aux adversarial **13/13** | pass |
| Core suite with all 14 drafts | SUITE OK | pass |
| Club journeys | **210 / 210** | pass |
| Player journeys (s8) | 147 passed, 0 failed, **6 skipped** | skipped: interfaces not on this stage; not passes |
| Deliberate-breakage controls | 6 Aux controls + 3 of Main's, each **verified to apply** (the helper now stops if a control's text is not replaced) | each fails exactly its intended checks (below) |
| CI on `d66896d8` | checks, layout, web, credentials green; **stage-compat red: 51 missing at 0135, 0 regressions, 0 refused** | expected compatibility failure until the drafts are numbered |
| Native fingerprints | live **`3b4eb563`**, staging **`ec72cce4`** | unchanged since p5: every change since is JavaScript only |

| Control | Checks that fail (as intended) |
|---|---|
| noreplaylock | X1 X2a X2b X3 |
| norolecheck | X6a X6b X6c |
| nostatuscheck | X2c X3 |
| nodesklock | X4 X5 |
| norefundreplay | X7b |
| norefundsum | X7a X7b X7c |
| replayfirst (Main) | E3h E3i E3j E3k |
| nodrawerlock (Main) | D1r1 D1r2 D1r5 |
| noguard (Main) | E3a E3b E3d |

**Rechecked by these runs:**
- account isolation (jest `accountIsolation`, `deskIsolation`, `lateWriteAfterSwitch`; portal P2-B2/B4);
- permissions (access matrix, perm races, X6);
- offline recovery (jest offline suites, map H5/H6);
- date-dependent behaviour (the date suites above, `dateRolloverDesk` F1–F7 and its guard).

**Release manifests:** a release manifest records the frozen head. None is written for an unfrozen proposal; the
fingerprints above are what it would record.

### Map (WS6): kept, zero cost
- No account, key, card or billing.
- Health now:
  - ready only when roads or place names are drawn (OpenMapTiles `class`, not layer ids, so a style rename fails closed to the list);
  - a check 2 s after every move and every 30 s while shown, so it does not depend on render events;
  - bounded: 5 small boxes, at most one re-check pending.
- Tests H1–H12. Each new improvement removed in turn fails exactly its test.
- List fallback, credit links, the independent Directions link and MAP-9–14 are unchanged.
- **Still conditional on the phone tests.**

## C. Remaining release blockers

**0.8.0 (installed builds)**
1. **Date rollover:** fixed in #448 but not on the phones. It needs Paul's OTA authorization, then retest D1–D4.
2. **Device register** (`DEVICE-ACCEPTANCE-REGISTER-080-12-DEC.md`):
   - Main's database checks (DB PENDING);
   - 1.5 price change BLOCKED (Paul to choose a way);
   - 8.1–8.2 interrupted request INCONCLUSIVE;
   - 11.1 accessibility not done.

**0.9.0**
3. **Decisions not yet authorized:** merging #441 (and #440); freezing a candidate; promoting the drafts as numbered migrations. stage-compat stays red until promotion.
4. **Staging:**
   - the database moves to s8 in Main's order;
   - `dfx-090-club.1` is loaded through the #441 workflow, after review and authorization.
5. **New native builds** (the map adds a native library): Android and iOS staging builds from the frozen head, then device acceptance including MAP-9–14 and D1–D4. If MapLibre fails to build, or MAP-9/11–13 fail, the map is removed (List + Directions).
6. **App-icon badge:** it can't come without push activation. See `BADGE-ACTIVATION-090.md`:
   - Paul's decision on Samsung's tray-based count;
   - the iOS push key and Android Firebase file are unverified;
   - push activation is a separate authorization.

   Not a 0.9.0 blocker unless Paul makes the badge one.

**Not blockers (recorded):**
- the booking screen shows Cancel after the start (the server refuses);
- the push permission is asked without a MatchSlot explanation screen first.
