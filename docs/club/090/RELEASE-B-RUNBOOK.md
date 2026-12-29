# Release B, the rest: every run with its exact inputs (Main, 29 Dec evening)

int is `907cd48f` (Release B is in it); staging is at 0174. Workflow "Staging database", branch `int/pilot-26nov-staging`, always
`confirm_ref = pwznauyioqykdwodwpvx`. Each numbered line is its own GO. `<int>` = the full commit int is at after step 1.

| # | Run | Inputs | Goes on only if the log says |
|---|---|---|---|
| 1 | int fast-forward to `576b0f97` (tests only) | git push by Main | CI green, Aux ACCEPT |
| 2 | `closed_reads_check` | evidence `baseline` | "closed reads check (baseline): all passed", 35 ok, Q7 ok |
| 3 | `s18_accounts` | | the numbers; anyone in the 24 hours is named to Paul first |
| 4 | "Database backup (verified)", source staging | | RESTORE VERIFIED and the Kept line: run id, sha256 |
| 5 | `apply` 0175 | authorize `apply 0175 closed account reads on staging`, expected_sha `<int>`, evidence `<run id> <sha256>` of 4 | preflight 10 of 10; every postcheck row OK; attestation 0175 |
| 6 | "Database backup (verified)", source staging | | RESTORE VERIFIED |
| 7 | `apply` 0176 | authorize `apply 0176 s18 final hardening on staging`, expected_sha `<int>`, evidence of 6 | every postcheck row OK; attestation 0176, 168 applied |
| 8 | `closed_reads_check` | evidence `after` | "closed reads check (after): all passed" |
| 9 | Phones, 10 minutes | | the list below |
| 10 | `stage_attest`, then its record on int | | staging=0176, 168 applied |

One approval session can cover 4 and 5, and one 6 and 7: the backup must be at most 12 hours old and made at the stage it guards.
Do 5 to 8 in one sitting. Stopping between 5 and 7 is safe: 0175 is complete by itself.

**Phones (step 9).** Android build 7 and iPhone build 8, usual accounts: cold start; book and cancel; open a chat and send a message;
receive one phone notification; Profile with photo; Coaches. Closed-test app (c6.1), one phone: open, sign in, book, cancel.
Any "Something went wrong" on an ordinary account = stop and report.

## Stop conditions
- A check row is not OK, a backup is not RESTORE VERIFIED, or an account in the 24 hours was not expected: stop before the next line.
- 0175 answers `lock timeout`: nothing was applied. Run it again.
- After 5, an ordinary account gets errors, or the push sender's queue grows for 5 minutes: undo.

## Undo (its own GO; about 2 minutes)
`docs/ops/undo/staging-undo-0176-0175.sql`: Paul pastes it into the STAGING project's SQL Editor. One transaction; refuses any other
database and any later stage. Tested: the structure afterwards is exactly 0174's (`d783ddb8…`). It touches no player data. Then run
`stage_attest`. Undo does not bring back an account whose deletion was completed; nothing does, by design.

## Why run 52554798170 failed (the baseline)
4 of 35 rows, all about one live channel; the database, the API and the clean-up passed (Q7 read back: nothing left).
Cause, in the check, reproduced on a real Realtime server: supabase-js replaces a token given by `setAuth()` with the project's
public key right after the join. Staging's key is the older kind, which means "visitor"; Realtime then refuses the listeners.
X joined first, while Realtime was still starting, and got nothing; O joined a running one, whose listeners were in place 0.1 s
earlier, and kept them. Trials: that exact picture 3 of 3; both silent 3 of 3 when started together; both receiving 5 of 5 with
the fix or with a new-style key. The website and the app are not affected: a signed-in client gives its own token each time.
Proof of the fix: `staging_check_real.sh` on Supabase's own programs, baseline 2 of 2, after 2 of 2 (run 52579944835).
