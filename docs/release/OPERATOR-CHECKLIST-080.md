# 0.8.0 on staging: one-page checklist (11 Dec, campaign II)

The detail for every step is in `OPERATOR-RUNBOOK-080-FINAL.md`; this page is only the order. Nothing here is authorized
or run. Stop at the first line that does not show what it should, and tell Main and Aux the time and the run number.

**Consistency review, 11 Dec, ~13:00 UTC.** Each item was checked on GitHub, read only:

| Item | Value | Result |
|---|---|---|
| int | `27951a13` | unchanged |
| candidate 9 | `56e79127` | unchanged |
| build commit | `b4a7498d` | unchanged |
| fixture list | `# ref 2af15931…` | as expected |
| #410 | merged | as expected |
| #394 | closed; GitHub shows it as merged because its commits are inside #410 | as expected |
| #393, #419, #421 | open drafts, heads `8f145d16`, `f0adde84`, `523ea0a1` | as expected |

The runbook, the register (§16a, B1–B7 done) and the review packages agree. No correction was needed.

| ☐ | Step | Who | Writes? | Phrase | You should see |
|---|---|---|---|---|---|
| ☐ | 0 | Paul | — | — | #393 and #419 merged (separate authorization each; packages in `REVIEW-PACKAGES-393-419.md`) |
| ☐ | 1 | Main | no | — | int, its tree, #410 and the fixture ref as above |
| ☐ | 2 `device_fixtures_check` | Paul + approval | no | — | `fixture state: none`, `0 0 0 0` |
| ☐ | 3 | — | — | — | B1–B7 already done (register §16a). Repeat only if a phone changed. |
| ☐ | 4 `check` | Paul + approval | no | — | `127 0001_init.sql … 0135_push_token_possession.sql`, nothing pending; then Main writes "S1 prerequisites met" |
| ☐ | 5–6 S1 | Paul + approval | **yes** | `close the legacy booking doors on staging` | the postcheck passes (runbook step 6) |
| ☐ | 7 | Paul + approval, phones | throwaway rows only | — | the 0.8.0 phones still book; 0.7.x answers `update_required` |
| ☐ | 8–9 fixtures | Paul + approval | **yes** | `load device fixtures on staging` + evidence `2af15931…` | the loaded counts match the runbook |
| ☐ | 10 | Paul, phones | — | — | the device sessions are done |
| ☐ | 11 retire | Paul + approval | **yes** | `retire device fixture accounts on staging` | same day as step 9 |
| ☐ | 12 | — | — | — | wait for the tokens to expire |
| ☐ | 13 remove | Paul + approval | **yes** | `remove device fixtures on staging` | `0 0 0 0` |
| ☐ | 14 | Paul + approval | no | — | the real-data check is clean |
| ☐ | 15 | Paul | — | — | staging sign-off |

**Never:** `apply`, `undo_*`, `pilot_0093_rollback`, `reset_demo`; reopening the legacy doors by hand; approving the
`staging` environment for a step you did not mean to run.
