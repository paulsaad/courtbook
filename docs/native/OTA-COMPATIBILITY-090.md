# OTA and native runtime compatibility (0.9.0, WS7, 11 Dec — Aux)

Nothing here publishes anything. It states how an update can and cannot reach a phone, the gates that hold that true,
and which kind of change needs which kind of distribution.

## 1. The model, and what holds each guarantee

| Guarantee | What holds it | Evidence |
|---|---|---|
| An OTA never reaches an incompatible native runtime | `runtimeVersion: { policy: "appVersion" }` (checked by the build guard on every distributed build); an update only reaches builds with the same runtime; in addition `mobile-update.yml` refuses unless the update's **native fingerprint** equals an installed, approved build's on that channel | `buildGuard.test.ts` (runtime policy), mobile-update "Native fingerprint must match an installed build" |
| A staging update can't reach live users, nor a live update staging phones | channel per app (staging→`staging`, live→`preview`, pilot→`pilot`) and a different app id (`app.matchslot.mobile.staging` vs `app.matchslot.mobile`): a phone only asks its own channel; and the update's environment must be the channel's database (`eas-app-env.sh`, and now the build guard on the update's environment) | `otaGuard.test.ts` (staging update with the live database refused and vice versa), eas-app-env tests |
| An older update can't replace a newer release by accident | **new (WS7):** `ota-order-check.mjs`: this commit must contain the commit of the latest update for the same runtime on the channel (from the publish message `[branch@sha]`); older, diverged or untellable refused. Going back is the explicit rollback action | `ota-order-check.test.mjs` (11) |
| An update can't switch on a feature the release forbids | **new (WS7):** `eas update` evaluates app.config.ts without `EAS_BUILD`, so the build guard never ran for updates. `scripts/ota-guard.mjs` (#408) now runs it on the update's pulled environment as the channel's profile; hidden (secret) switches are refused | `otaGuard.test.ts` (5) |
| A change that needs new native code is never shipped as OTA only | the fingerprint gate: new native modules, entitlements, permissions, plugins or app config that reaches native code change the fingerprint; no installed build matches → refused | mobile-update fingerprint step |
| The database supports the update before it is offered | **new (WS7):** `mobile-update.yml` runs the same database-stage job as a build: every call of the update's code must exist at the target database's recorded stage; an unknown stage record stops a publish | `ota-workflow.py` (static, 3 negative controls) + `stage-policy.sh` |

Limits, stated plainly: the fingerprint and order checks read Expo's records (`eas build:list`, `eas update:list`);
they are as true as those records. A manual publish from someone's laptop bypasses every gate here (process rule:
updates only through the workflow). Expo's runtime/channel routing is Expo's; it is not re-tested here.

## 2. Decision matrix

| Change | New native build | OTA | Database migration | Website deployment | Nothing |
|---|---|---|---|---|---|
| JavaScript-only correction (screens, logic, text), calling only functions the database already has | no | **yes** (all gates) | no | no | — |
| Native dependency added or changed (a module with native code, an Expo plugin) | **yes** (fingerprint changes; OTA refused) | no | no | no | — |
| Native entitlement or permission (push capability, Sign in with Apple, location, camera) | **yes**, after the provisioning profile/credentials are updated and `eas-credentials-check` passes | no | no | no | — |
| App configuration that reaches native code (bundle id, scheme, icons, splash, plugins, runtime policy, version) | **yes** (a version change also changes the runtime: old builds stop receiving updates) | no | no | no | — |
| App configuration read only by JavaScript (`extra`, `EXPO_PUBLIC_*` values that are not feature switches) | no | yes, if the fingerprint is unchanged | no | no | — |
| Database-only change (new function, permission, data rule) that the apps don't call yet | no | no | **yes** (staging first, row by row) | only if the website calls it | — |
| Shared API contract change (an RPC's arguments, answer or errors) | if the app's native side changes; usually no | **yes**, AFTER the migration is applied and recorded (the database-stage gate refuses earlier) | **yes**, first, backward-compatible with the installed apps | **yes**, after the migration | — |
| Feature-flag change (push, in-app payments) | **yes**: the build guard forbids the switch until the release approves it in `release/requirements.json`; push also needs the native capability | **refused** by the OTA guard unless approved; with approval, only to builds that already carry the native capability | as the feature needs (e.g. push delivery switch) | as the feature needs | — |
| Documentation, tests, CI only | no | no | no | no | **yes** |

Order for a mixed change: migration (applied, recorded, attested) → website → OTA or build. Never an OTA that needs a
migration not yet applied (refused by the database-stage gate).

## 3. Local compatibility tests (all offline)
- `.github/tests/ota-order-check.test.mjs` — 11 cases on a throwaway git repository.
- `.github/tests/ota-workflow.py` — the update workflow's gates exist, run for publish and check, precede Publish,
  history is fetched; negative controls: removing the database-stage dependency, a shallow checkout, or the guard call
  each fails it.
- `mobile/__tests__/otaGuard.test.ts` (#408) — feature switches, database direction, hidden values, bad input.
- `buildGuard.test.ts` (#408) — runtime policy and identifiers on distributed profiles.
