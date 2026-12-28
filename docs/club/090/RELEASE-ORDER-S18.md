# Stage s18 (0175–0176, deleted accounts read nothing): release order

The database gate refuses every call of an account whose deletion is requested. An app or website that does not know
`account_closed` shows that person errors instead of "Keep my account". So clients first, gate last. Each line is a
separate GO from Paul; a line starts only when the one before it is confirmed.

| # | Step | Owner | Confirmed by |
|---|------|-------|--------------|
| 1 | Reviews: Aux of 0175–0176, Main of the app branches | both | verdicts on #517 with commit ids |
| 2 | One integration candidate on int: website, app and stage files, database unchanged (0174) | Main | all CI green on that commit |
| 3 | Website with `/account-pending` on staging | Main | the page opens; without the gate it is only reached by its address |
| 4 | App update with the pending-deletion screen, Android and iOS, over the air (fingerprints unchanged: builds 7 and 8) | Aux | update ids; opened on Paul's phones |
| 5 | Every tester still on an older update is counted; an account now in the 24 hours is named to Paul | Main | read-only count, no contact with testers |
| 6 | `closed_reads_check` with `BASELINE=1` | Main | every gap shown |
| 7 | Verified backup, 0175; verified backup, 0176 | Main | preflight and postcheck rows all OK |
| 8 | `closed_reads_check` | Main | all passed |
| 9 | Stage attestation and record | Main | attestation run id |
| 10 | Production, only with the public launch, in the same order: website and store versions, then the migrations | both | the public-launch checklist |

Turning back: 0175's undo removes the gate and the rules at once; no client needs a change for it (with no gate the new
screens are simply never reached). Between 3 and 7 nothing changes for anybody.
