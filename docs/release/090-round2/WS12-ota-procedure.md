# Round 2 — WS12 OTA publication and rollback procedure (Aux, 16 Dec). NOTHING HERE IS AUTHORIZED OR RUN.

> **SUPERSEDED (16 Dec morning):** step 1 "Use workflow from the candidate branch" is WRONG. The official stage gate
> (`stage-attestation-check.mjs` rules A/B) refuses any published commit that differs from int's attested commit in
> anything but `deployed-stages.txt`. Publish from int after the candidate is merged and re-attested:
> see `docs/release/090-round3/R3-506-qualification.md` §8.

Applies to the recommended candidate (see the round-2 report: #502 `eb0375e7`, or its successor `aux/090-ota-3`
`21e57b4d` if Paul adopts F-R2-MAP-1). Installed builds: staging Android **4** and iOS **5**, version 0.9.0,
runtime 0.9.0 (`runtimeVersion.policy = appVersion`), built from `58318699`.

## Identities checked tonight (local, the gate's own command and environment)

| Item | Build commit `58318699` | #502 `eb0375e7` | ota-3 `21e57b4d` |
|---|---|---|---|
| version / runtime | 0.9.0 / 0.9.0 | 0.9.0 / 0.9.0 | 0.9.0 / 0.9.0 |
| staging android fingerprint | `858f6a5a…` | same | same |
| staging ios fingerprint | `36abc53a…` | same | same |
| release manifest (staging / pilot) | `8bc51445…` / `76f56534…` | same | same |
| native files changed | — | none | none (JS: one new component + one wrap) |

A changed native fingerprint is refused by the workflow (round-1 control: one added config plugin → android `4c741ad2…`).

## Stop conditions (any one: stop, publish nothing, send me the run link)

S1 The run's first line does not name the exact branch and commit below, or version ≠ 0.9.0.
S2 Target is not `staging` → environment `eas` → EAS environment `development` → channel `staging`.
S3 Any database-stage line is not PASS (attestation, every app call present at the stage).
S4 Typecheck or any test fails.
S5 Any platform shows other than **1 matching** approved build for its fingerprint, or `approved_builds` is refused.
S6 The build guard (`ota-guard.mjs`) names any switch (push, payments, photos, E2E) in the update environment or the runner.
S7 The order check says the update is older than the channel's current one.
S8 The run asks to publish to `pilot` or `live` (this procedure is staging only; the pilot channel is never a target here).

## 0. Read-only, before anything (Paul, about 5 minutes)

- 0a. expo.dev → courtbook → Builds, channel `staging`, version 0.9.0: note the two EAS build IDs (Android build 4,
  iOS build 5). If there are other finished 0.9.0 staging builds, **stop** (the gate pins the IDs you give, but tell me).
- 0b. expo.dev → Environment variables → `development`: none of `EXPO_PUBLIC_PUSH`, `EXPO_PUBLIC_FEE_PAYMENTS`,
  `EXPO_PUBLIC_PAYMENT_PAGE_HOSTS`, `EXPO_PUBLIC_E2E`, `E2E_BUILD`. If one exists: **stop**.
- 0c. GitHub → Settings → Environments → `eas` → Deployment branches: is the candidate's branch allowed? If not, the
  run stops at once ("not allowed to deploy to eas") and nothing runs. Choose **one** (each a separate authorization):
  (A) add the branch for the duration of the procedure and remove it afterwards; or (B) a branch that is already allowed
  is fast-forwarded to the candidate commit (a merge-like action).

## 1. Check (publishes nothing)

Actions → **Mobile update** → Run workflow:

| Field | Value |
|---|---|
| Use workflow from | the candidate branch (`aux/090-ota-2` or `aux/090-ota-3`) |
| action | **check** (the form's default is `publish`: change it) |
| app | **staging** (the form's default is `live`: change it) |
| platform | **all** |
| approved builds | `<Android build 4 ID>,<iOS build 5 ID>` from 0a |
| group, message | empty |

Approve the `eas` gate. Read the log against S1–S8. Send me the run link; I read the whole log before step 2.

## 2. Publish (needs the sentence in §6)

Same form, same values, **action publish**, message `0.9.0 staging (#502)` or `(#502 + map fallback)`. Approve `eas`.
The summary lists per platform an **update ID** and a **group ID**: send them to me (they are the rollback keys).

## 3. Phones (A17, iPhone 11)

Open the app, close it completely, open it again (first launch downloads in the background; the second runs it).
Profile → About: Version 0.9.0 · Runtime 0.9.0 · Channel staging · **Code: Update** with the update ID from step 2.
If About still says Built-in after two cold starts: wait one minute on Wi-Fi and repeat once; then report.

- **Interrupted download** (airplane mode during the first launch): nothing changes; the phone keeps its current code
  and downloads again at the next launch (`expo-updates` launches only a fully downloaded, verified update).
- **An update that cannot start**: the phone falls back to built-in code by itself; About shows the emergency launch.
  That is a stop: roll back (§4) and tell me.

Then the round-2 manual checklist (report §14).

## 4. Rollback (each needs Paul's word)

- **To built-in code** (removes the update from both phones): action `rollback-to-built-in`, app `staging`, platform
  `all`. Phones: two cold starts; About shows **Code: Built-in**.
- **To a previous update** after a later one: action `rollback-to-previous`, app `staging`, ONE platform, group = that
  platform's group ID; run once per platform. The workflow refuses a group from another channel.
- Nothing on the server changes in either case; this candidate has no server part.

## 5. Interaction with Main's work

- The update's JavaScript calls only functions present at the attested stage (S3 checks it at run time).
- #500 (website navigation) and Main's optional `clubLocalToUtc` change touch no mobile code and no database function.
- Main's demo-club coordinates (prepared on #486, not applied) are independent: with or without them the map is correct;
  with them, one marker appears on the staging map.
- No migration is needed and none may run with this procedure.

## 6. Authorization sentences (exact)

> I authorize adopting #502 at eb0375e7 as the 0.9.0 staging update.

or, for the successor:

> I authorize adopting aux/090-ota-3 at 21e57b4d as the 0.9.0 staging update.

then:

> I authorize publishing the 0.9.0 staging update from <branch> at <commit> to channel staging, both platforms.

Recommendation recorded, not changed (release tooling): the workflow form defaults to `publish` and `live`; `check`
and `staging` would be safer defaults (F-R2-OTA-1, low — every gate still applies whatever the defaults).
