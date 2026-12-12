# MatchSlot 0.9.0: build and release candidate proposal, `cand/090-app-p4` (Aux, 13 Dec)

**Status: proposal.** This candidate is **not frozen**. Nothing was merged, applied, built, published, loaded or
configured.

**Fallbacks are preserved, untouched:**
- p1 `cand/090-app-p1` (#432);
- p2 `cand/090-app-p2`;
- p3 `cand/090-app-p3` (#437);
- #436 `app/090-club-map`.

## 1. Identity

| Item | Value |
|---|---|
| Code head | `294c60cc` (tree `ab6cec04`; `mobile/` `e624a460`; drafts `b9549f40`) |
| Successor of | p3 `f537904d` |
| Backend | Main's Campaign IV #439 `e0382a1f` (code qualified by Main at `2c3d1866`). **Independent review of #439: pending** |
| Map | #436 `6ce0e5fc` + Map-mode filter bar `app/090-map-filters` `b33983ed` |
| Version / runtime | 0.9.0 (0.7.0 and 0.8.0 superseded) |
| Fingerprints (local, no Maps key) | live `0ffb7b66`, staging `51bec1c8`. Each differs from every installed build, so 0.9.0 needs new builds. A Maps key changes the Android fingerprint again |
| Migration contract | base 0135 + stage s8: the 14 drafts, to be promoted as 0136–0149. `numbered: false`, so every build and update is refused until Main promotes them |

## 2. Backend attestation (Aux's own, not reused)

- **File hashes.**
  - The sha256 of each draft in this tree equals `docs/club/090/backend-manifest-090.json` (`attest.py compare`:
    equal).
  - Changed since p3: 0140, 0141, 0142, 0145, 0151, 0153, 0144. Names and order unchanged.
- **Schema.** A fresh local build of 0001–0135, then the 14 files applied in order **each with `psql -1`**, has schema
  fingerprint `c254042962b0d5469b8a5a78db45c30b`, equal to the manifest's `local_build`.
- **0149 contract** (`config/backendStage.js`, in the build guard, OTA guard, manifest verify and doctor):
  - exactly 17 helpers revoked from public, anon and authenticated;
  - granted to `service_role` only;
  - the strict closing check is present;
  - **no transaction of its own** (new: #439 WS23);
  - all 135 app functions remain client-executable.
- **Promotion rehearsal:** the drafts copied under 0136–0149 are allowed. One byte changed is refused.

## 3. App changes since p3

1. **Map-mode filter bar:**
   - two rows: List/Map with Near me, then a summary line with Filters;
   - the same controls open on demand;
   - the reading time is under the map, and the card says free times are checked again;
   - List mode is unchanged.
2. **#439 WS14 wording:** the website's sentence for the money window; "Owner only" for hidden money; staff close
   says a future day hasn't happened yet.
3. **The update workflow's two fingerprint gates include the Android Maps key**, read masked from the EAS environment.
   Before this, GitHub computed a keyless fingerprint and would have refused every update to a keyed build.
4. **Guard:** the final hardening may not own its transaction.

## 4. Evidence on this tree (local; CI as noted)

| Check | Result |
|---|---|
| jest (`REQUIRE_HISTORY`, `REQUIRE_PHOTO_FIXTURES`) | 3617/3617, 0 skipped |
| node tests (7 files) | all pass |
| tsc / native config / check-shared | clean / PASS / match |
| Workflow tests (local) | all pass except `live-db-tls` and `backup-restore-precheck`, which need `initdb` as a non-root user here; CI runs them |
| `maps-key.test.sh` | 6/6 + negative control |
| **club090 suites at s8 (0144 applied), all 50** | **50/50 PASS**. Includes access_matrix (590), adversarial_inputs, contention, matrix_races, money_races, money_visibility, money_window_time (60, faked clock), privacy (33), privacy_races, reconcile, perm_races, setup_races, sustained, perf, perf_scale, migration_interrupt, dfx090, conservation, portal. `setup_stress` needed `track_commit_timestamp = on` locally; then PASS, and its `nolock` control FAILs as it should |
| core `run.sh` with the 14 drafts in order | 407/407 |
| native contract | PASS (74 operations, 75 signatures) |
| app_functions | PASS (135) |
| club journeys at s8 | 210/210 |
| player journeys at 090s8 | 147 passed, 0 failed, 6 skipped (interfaces not at this stage; not counted as passes) |
| CI on `294c60cc` | Website checks green; Workflow checks green (on `5ec6aad5`); Mobile checks and layout green; stage-compat red **by design** (51 draft objects missing at record 0135; the s7 gate is 0/0/0/0) |

**Not evidence:** no emulator or physical-device result for 0.9.0. The map previews are web previews of a schematic
map.

## 5. Proposed build and release order (each step needs Paul's authorization)

1. **#439 reviewed independently.** If the review changes any draft, Aux re-attests (§2) and cuts p5.
2. **Today's policy decisions** (drawers, cancellation, privacy) arrive from Main as codes, sentences and draft changes.
   Aux adds the native refusals and hints (#439 comment 7650731103). Any draft change means a new attestation.
3. **Freeze** the chosen head (p4 or its successor). Record the head, the trees, the fingerprints and the inventory.
4. **Main promotes** the drafts as 0136–0149: one PR that sets `numbered: true` and the 14 migration names. The guards
   then allow builds.
5. **Staging database to s8**, through Main's reviewed order. Each file is applied with `psql -1` and recorded.
6. **Paul creates the Maps keys** (`MAPS-KEYS-090.md`), if the map rows are to run on Android.
7. **Staging builds** from the frozen head: Android and iOS, `staging` profile. Both are new binaries; no 0.9.0 OTA can
   reach the installed 0.8.0 builds (runtime and fingerprint).
8. **Device acceptance** (`DEVICE-ACCEPTANCE-090.md`): Phase A, then Phase B, on both phones. This needs
   `dfx-090-club.1` loaded through a reviewed staging workflow, which Main has not yet written (register C1).
9. **Only then** the live sequence (Main's register, D rows).

## 6. Stop conditions

Stop and report instead of continuing when any of these happens:
- any guard refuses;
- a fingerprint differs from the frozen record;
- a draft or migration byte differs from the reviewed inventory;
- a device row fails or times out on either phone;
- any money total differs from the website's report.

A skipped row is not a pass.
