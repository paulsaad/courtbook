# 0.8.0 device-fixture campaign: the sequence as it stands on 12 Dec (Campaign IV, WS28; corrected 12 Dec, Paul's priority 5)

**Correction (12 Dec, Paul):** S1 (closing the legacy booking doors on staging) and the verification after it, manual
and automated, are **completed**. They were listed below as operations still to execute; they are now recorded as done
and must not be run again. The remaining operations start at step 8 (after the pre-checks 0–2).

Nothing on this page was run, loaded, retired or removed by Main. This page updates the one-page operator checklist (#379,
`docs/release/OPERATOR-CHECKLIST-080.md`, 11 Dec) to the heads read on GitHub at about 01:45 UTC on 12 Dec (read-only).
The detailed steps, expected outputs and stop rules are unchanged in `OPERATOR-RUNBOOK-080-FINAL.md` (#379).

## Heads (read-only check)

| Item | Value | Since the 11 Dec checklist |
|---|---|---|
| int (`int/pilot-26nov-staging`) | `568006c0` (#433 merged) | moved from `27951a13`: #433 (post-S1 verification, the combined successor of #393 + #431) merged by Paul on 11 Dec evening |
| candidate 9 | `56e79127` (`cand/080-app-9`) | unchanged |
| build commit | `b4a7498d` | unchanged; Android #21 and iOS #23 built; Paul confirmed both installs |
| fixture list | `.github/scripts/device-fixtures/files.sha256`: `# ref 2af15931…` (dfx-080-c9.1) | unchanged |
| #410 | merged (`27951a13`) | unchanged |
| #419 (record 0135) | open draft `f0adde84` | still open: step 0 needs it |
| #421 (S1 rehearsal evidence) | open draft `523ea0a1` | unchanged (evidence; no merge needed for the sequence) |

## The sequence

The only change from the 11 Dec checklist is step 0.

| ☐ | Step | Who | Writes? | Phrase | You should see |
|---|---|---|---|---|---|
| ☐ | 0 | Paul | — | — | **#419 merged** (record correction: staging at 0135). #393's content is already in int through #433 |
| ☐ | 1 | Main | no | — | int `568006c0` or later, #410 in it, fixture ref `2af15931…` |
| ☐ | 2 `device_fixtures_check` | Paul + approval | no | — | `fixture state: none`, `0 0 0 0` |
| ☐ | 8–9 fixtures | Paul + approval | **yes** | `load device fixtures on staging` + evidence `2af15931…` | the loaded counts match the runbook |
| ☐ | 10 | Paul, phones | — | — | the device sessions are done (Aux's C9 guide) |
| ☐ | 11 retire | Paul + approval | **yes** | `retire device fixture accounts on staging` | the same day as step 9 |
| ☐ | 12 | — | — | — | wait for the tokens to expire (at least 65 minutes) |
| ☐ | 13 remove | Paul + approval | **yes** | `remove device fixtures on staging` | `0 0 0 0` |
| ☐ | 14 | Paul + approval | no | — | the real-data check is clean |
| ☐ | 15 | Paul | — | — | staging sign-off |

### Already completed (record only; do not execute again)

| Step | What | Evidence |
|---|---|---|
| 3 | B1–B7 (register §16a) | done before S1 |
| 4 `check` | 127 migrations to `0135_push_token_possession.sql`, nothing pending | done before S1 |
| 5–6 S1 | the legacy booking doors closed on staging (phrase `close the legacy booking doors on staging`); postcheck passed | completed (Paul, 11 Dec) |
| 6b | automated post-S1 verification (#433, merged into int at `568006c0`) | completed |
| 7 | manual post-S1 verification on the phones (0.8.0 still books; 0.7.x answers `update_required`) | completed (Paul) |

If a phone or a build changes before step 8, step 3's checks are repeated for that phone only; S1 is never repeated.

## Interplay with 0.9.0 (new on this page)

1. **Order.** Finish this 0.8.0 sequence before any 0.9.0 migration (0136+) is applied to staging.
   - The 0.8.0 fixture (`dfx-080-c9.1`) was qualified at 0135.
   - The 0.9.0 club fixture (`dfx-090-club.1`) needs 0136–0148 (0.9.0 stage s7 or s8).
   - The two fixtures never coexist: the 0.8.0 one is removed (step 13) before 0.9.0 is applied.
2. **Map.** While any fixture club is loaded and active on staging, it appears in the staging app's club list. With
   #436, it also appears on the map. That is expected on staging; it is never on live.
3. **Never on live.** No fixture of either version is ever loaded on live. Health check H-090-5
   (`OPERATIONS-CAMPAIGN-IV.md`) reports any fixture club visible on live.

**Never:** `apply`, `undo_*`, `pilot_0093_rollback`, `reset_demo`; reopening the legacy doors by hand; approving the
`staging` environment for a step you did not mean to run.
