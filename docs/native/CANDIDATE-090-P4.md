# MatchSlot 0.9.0: build and release candidate proposal, `cand/090-app-p4` (Aux, 13 Dec)

> **Updated the same day:** p4 now carries Main's **#441 `eb3f7d2f`**, the successor of #439 that implements Paul's
> decisions of 12 Dec. The tables below have been updated to it. The #439 state of p4 was code `294c60cc`.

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
| Code head | `0c58511a` (tree `a71d0ffb`; `mobile/` `1eb11268`; drafts `55e3aa38`) |
| Successor of | p3 `f537904d` |
| Backend | Main's **#441 `eb3f7d2f`** (Paul's decisions of 12 Dec), which contains #439 `e0382a1f`. Native contract 1.1.0. **Independent review of #441: pending** |
| Map | #436 `6ce0e5fc` + Map-mode filter bar `app/090-map-filters` `b33983ed` |
| Version / runtime | 0.9.0 (0.7.0 and 0.8.0 superseded) |
| Fingerprints (local, no Maps key) | live `0ffb7b66`, staging `51bec1c8`. Each differs from every installed build, so 0.9.0 needs new builds. A Maps key changes the Android fingerprint again |
| Migration contract | base 0135 + stage s8: the 14 drafts, to be promoted as 0136–0149. `numbered: false`, so every build and update is refused until Main promotes them |

## 2. Backend attestation (Aux's own, not reused)

- **File hashes.**
  - The sha256 of each draft in this tree equals #441's `docs/club/090/backend-manifest-090.json` (`attest.py
    compare`: equal).
  - Changed since p3's `914ff1b5`: **8 drafts** (0140, 0141, 0142, 0145, 0146, 0151, 0153, 0144). Names and order are
    unchanged.
- **Schema.** A fresh local build of 0001–0135, then the 14 files applied in order **each with `psql -1`**, has schema
  fingerprint `c2eb1ca8ee0dd7729ba029fd99eddb72`, equal to the manifest's `local_build`.
- **Native contract `check`:** PASS (82 operations, 83 signatures).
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
5. **Paul's decisions in the app:**
   - **E3:** a checked-in booking has no ordinary cancel. Reception is asked to call a manager or the owner; managers
     and owners are pointed to the website. The server's refusal has the shared sentence.
   - **P1:** the "no customer names" hint is on five native fields that become club records.
   - **D1** (owner emergency drawer closure) and **P4** (identity check for removals) stay on the website. Their
     refusals reach the phone with the shared sentences.

## 4. Evidence on this tree (local; CI as noted)

| Check | Result |
|---|---|
| jest (`REQUIRE_HISTORY`, `REQUIRE_PHOTO_FIXTURES`) | 3624/3624, 0 skipped |
| node tests, tsc, native config, check-shared | pass, clean, PASS, match |
| `maps-key.test.sh` | 6/6 + negative control |
| **club090 suites at s8 (0144 applied), 51 including `decisions` (25)** | **50/51.** `reception` RX4 fails between 11:30 and 14:00 UTC: its booking collides with the fixture's "Glass repair" block (`slot_blocked`). This is a test clock defect, reported to Main (#441 comment 7651630608). The same file with a free court passes 16/16. `setup_stress` needs `track_commit_timestamp = on`; then PASS, and its `nolock` control fails as it should |
| core `run.sh` with the 14 drafts in order | 407/407 |
| native contract | PASS (82 operations, 83 signatures) |
| club journeys at s8 | 210/210 |
| player journeys at 090s8 | 147 passed, 0 failed, 6 skipped (interfaces not at this stage; not counted as passes) |
| CI | see #442 (stage-compat red by design) |

**Not evidence:** no emulator or physical-device result for 0.9.0. The map previews are web previews of a schematic
map.

## 5. Proposed build and release order (each step needs Paul's authorization)

1. **#441 reviewed independently.** If the review changes any draft, Aux re-attests (§2) and cuts p5. Main fixes
   reception RX4.
2. **Paul's decisions** are integrated. Any further change to them means a new attestation.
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
