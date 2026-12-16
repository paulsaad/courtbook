# Campaign C10 — OTA publication and rollback mechanism audit (16 Dec)

## How the update reaches the phones
- **Configuration (`app.json`):**
  - `runtimeVersion.policy = appVersion`, so the runtime is **0.9.0** for every 0.9.0 build (Android 4, iOS 5).
  - `updates.checkAutomatically = ON_LOAD` and `fallbackToCacheTimeout = 0`: the app opens at once on its current code, downloads a new update in the background, and **applies it at the next cold start**. That is why the checklist says to close and reopen the app twice.
- **Interrupted download:** an update is used only once it has fully downloaded and its manifest and assets have been verified by `expo-updates`. A partial download is never launched; the phone stays on its current code.
- **An update that cannot launch:** `expo-updates` falls back (an "emergency launch") to the code built into the app (build 4 or 5). The app shows this under Profile → About (`lib/buildInfo.ts`, `isEmergencyLaunch`).
- **The app never calls `reloadAsync`/`fetchUpdateAsync` itself**, so there is no app-driven reload during a booking.

## The publication gates (`mobile-update.yml`), checked here
| Gate | Evidence today |
|---|---|
| **Database stage** proven by attestation; every app call checked against that stage | `ota-workflow.py`: all gates precede Publish (19 steps) |
| **Native fingerprint must match an installed build** (per platform, `expo-updates fingerprint:generate` vs EAS build list) | For staging (`APP_VARIANT=staging`), android `858f6a5a…` and ios `36abc53a…` are **identical** at the build commit `58318699` and on the candidates. **Control:** adding one config plugin changes android to `4c741ad2…`, so the gate would refuse. Supabase env values do not change the hash; the variant does (live `4ada9a4a…`), as it should. **Precedent:** for 0.8.0 (runs #67 and #68, 12 Dec) the same step found exactly 1 matching staging build per platform. |
| **The update matches the approved, installed build IDs named in the run** | `approved-build-gate.test.sh`: 36 passed |
| **Not older than the published update** (same runtime) | `ota-order-check.test.mjs`: 14 passed |
| **Build guard** (no forbidden feature or test switch in the update's environment) | step present before Publish (`ota-workflow.py`) |
| **Rollback to a previous group:** only this app's own group, one platform | `rollback-group-check.test.sh`: 12 passed |
| **Rollback to built-in code:** `roll-back-to-embedded` for runtime 0.9.0 and one platform | step reviewed; it needs no group ID |

## Incompatible runtimes
- An update made from a commit with another `version` has another runtime. Builds 4 and 5 ignore it, so it cannot reach them.
- An update with changed native code under the same version is refused by the fingerprint gate (control above).

## What cannot be proven here (no Expo token in this workspace)
- The fingerprints EAS recorded for builds 4 and 5 cannot be read from here. The argument is that the candidates hash identically to the build commit with the gate's own command and environment, and the same step matched for 0.8.0.
- If the gate nevertheless refuses, it **fails closed**: nothing is published, and its log prints Expo's own comparison.

## Rollback procedure (prepared, not run)
1. **Previous update:** run Actions → Mobile update → `rollback-to-previous`, with the app, the platform and the **group ID** of the update to bring back. Run it once per platform.
2. **Built-in code:** run `rollback-to-built-in` with the app and the platform. Phones return to the code of build 4 or 5 at their next cold start, after closing and reopening the app twice.
