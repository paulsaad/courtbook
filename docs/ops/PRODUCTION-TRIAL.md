# Production trial, read only, and the hosted restore (LAUNCH-DAY A4 to A7): every run with its inputs

Nothing here writes to production. The first run that could (`ledger`) is not part of it.

| # | GO | What | Inputs | Goes on only if |
|---|---|---|---|---|
| T1 | `GO launch tools to main <commit>` | Main moves `main` forward, subject `[no-deploy]` | the frozen commit, all CI green | Vercel skips the build |
| T2 | — | Paul: GitHub environment `live-db`: required reviewer Paul, administrators can't bypass, branch `main` only. **Before any live-db run:** GitHub creates a missing environment by itself, without a reviewer | | Paul has seen all three |
| T3 | — | Paul: secret `LIVE_DB_URL` in `live-db` and `live-backup`. Supabase, LIVE project → Connect → Session pooler, with the database password (reset on 22 November, in his password manager). Never as a repository secret | | `BACKUP_PASSPHRASE` still listed in `live-backup` |
| T4 | `GO production trial` (covers T4 and T5) | **Production database**, `main` | `action=identify`, `confirm_ref=lgujfbwunokobjxlvpuf` | exactly 0077, the two recorded rights differences, nothing else |
| T5 | same | **Database backup (verified)**, `main` | `source=live`, `keep_days=3` (T7 and T9 read it) | RESTORE VERIFIED, 0 different, one Kept line |
| T6 | — | Paul: the file in two places, its sha256 compared; new empty project, address as `RESTORE_TARGET_DB_URL` in `live-backup` | organization MatchSlot, Frankfurt, PostgreSQL 17, a new password. If the form offers automatic row security: off (it adds an object of its own, and the comparison would show it) | |
| T7 | `GO hosted restore rehearsal` (covers T7 and T9) | **Hosted restore rehearsal**, `main` | `mode=hosted`, `source=live`, `step=restore`, the new ref, T5's run and sha256 | HOSTED RESTORE VERIFIED |
| T8 | — | Paul, the next day: the mark, then Supabase's own restore of the project's daily backup (HOSTED-RESTORE-REHEARSAL, step 5) | | finished; minutes noted |
| T9 | same as T7 | the same workflow | `step=compare` | IN-PLACE RESTORE VERIFIED |
| T10 | — | Paul: deletes the project, `RESTORE_TARGET_DB_URL` and both `LIVE_DB_URL`; the GitHub copy of the backup is deleted on his word | | |

**Stop:** `identify` says anything else; the backup isn't verified; a run asks for no approval (cancel it: the environment isn't protected).
T4 and T5 also prove the direct connection after the move to the new organization.
Approvals: T4, T5, T7, T9.
