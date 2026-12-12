# MatchSlot 0.9.0: proposed candidate `cand/090-app-p5` (Aux, 13 Dec)

**Proposal only. Not frozen, not merged.** p4 (#442 `e747b89e`) and #443 (`b33983ed`) are preserved unchanged.
PR #445, base `int/pilot-26nov-staging`.

## 1. What p5 is

| Part | Commit | Note |
|---|---|---|
| p4 | `e747b89e` | p3 + #439 + #441 `eb3f7d2f` + #443 map filters |
| #441 corrected successor | `539bbe90` (review fixes `a35f0743`, RX4 test fix `8b09761a`) | 0146: the replay check now runs after the locks and the caller's current role, and only for the same person. Website: private search bound to session, account, club and role, and cleared at sign-out. P2 static guard |
| #444 free map | `30fd7e7b` | MapLibre React Native 11.5.2 + OpenFreeMap. react-native-maps removed |
| p5 commits | `111d04c1`, `3847880b`, `098d04b8` | Maps-key gates removed from the update workflows; requirements re-pointed; Aux adversarial suite; acceptance doc |

## 2. Backend attestation (Aux's own, from scratch; p4's attestation not reused)

- The sha256 of each of the 14 drafts in this tree equals `docs/club/090/backend-manifest-090.json`. Only 0146 changed: `213f1795…`.
- I built 0001–0135, then applied the 14 drafts in manifest order, each one with `psql -X -1 -v ON_ERROR_STOP=1`. The schema fingerprint is **`d74d4d9352923a62da8ee19c7f7a5c91`**, equal to the manifest's `local_build`.
- `attest.py compare mobile/release/requirements.json`: equal. Native contract 1.1.0 at `539bbe90`: **PASS** (82 operations, 83 signatures).
- `numbered` stays **false**. The build and OTA guards still refuse until Main promotes the drafts by a reviewed PR.

## 3. Results on p5

| Check | Result |
|---|---|
| Jest (native) | **3627 / 3627** |
| check-native-config | PASS |
| club090 suites | **51 of 52 pass.** `decisions.sh` passes, including Main's new E3g–E3k, and `aux_cancel_adversarial.sh` 13/13. **`portal.sh` FAILS** twice in a row: P2-B1 and P2-B3 (website, Main's code; reported on #441). P2-URL failed once and then passed |
| Core suite (all 14 drafts) | SUITE OK |
| Club journeys (native) | **210 / 210** |
| Player journeys (s8) | 147 passed, 0 failed, **6 skipped** (interface not on this stage; not counted as passes) |
| CI on `098d04b8` | Website, Workflow, Mobile checks/layout/credentials, database-regression and browser-journeys green. **stage-compat red by design**: the CI database is at 0135, so 59 calls are missing (p4: 51; the rise is #441's new website calls) |
| Native fingerprints (local) | live **`3b4eb563`**, staging **`ec72cce4`**. Both are new, so 0.9.0 needs new binaries. No OTA can reach 0.8.0 builds |

## 4. Safety journeys (Paul's WS3)

| Journey | Evidence |
|---|---|
| Identical cancellations at once (same request id) | X1: the second waits on the lock, then is answered as the first; one event; money settled once. Main's E3g agrees |
| Conflicting request ids | X2a: another booking → `request_conflict`, untouched. X2b: another reason → `request_conflict`, first reason kept. X2c: new id → `not_confirmed`. E3h covers another person |
| Lost booking or cancellation response | X3 and E3k: the retry is replayed, with state, events and money unchanged. Booking and payment idempotency: payment_idem, contention, matrix_races (all pass) |
| Two ordinary desk cancellations; player vs desk | X4 and X5: one wins, the other waits and is refused; cancelled once; owed back once |
| Receptionist and revoked manager | X6a: a receptionist is refused (`forbidden`). X6b: the owner removes the manager **during** his cancellation; it waits and is then refused; booking untouched. X6c: afterwards he gets `not_found`. E3i and E3j: no replay for a receptionist or a demoted manager. perm_races and access_matrix pass |
| Money after the exceptional cancellation | X7: the owner refunds by card, nothing is owed either way, and a repeated refund request is answered once. A manager cannot refund. The ledger rows recomputed by hand equal `booking_money` |
| Account switching and cache isolation | Jest accountIsolation, deskIsolation and lateWriteAfterSwitch pass. Website P2-B2 passes. Device row P6 |
| Offline recovery | Jest offlineInitialLoad, offlineFirstLoadBooking, recoveryFailClosed and OfflineBanner pass (95 tests across these files). Device rows MAP-7 and P5 |

Negative control: `CONTROL=noreplaylock` (replay check disabled) makes X1, X2a, X2b and X3 fail, as they should.

## 5. The map (Paul's zero-cost constraint)

- **Cost:** none. No key, no account, no billing, no card, no usage charge. The library is MIT. OpenFreeMap's public instance is free for commercial use with no request limits. Removing the key also removes the Play Data-safety entry the Google SDK would have needed. A unit guard fails the tests if any Google, Mapbox, MapTiler, tile.openstreetmap.org or Nominatim host, or any map key, appears in the app.
- **No paid services:** no geocoding, Places or Directions. Club positions are MatchSlot's own coordinates. The club page keeps its free "Directions" link to Google Maps.
- **Attribution:** "© OpenStreetMap contributors · © OpenMapTiles · OpenFreeMap" is visible under the map, and MapLibre's (i) also shows it.
- **Kept:** the compact filters (#443), booking navigation, and availability checked again by the server at booking ("Free times are checked again when you book").
- **Privacy:** approximate location only. ACCESS_FINE_LOCATION stays blocked, and the system location dot is not used.
- **Fallback:** if tiles fail or take more than 15 s, or the phone is offline, the list is shown with a message.
- **Risks not closed at unit level:**
  1. OpenFreeMap has no SLA. It is funded by donations and sponsored by Cloudflare. If it fails, the app shows the list.
  2. Lebanon street detail in OpenStreetMap is uneven (MAP-9).
  3. The merged Android manifest and the iOS link are proven only by a real build, which has not been run.

**Recommendation:** keep the interactive map in 0.9.0 **conditionally**. It is ready if MAP-1–5 and MAP-7–11 pass on both phones. If MAP-9 shows the pilot area unusable, or either build fails on MapLibre, take the map out of 0.9.0: keep List mode and the club page's Directions link. The map is not a launch blocker.

## 6. Release sequence (each step needs Paul's authorization)

1. Main fixes `portal.sh` P2-B1 and P2-B3, or changes those expectations, on #441. Aux takes the fix into p5 and re-checks the hashes. A website-only fix does not change the schema.
2. **Freeze** the chosen p5 head. Record the head, the trees, the fingerprints and the inventory.
3. **Main promotes** the drafts as numbered migrations, by a reviewed PR (`numbered: true`).
4. **Staging database to s8**, in Main's reviewed order, `psql -1` per file.
5. **Load `dfx-090-club.1`** through the staging workflow on #441, once that workflow has been reviewed and authorized.
6. **Staging builds**, Android and iOS, from the frozen head. ~~Create Google Maps keys and billing~~: **removed. No Google Cloud step exists.**
7. **Device acceptance** (`DEVICE-ACCEPTANCE-090.md`): Phase A, then Phase B, including MAP-9–11.
8. Then the live sequence (Main's register).

## 7. Stop conditions

Stop and report when any guard refuses; a fingerprint or hash differs from the frozen record; MAP-9 or MAP-11 fails; or a build fails on MapLibre.
