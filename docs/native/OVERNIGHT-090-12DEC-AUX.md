# MatchSlot 0.9.0: Aux overnight 11→12 Dec, guards, inventory, OTA rehearsal, native audit (WS12–WS16)

- **Branch:** `cand/090-app-p2`, cut from `e03ee30a` (the documents head of the preserved fallback `cand/090-app-p1`,
  code `6ae61773`). The fallback is not modified.
- **Map:** WS1–WS5 are on a separate draft PR, #436 (`app/090-club-map`). See `MAP-090.md` there.
- **Not done:** no build, no OTA, no fixture, no merge, no external setting.

## WS13 — Harder numbered-database guard (commit `11bfaf31`)

**Rule.** `config/backendStage.js` is shared by four callers:
- the build guard, inside every distributed EAS build;
- the OTA guard, before every publish or check;
- `release-manifest verify`;
- the release doctor.

| Case | Before | Now | Test |
|---|---|---|---|
| 0.9.0 or later with no stage metadata | refused | refused | buildGuard WS13 |
| numbered missing, a string, or false | refused | refused | existing + WS13 |
| a draft path with `numbered: true` | refused | refused | existing |
| a migration at or below the base | refused | refused | existing |
| **the same number twice** | allowed | **refused** | WS13 |
| **wrong order** | allowed | **refused** | WS13 |
| **a gap, or not starting right after the base** | allowed | **refused** | WS13 |
| **the final hardening (0144's role, `internal_helper_grants`) missing or not last** | allowed | **refused** | WS13 + OTA rehearsal |
| **`finalHardening` not named** | allowed | **refused** | WS13 |
| **an invented or renamed file (not in `supabase/migrations`)** | allowed | **refused** | WS13 + OTA rehearsal + manifest test |
| **a repository migration in the range but left out of the stage** | allowed | **refused** | WS13 |
| **no migrations folder in a guard run** | n/a | **refused** (`requireRepo`) | WS13 |
| **database below the stage's last migration** (`release-manifest verify`) | checked against the base only (0135) | checked against the **last** migration | manifest node test |
| push or payments switch in the build or OTA environment | refused | refused | existing + OTA rehearsal |
| backend contract mismatch | refused (`verify`) | unchanged | existing manifest test |
| stale stage record | refused (`stage-record-check`, workflow) | unchanged | existing |

`release/requirements.json` now names `backend.stage.finalHardening: "internal_helper_grants"`. A test checks that
today's last draft carries that name.

**Results:**
- jest: 3546/3546 (238 suites, `REQUIRE_HISTORY=1 REQUIRE_PHOTO_FIXTURES=1`);
- node tests: 78/78 (7 files);
- native config: PASS;
- tsc: clean.

**Native fingerprint** (the guard is part of the configuration):

| | live | staging |
|---|---|---|
| `6ae61773` | `a291a514` | `b27eeb8e` |
| p2 | `56359f92` | — |

No installed build has either. 0.9.0 needs a new binary anyway.

## WS14 — Branch and environment inventory

The repository has **542 branches**, with **no branch protection and no rulesets on `main`** (the REST branches and
rulesets endpoints both return none). The publish and build workflows rely on the GitHub environments `eas`,
`eas-live`, `staging-db` and so on, which wait for Paul's approval. The environments API is blocked here, so their
deployment-branch rules could not be read.

| Family | Count | Notes |
|---|---|---|
| `cand/` | 51 | `cand/090-app-p1` (fallback), **`cand/090-app-p2`** (this round). The others are historical 0.7.0–0.8.0 candidates; keep them |
| `int/` | 16 | see the unsafe list below |
| `deploy/` | 14 | staging website deploy and rollback refs (d4–d8, 080-a4, 080-a4b); keep them |
| `prod/` | 5 | November live tooling; keep them |
| `club/` | 17 | Main's website workspace branches (mobile metadata 0.8.0, no native club code), plus `club/090-native` |
| `app/` | 114 | feature branches; `app/090-club-map` = #436 |
| others | 325 | `ops`, `fix`, `docs`, `sec`, `feat`, `test`, `web`, `store`, `db`, `photo`, `ci`, … |

**Do not run Build or Publish from these refs.** Each one carries the 0.9.0 club workspace without the
numbered-database guard:

| Ref | Head | Version | Stage guard | Risk |
|---|---|---|---|---|
| `int/090-native-c8` | `22c40975` | 0.8.0 | none | 0.9.0 code at runtime 0.8.0: an update would reach installed 0.8.0 phones |
| `int/090-native-q` | `118b38cc` | 0.8.0 | none | same |
| `int/090-native-f` | `9802f63f` | 0.8.0 | none | same |
| `club/090-native` | `f3c0497a` | 0.9.0 | none | a build would not check the database stage |
| `int/090-pilot` | `50251768` | 0.9.0 | none | same |

Their workflow files have the native-fingerprint and environment gates, but not the stage guard. The fingerprint gate
does not protect against JavaScript-only changes.

**Paul's checklist.** These are settings changes Paul may choose to make; Aux has not touched them.
1. **When approving any `eas`, `eas-live`, `staging-db` or `live-db` gate, read the ref** on the approval screen.
   Approve only `main` or `cand/090-app-p…` refs that a report names.
2. GitHub → Settings → Environments → `eas` and `eas-live` → Deployment branches and tags → *Selected*: `main`,
   `cand/*`. This removes the risk above structurally.
3. GitHub → Settings → Branches → protect `main`: require a pull request and the status checks "Mobile checks" and
   "Website checks". Today a direct push to `main` would deploy production on Vercel.
4. Do not delete any branch now. A cleanup list can be made after the pilot.

## WS15 — OTA and rollback failure rehearsal (local only)

The OTA guard was run on hand-written environment files (no secret, no EAS call):

| Tree | Environment | Exit | Reason |
|---|---|---|---|
| p2 (real, drafts) | staging, clean | 1 | stage s8 not numbered (14 drafts) |
| numbered copy | staging, clean | **0** | control: allowed, runtime 0.9.0 |
| numbered copy | `EXPO_PUBLIC_PUSH=1` | 1 | push switch |
| numbered copy | `EXPO_PUBLIC_FEE_PAYMENTS=1` | 1 | payments switch |
| numbered copy | `EXPO_PUBLIC_E2E=1` | 1 | test switch |
| numbered copy | staging app on the live database | 1 | wrong database |
| numbered copy | live app on the staging database | 1 | wrong database |
| numbered copy | environment file unreadable | 1 | fail closed |
| numbered copy | final hardening dropped | 1 | stage must end with `internal_helper_grants` |
| numbered copy | a listed migration absent from the repository | 1 | invented or renamed migration |

**Rollback.**
- `eas update:republish` and `update:rollback` cannot run here (no EAS access).
- The workflow's rollback path is unchanged since the 10 Dec review (#409): it requires a named earlier update group on
  the same channel and runtime.
- Not rehearsed against EAS.

## WS16 — Native configuration audit

- `check-native-config.sh`: PASS on p2 and on #436 (prebuild level). No new permission.
- **#436 adds one native module, `react-native-maps` 1.29.11:**
  - iOS: MapKit, no key.
  - Android: Google Play services maps. The API-key meta-data is present **only when** `MATCHSLOT_GOOGLE_MAPS_ANDROID_KEY`
    exists.
  - Fingerprints: without a key `4a45861d`, staging `0ef3e5d3`, with a key `39a4d861`.
- The key is never in the public runtime configuration (Expo strips `android.config`); only `extra.androidMap: true` is.
- The final merged Android manifest needs a Gradle build. Not run.

## WS12 — 0.8.0 device campaign (status corrected 12 Dec, from Paul)

The overnight text was out of date. The correct status:

| Item | Status |
|---|---|
| Android build #21 (`0455223e`, ref `build/080-c9`) | **installed** |
| iOS build #23 | **installed** (the #22 failure was resolved by #23) |
| Initial acceptance | **passed** |
| B1–B7 | **passed** |
| Post-S1 manual acceptance | **passed** |
| Automated verification run #350 | **passed** (156/156) |

No 0.8.0 build is requested, and no completed test is repeated. What remains on 0.8.0 is only what Paul schedules
separately; nothing is pending from Aux.

## WS10 — Declarations (map only; the rest unchanged from the 11 Dec privacy review)

See `MAP-090.md` §7 on #436.
- **M1:** permission text (Paul).
- **M2:** Play Data safety for the Maps SDK, once a key exists.
- **M3:** Apple, no change.
- **M4:** privacy policy sentence (Main, website).

## WS23 — 0.9.0 device rows added for the map

These complement `DEVICE-ACCEPTANCE-090.md`, and apply only if #436 is taken into the candidate.

| Row | Phone | Check |
|---|---|---|
| MAP-1 | A17 (with key) and iPhone 11 | Courts → Map: Lebanon shown without permission; markers emerald or grey; tiles load on mobile data |
| MAP-2 | both | Near me → allow: map centres near you; the dot is approximate; refuse → map stays on Lebanon with the note |
| MAP-3 | both | tap a cluster → list; tap a club → preview; "See times and book" → club page → book (same as the list) |
| MAP-4 | both | zoom, pan and recentre; preview never covers the controls; the page scrolls while the map pans correctly |
| MAP-5 | A17 without key (current builds) | no List/Map toggle; list unchanged |
| MAP-6 | A17 | airplane mode on the map: list fallback note after 15 s; no crash |
| MAP-7 | both | TalkBack / VoiceOver reads markers ("Name, 2.1 km, free times from 18:00"); large text keeps the controls reachable |
