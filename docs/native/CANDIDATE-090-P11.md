# 0.9.0 successor proposal p11 (Aux, 13 Dec evening): DO NOT MERGE

Status: proposal only. Nothing is frozen, merged, built, published, submitted, migrated, deployed or activated. p9 #456
(`479f6024`, code `0d33730d`), p8 #454 and `build/080-c9` (`31002d48`) are preserved.

## 1. Exact commits

| Item | Commit |
|---|---|
| **p11 code head (qualified)** | **`8ed86be582776e6104088860f1154935cf3b7407`** (`cand/090-app-p11`); tree `0a310a6f`. Commits after it are documents only |
| Without the visual changes (fallback) | `aux/090-p11-wip` `2881a8ee`: the same backend and fixes, no Direction A or logos |
| Backend | Main's **#461 `club/090-c7` `a8a690c72a792ef637a18d94075e53f335f9029c`** (drafts identical to `879f8ae5`; on #458 `983b821b`) |
| Schema | `7fe3137f099901f0b74a3273b12c8dff`, reproduced by Aux from a clean 0135 |
| Native contract | 1.1.0, 82 operations / 83 signatures (sha `a8a690c7`) |
| Direction A | `aux/090-direction-a` `fcae7f57`; club logos `aux/090-club-logos` `de59f3d7`; merged `7d1a03da` |
| Visual lab | `aux/090-visual-lab` `58d5b59a`: isolated, **never to be merged** |

### Changes since p9 (code)

| Area | Change |
|---|---|
| Backend | #458 security correction (F-R1, R-2, F-A1), then #461 (`my_clubs` bars closing and suspended staff; coach listing C-1, C-2, C-3) |
| Revocation (client) | a refused 3-second live check now closes an open calendar or booking within one poll (`lib/desk/live*.ts`); tests I15–I18, R1, R2 |
| Test-only fault switch | fixture-only gate: staging variant only, synthetic fixture account (server-assigned id pattern and `@courtbook.test`) and fixture club (server-only `fixture_generation`), off by default, visible strip, memory only; the old mechanism removed |
| Push | explanation card (shown once, after a booking or a join); PQ-24 test |
| Coach | the page's scroll area ends above the WhatsApp footer at its measured height |
| Club logos | Courts list, map preview, club page, club workspace picker; initials when missing or broken |
| Direction A | neutral surfaces (23 warm values to tokens), lighter type, equipment sports icons, filled active tabs, 72 dp Home brand, one primary button per area |
| Tests added | coach journeys CB-1..4; map: empty sport, back to the list; club logo tests |

**Native changes against the 0.8.0 builds on the phones:**
- version and runtime 0.9.0;
- the MapLibre module;
- the iOS location wording.

So 0.9.0 **needs new native builds**; an update cannot carry it. Direction A, logos and the fault gate are JavaScript only.

### Preservation record (13 Dec night)

**Tested code:** `8ed86be5` (tree `0a310a6f`). Commits after it on `cand/090-app-p11` touch only `docs/`; each can be checked with `git diff --name-only 8ed86be5 <commit>`:
- `4bf4f1c6`: the package (this file), the register, the push sequence and the release sequence;
- the 13 Dec night commit: the preservation record, the map verification, the phone tests, the visual inventory and the corrected notification icon sheet.

**Preserved, not to be changed:**
- PR #462 and `cand/090-app-p11`;
- `aux/090-p11-wip` `2881a8ee`, the version without visual changes;
- `aux/090-direction-a` `fcae7f57` and `aux/090-club-logos` `de59f3d7`;
- `aux/090-visual-lab`;
- Main's #461 `a8a690c7`, schema `7fe3137f`.

**Not part of p11:**
- the Arabic left-to-right correction, on its own branch `aux/090-arabic-ltr` (`385a649a`, based on `2881a8ee`);
- A+, which comes after Paul approves.

**The six skipped player journeys, one by one:**

| # | Journey | Why it is skipped in the 090m run | Is the behaviour still covered? |
|---|---|---|---|
| 1 | PA-0: a server without 0130 books nothing, with no unquoted fallback | It runs only on a database **without** `reserve_quoted` (0130). 0130 is a numbered migration in this tree, so every stage built from it has it: staging (0135) and the pilot target. Run at 0126 and 080c4 on 13 Dec: still skipped, for the same reason | Yes. The client rule is unit-tested ("a server without 0130: refused every time, no unquoted fallback, no remembered downgrade"). The situation cannot arise against staging or the pilot database |
| 2–5 | Recovery from a damaged reservation record (`recovery-damaged`): missing chunk, malformed JSON, missing chunk-count header, a failed server read unlocks nothing | These need the database owner to set the legacy-door switch first, so the generic runner skips them. Their own runner, `recovery-run.sh`, sets it | **Run on 13 Dec at 090m with Main's drafts: 5/5 with the door allowed and 5/5 with it refused.** Unit tests `recoveryFailClosed` (12) cover the same rules |
| 6 | Records saved by candidate 8 are read after the upgrade | Same runner as 2–5 | Included in the 10/10 above; also unit-tested ("records written by candidate 8 itself still read") |

**Regression coverage:** no current function loses meaningful coverage.
- Five of the six skips are now run, on the exact backend, by their dedicated runner.
- The sixth tests a server that can no longer exist for this app, and its client rule is unit-tested.

## 2. Backend attestation (Aux, from an empty database)

- 14/14 draft sha256 equal `docs/club/090/backend-manifest-090.json`; `attest.py verify` PASS.
- `attest.py compare`: the app's reviewed list equals the manifest. Updated hashes: 0142 `e669c8b3`, 0153 `ec9e1296`, 0144 `6fdf089f`.
- 0001–0135, then the 14 drafts one by one with `psql -1`: schema `7fe3137f` = manifest `local_build`.
- Native contract PASS; the document is unchanged by regeneration. Build and update guards: 98/98.

## 3. Full qualification on `8ed86be5`

Clean checkout, no untracked files. Construction for every database suite: 0001–0135, seed, and the 14 drafts **including 0144**.

| Suite | Result |
|---|---|
| club090 database matrix | **57/57** suites rc=0 (incl. `coach_visibility`, access matrix, races, conservation, perf, backup/restore) |
| Core database suite with the drafts | SUITE OK, 0 failures |
| Website browser journeys (after core, CI order) | PASS, controls caught |
| Native contract | PASS (82 / 83) |
| Native club journeys (real database) | **210 PASS, 0 FAIL** |
| Player journeys at 090m | **166 passed, 0 failed, 6 skipped** (the skipped cases need interfaces that exist only on older stages: the legacy booking door and the pre-0130 quote. By design, not a pass) |
| Revocation journey (Main's drafts, no trial SQL) | **11/11** |
| Lost-answer journeys + fixture gate | **15/15**, 6 controls caught |
| Fault-gate controls (test switch cannot act outside staging fixtures; old mechanism unreachable) | **6/6 caught** |
| Aux adversarial controls | **9/9 caught** |
| Main's controls runner | **69/69 caught** (`CLUB090 CONTROLS: PASS`) |
| Database compatibility matrix (0135 = staging today, 090m = reviewed drafts) | **57/57 checks PASS at both stages** |
| CI `checks` job, every step (typecheck, jest, shared copies, legal pages, store artwork, Firebase, release manifest, release checks, API origin, native config, **release exclusions**, brand exports, production bundles) | **PASS**; jest **3786/3786** |
| Website tests (vitest) / type check | 2414 passed, **1 skipped** (pre-existing) / clean |
| Layout checks | rc=0 |
| Native fingerprint | staging `6d61fa16a7551097e830a24455a11184a007159e`, pilot `8fd44ee0033a8f079c3cce26a2955aa830118cfc`. Both differ from the 0.8.0 builds, so a new native build is needed |
| Screen readers, push delivery, map tiles on a phone, cold start | **REQUIRES PHYSICAL DEVICE** |

**No test-only mechanism can enter or act in the pilot release:**
- the release exclusions check passes;
- the build and update guards refuse `EXPO_PUBLIC_E2E`, payment and push switches unless approved;
- the fault gate exists only when the installed variant is `staging`;
- the pilot profile sets no `APP_VARIANT`, so it builds as `live`;
- the controls prove each restriction.

## 4. Visual evidence

- **Before/after, Direction A:** https://claude.ai/artifact/87a24FRLy1c1MKv5JsBiUi (private to Paul).
  - 18 screens at iPhone 11 and A17 sizes, larger text, empty states, and an Arabic-phone simulation.
  - These are **browser renders of the native code, not device screenshots**.
- **Direction A vs B, with the icon sheet:** https://claude.ai/artifact/VnWSZZMpkLPPtsZUD3WqgR.
- Real-device screenshots come from the device sittings.

## 5. Registers and sequences

- Mobile feature register: `MOBILE-REGISTER-090.md`, updated for the pilot scope.
- Push: `PUSH-ACTIVATION-SEQUENCE-090.md`, with Paul's ten checks, X1–X11, PQ-24–26, and Main's channel defect.
- Revocation: `REVOCATION-MOBILE-090.md`.
- Release sequence and device sittings: `FINAL-SEQUENCE-090.md`.
- Build procedure: `BUILD-PROCEDURE-090.md`.

## 6. Native build requirements (when authorized)

1. **Builds:** staging Android (versionCode 4) and iOS (build 5), from the frozen commit, after the A8 preflights.
2. **Push in the pilot build:**
   - the reviewed PR (notification icon + `approvedFeatures.push`) is merged first;
   - `EXPO_PUBLIC_PUSH=1` is in EAS **development** only;
   - the APNs key and the FCM V1 key are listed in expo.dev.
3. **Map:** no key needed (OpenFreeMap); the location permission is optional (asked only from Near me, approximate, `ACCESS_FINE_LOCATION` blocked).
4. **Arabic (if Paul chooses the left-to-right lock):** add `expo-localization` with `supportsRTL: false`. It is native, so it must be in the same build.
5. **iOS:** after the build, check the privacy manifest in the `.ipa` (`BUILD-PROCEDURE-090.md` §5).

## 7. Owner decisions remaining

1. Approve the Direction A screenshots, or keep the fallback without visual changes.
2. Brand standard v1.2 §1: the smaller Home emblem and Medium buttons.
3. Push: the X1 icon (C recommended), the X2 card wording, the X3–X7 credential and environment steps.
4. D8, Arabic phones: left-to-right lock (recommended) or a mirrored English app.
5. Freeze, staging backup, promotion, staging website deployment, builds: each authorized separately (`FINAL-SEQUENCE-090.md` §0 and A).

## 8. Rollback

| What | How | Who |
|---|---|---|
| A bad JavaScript update on 0.9.0 builds | Update workflow, action `rollback-to-built-in` (or `rollback-to-previous` with the previous group) on the staging channel | Paul authorizes |
| A bad 0.9.0 build | Reinstall the 0.8.0 candidate 9 build from its EAS page. 0.8.0 builds are **not qualified against the promoted (s8) staging database**; if the database was already promoted, use them only for player screens, or restore the backup taken at A3b | Paul |
| Push misbehaves | Main turns `push_delivery` off (sending and syncs stop at once); then `PUSH_ENABLED` off on staging Vercel and `EXPO_PUBLIC_PUSH` removed for the next build. In-app Bell and Messages keep working | Main, Paul |
| Map fails | No action needed: the app falls back to the List with a note and offers to try again | — |
| Backend promotion problem | Restore the staging backup taken at A3b (Main's procedure) | Main, Paul authorizes |
| Direction A rejected after merge | Revert the merge commit `8ed86be5`: JavaScript only, deliverable by update | Aux, Paul authorizes |
