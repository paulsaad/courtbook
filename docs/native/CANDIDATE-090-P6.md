# MatchSlot 0.9.0: proposed candidate `cand/090-app-p6` (Aux, 13 Dec)

**Proposal only. Not frozen, not merged.** p5 is preserved at `14d759b0` (#445), p4 at `e747b89e` (#442) and #443 at
`b33983ed`.

## 1. What p6 is

| Part | Commit | Note |
|---|---|---|
| p5 | `14d759b0` | p4 + #441 `539bbe90` + free map `30fd7e7b` + adversarial suite |
| #441 final | `3aefc94e` (`ded05213`, `dd5a46e8`, `3aefc94e` after `539bbe90`) | Website only: sign-out clears every club's private search cookies through the cookie store (one name per club); portal P2-B1 and P2-B3 corrected. **No draft changed** |
| #444 map health | `7d767461`, `c7542f06` | Ready only when tiles are drawn; provider stop after success; recovery; credit links; OpenFreeMap disclosure; Directions independence |
| p6 commits | `a4a89f72`, `ed59cd10`, `dc455751`, `f46cdf08`, test fix merge (head below) | Merges; requirements → `3aefc94e`; six negative controls; device rows MAP-10–14 |

## 2. Backend attestation (Aux, from scratch on `3aefc94e`)

- 0001–0135 were rebuilt from nothing (`mobile/e2e/db/build.sh 0135`). Then the 14 drafts were applied in manifest order, each with
  `psql -X -1 -v ON_ERROR_STOP=1`. Schema fingerprint **`d74d4d9352923a62da8ee19c7f7a5c91`**, equal to the manifest's `local_build`.
- The sha256 of each of the 14 drafts equals `docs/club/090/backend-manifest-090.json`. `attest.py compare`: equal.
- Native contract 1.1.0 at `3aefc94e`: **PASS** (82 operations, 83 signatures). `numbered` stays false.

## 3. Results

The database qualification ran on `dc455751`. The final head differs from it only by 3 lines of privacy-page text and one test mock (`mapIndependence` mocks the Supabase client: CI has no Supabase env)
(`src/app/privacy/page.tsx`). The website and legal tests below were run on `f46cdf08`.

| Check | Result |
|---|---|
| Jest (native) | **3638 / 3638** |
| Vitest (website) | 2397 passed, 1 skipped (pre-existing), 0 failed. The legal tests (26) pass on the final text |
| check-native-config | PASS |
| club090 suites | **51 / 51 PASS**, plus the promotion-manifest report. `portal.sh` passes 134/134 (it failed on p5). `decisions.sh` passes 30/30. `aux_cancel_adversarial.sh` passes 13/13 |
| Core suite (14 drafts) | SUITE OK |
| Club journeys | **210 / 210** |
| Player journeys (s8) | 147 passed, 0 failed, **6 skipped** (interface not on this stage; not counted as passes) |
| Native fingerprints | live **`3b4eb563`**, staging **`ec72cce4`**: unchanged from p5, because the map work is JavaScript only. **Final for the map as it stands** |

## 4. Adversarial cancellation suite: checks and the controls that must make them fail

| Control (one safeguard removed) | Checks that fail |
|---|---|
| `noreplaylock`: replay lookup skipped | X1, X2a, X2b, X3 |
| `norolecheck`: role check under the lock removed | X6a, X6b, X6c |
| `nostatuscheck`: "still confirmed" check removed | X2c, X3 (a second cancellation event is recorded) |
| `nodesklock`: court, booking and payment locks removed from `club_cancel_booking` | X4, X5 |
| `norefundreplay`: refund replay lookup skipped | X7b |
| `norefundsum`: `booking_money` ignores refunds | X7a, X7b, X7c |

Every one of the 13 checks fails under at least one control. Three findings while building the controls:
- The suite's `redef` helper used `q()`, whose exit status is that of a pipe. So a control that failed to apply passed
  silently. Fixed: `redef` now stops the run unless the text is really gone. Main's `decisions.sh` has the same helper.
  Its three controls do apply today (each fails as it should), but a future control could pass silently.
- Removing only the booking lock from `club_cancel_booking` changes nothing: the court lock taken first serialises the race.
- Skipping `settle_payment_on_cancel` changes nothing for desk cash, which is owed back from the booking's status and the
  ledger. That function handles in-app payments.

## 5. The map

**Zero cost: satisfied.** No account, key, billing or card. Unit guards forbid any paid map host.

| Paul's item | Status |
|---|---|
| Style loaded ≠ tiles visible | Fixed. Ready only when `queryRenderedFeatures` finds features drawn from tiles in five sample boxes. The 20 s timeout covers the style **and** the first visible tiles. Style followed by tile failure → the List (H1, H1b). The old behaviour as a control makes 4 tests fail |
| Provider failure after success | Two empty wide screens 2 s apart, or MapLibre's failure event → the List with "The map stopped loading…" (H3, H3c, H3d). One empty screen that fills in → no failure (H3b). Close-ups and failing queries are not judged (H4) |
| Recovery, slow links, offline | Slow tiles at 18 s → ready (H2). A failure while the link was bad clears by itself back online (H5). Offline → online mounts a fresh map with a fresh check (H6). Unmount leaves nothing pending (H7). Device rows MAP-11–13 |
| Attribution | Each credit is a link (OSM → openstreetmap.org/copyright, OpenMapTiles, OpenFreeMap) and is always visible under the map; MapLibre's (i) is kept |
| Privacy disclosure | OpenFreeMap's notice (updated 11 Dec 2026): access logs without IP addresses; error logs may hold the IP address and the requested address; logs deleted after 7 days, or up to 30 days during an incident; no cookies; Cloudflare may be the CDN. The privacy page gains two items that point to OpenFreeMap's notice instead of quoting its figures (the legal test forbids time limits outside a marked item). Store labels: no change proposed; open for legal (L-MAP1). `PRIVACY-090.md` §4 |
| Directions independent | `mapIndependence.test.tsx`: the club page and its helpers import nothing from the map. Directions is a plain Google Maps directions address with no key, shown whenever the club has a point. Device row MAP-14 |

**Recommendation:** keep the map in 0.9.0, **conditional on device acceptance** of MAP-1–5 and MAP-7–14 on both phones.
Remove it if any of these happens: MAP-9 shows the pilot area too sparse; MAP-11–13 show a blank map or no fallback; a build fails on
MapLibre. Without the map, List mode and the Directions link remain. The map is not a launch blocker, and nothing paid is added.

## 6. Remaining risks

1. OpenFreeMap has no SLA. Failures now fall back to the List, including failures after the map was showing streets.
2. Lebanon street detail (MAP-9).
3. The MapLibre native setup is proven only by a real build, which has not been run.
4. **P2-B1b** (Main's decision, reported rather than enforced): a manager who loses and regains the **same** role at
   the club, in the same session and within the 30-minute lifetime, can read his own last customer search again.
   Closing it needs a membership version in `my_clubs`.
5. stage-compat in CI stays red by design until the drafts are numbered (the CI database is at 0135).

## 7. Release sequence (each step needs Paul's authorization)

1. **Freeze** the chosen head, recording the head, the trees, the fingerprints and the inventory.
2. **Main promotes** the drafts as numbered migrations, by a reviewed PR.
3. **Staging database to s8**, in Main's order, one `psql -1` per file.
4. **Load `dfx-090-club.1`** through the staging workflow on #441, after review and authorization.
5. **Staging builds**, Android and iOS. No Google Cloud step exists.
6. **Device acceptance**: Phase A, then Phase B, including MAP-9–14.
7. Then the live sequence.
