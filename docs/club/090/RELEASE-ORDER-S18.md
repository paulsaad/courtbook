# Stage s18 (0175–0176, deleted accounts read nothing): release order

The database gate refuses every call of an account whose deletion is requested. An app or website that does not know
`account_closed` shows that person errors instead of "Keep my account". So clients first, gate last.

TWO separate commits, because of the update gate (.github/scripts/stage-attestation-check.mjs: an app update is
published only from a commit whose migration files are EXACTLY staging's):
- **R1, the clients**: the website (`prep/r1-clients`; 0175 is only a draft file there), the app's
  pending-deletion screen and the Arabic wording. NO 0175/0176 in supabase/migrations, app requirement stays s17.
  With 0175 in the tree the app update would be refused until staging has the gate: the wrong way round.
- **R2, the gate**: 0175, 0176, their checks, staging-db wiring (dev/128 from `3f6a34fc`), app requirement s18 (Aux).

**Who is on which app.** One staging database serves two apps:
- the staging app (Android build 7, iOS build 8: Paul's phones), updated from int. R1 reaches these;
- the closed-test app on Google Play and TestFlight (external testers), c6.1 = `release/closedtest` `1fd2cae6`, its own
  update channel. R1 does NOT reach it, and it is not changed.

So 0175 must be safe for c6.1 AS IT IS. Checked on 28 Dec (`dev/128-closed-reads` `fd08a7c7` and later):
- every call c6.1 makes is allowed at 0176 as at 0174 (stage-compat, 0 differences);
- its real booking code through the real API with the gate live: 71 of 71, the same as without the gate;
- an account in the 24 hours: Profile opens and "Keep my account" works; the other screens say "Something went wrong";
- a gate refusal is not taken for a lost session, so nobody is signed out by mistake;
- a closed account is signed out at the next start, as before.
The count in step 8 names which of those accounts are still on c6.1 (no pending screen there; the website page serves them).
Step 5 uses a test account, never Paul's own: request, see the screen, Keep; request again, "Delete my account now…" opens its confirmation, not confirmed.
c6.1 itself never starts the 24-hour request (its deletion closes at once); only the website and the staging app do.

Each line is a separate GO from Paul and starts only when the one before it is confirmed.

| # | Step | Owner | Confirmed by |
|---|------|-------|--------------|
| 1 | Reviews: Aux of 0175–0176, the website and R1; Main of the app branches | both | verdicts on #517 with commit ids |
| 2 | R1 on int; staging stays 0174 | Main | all CI green on that commit |
| 3 | R1 website on staging | Main | `/account-pending` opens; nothing else changes for anybody |
| 4 | Read-only `stage_attest` on the R1 commit, and its record (the update gate needs an attestation of this code, under 24 h old) | Main | run id; staging=0174, 166 applied |
| 5 | R1 update of the STAGING app over the air: Android build 7, iOS build 8 | Aux | update ids; both opened on Paul's phones, with one 24-hour request made and kept |
| 6 | R2 on int | Main | all CI green, including the database suites at 0176 |
| 7 | `closed_reads_check` with `BASELINE=1` | Main | every gap shown |
| 8 | Accounts in the 24 hours or closing now (0175's preflight row), each named to Paul before going on | Main | the number |
| 9 | Verified backup, 0175; verified backup, 0176 | Main | preflight and postcheck rows all OK |
| 10 | `closed_reads_check`; then c6.1 opened on one phone: sign in, book, cancel | Main, Paul | all passed |
| 11 | Stage attestation and record (the next staging-app update needs it, from R2 or later) | Main | run id |
| 12 | Production, only with the public launch, in the same order: website and store versions, then the migrations | both | the public-launch checklist |

After step 9 a closed-test update (c6.2) needs int's new record merged into its line first, as c6.1 did.

Applying 0175 locks every table for a moment. If one is busy for 5 seconds it gives up and leaves nothing; it is then
run again. Under constant traffic it applied at once and no player request failed (apply_under_traffic.sh).

Turning back: before step 9 there is nothing to undo. After it, 0175's undo removes the gate and the rules at once; no
client needs a change for it.
