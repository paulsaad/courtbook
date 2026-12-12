# 0.9.0 candidate proposal p8 (Aux) — PR #454, DO NOT MERGE

Status: proposal only. Nothing frozen, built, published, migrated, deployed or activated.

## 1. Exact commits

| Item | Commit |
|---|---|
| p8 code head | `6dfc206d` (this doc is added on top; docs only) |
| Base p7 | `e79a6256` (#449, preserved) |
| Main backend | #441 final `6c1b7da5` |
| p7 follow-ups | #452 `bc20dd3e` (preserved) |
| 0.8.0 correction | `31002d48` = `build/080-c9` (unchanged) |

p8 commits: `76672a11` merge #452 · `efbad92f` merge #441 · `1260b623` requirements → 6c1b7da5 · `536c614c` map style pinned to tiles.openfreemap.org · `db02a45c` hardening list 18 helpers (`phone_digits_match`) · `669995a7` photo preview label + build/push/a11y docs · `e640677f` store, qualification map, no-map note · `50bcbf6f` device matrix index · `6dfc206d` aux cancel suite on Main's mutate.sh.

## 2. Backend attestation (fresh, not reused)

- Fresh 0135 build, 14 drafts applied in manifest order: 14/14 sha256 match `backend-manifest-090.json`.
- `attest.py verify` PASS; `compare requirements.json` PASS.
- Schema `bf891d4ddf74de03feca33454adcbdbd` = manifest (`local_build bf891d4d`).
- Native contract PASS: 82 operations, 83 signatures. Contract sha `6c1b7da5…`.

## 3. Results on 6dfc206d

| Suite | Result |
|---|---|
| jest (app) | 3713/3713, 250 suites |
| vitest (website) | 2410 passed, 1 skipped (pre-existing) |
| tsc, check-native-config, check:shared | PASS |
| Production bundles | iOS + Android PASS |
| DB matrix | 55 entries PASS. `mutate_selftest` first FAILED (M12: aux_cancel_adversarial did not use mutate.sh); fixed in `6dfc206d`, re-run PASS |
| Core | 407 checks, 0 failures |
| Portal | 143/143 |
| Club journeys | 210 PASS, 0 FAIL |
| Player journeys | 147 passed, 0 failed, 6 skipped (skips are not passes) |
| Adversarial cancellation | 13/13 |
| Main controls runner | 59 caught, 0 not caught / not applied |
| Aux controls | 9 caught: noreplaylock, norolecheck, nostatuscheck, nodesklock, norefundreplay, norefundsum, replayfirst, nodrawerlock, noguard |

CI on `77e74a5e` (#454): checks, layout, web, credentials green; stage-compat red by design (staging at 0135); database-regression still running at writing.
browser-journeys red: 1 failure, `price_acceptance` Q1, every other journey passed. **This is a test defect, not a product defect.** The journey books 6 days ahead in Beirut time. The CI run started at 00:00 Beirut on 13 Dec, so that date was Saturday 19 Dec. `supabase/tests/run.sh` line 348 leaves a Saturday 10:00–12:00 $25 rule on Padel 1 at Batroun, and the journey picked Padel 1 at 10:00. The website correctly showed $25 where the journey expected $20. Main's run on the same website code (`6c1b7da5`) landed on a Friday and passed. Fix belongs to Main (journey owner): skip slots covered by court-specific rules, or set the price on every rule matching the chosen slot. The test fails whenever the target date is a Saturday.

## 4. Native fingerprints

| Head | live | staging |
|---|---|---|
| p8 `6dfc206d` | `3b4eb563` | `ec72cce4` |
| map-off `90210f76` | `3b4eb563` | `ec72cce4` (same → OTA-able) |
| no-map `b52ac4b9` | `22fc3a40` | `cda6ff12` (new build) |
| 0.8.0 `31002d48` | `b1e083cb` | `f9a193d7` |

Per-platform build gate values are taken in the workflow (Android depends on the CI Firebase file).

## 5. Map (zero cost)

Style fetched at run time, every host checked: only `tiles.openfreemap.org` over https; any other host → List mode. No key, billing or card. Main's findings 1–4 answered in MAP-FREE-090 §4b2. MapLibre iOS privacy manifest to be checked in the first .ipa.

## 6. Remaining blockers

1. 0.8.0 OTA publish: needs authorization; pre-checks 0b, 0c; D1–D4 retest.
2. 0.8.0 register open rows (1.5, 8.x, 11.1, DB pending).
3. 0.9.0 freeze, migration promotion, staging to s8, fixtures, builds (BUILD-PROCEDURE-090).
4. Map L-MAP1–3; privacy manifest at first iOS build.
5. Store reviewer access for the club workspace.
6. Push activation: notification icon choice (A/B/C, C recommended), credentials, server sender.
7. Production legal pages.

## 7. Device acceptance

DEVICE-MATRIX-090-INDEX.md: sittings 1–8 (A17 + iPhone 11), covering booking safety, club workspace roles, push/badge (PQ-1–17), map MAP-1–16, accessibility AX-1–13, store screenshots.
