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
The deletion screen is looked at only with the staging action `deletion_test` and its throwaway account (DELETION-TEST.md),
never by asking for deletion on a phone: with an ordinary account "Delete my account" closes it AT ONCE, no 24 hours.
c6.1 itself never starts the 24-hour request (its deletion closes at once); only the website and the staging app do.

**An active account and a requested one are two different questions.** (29 Dec)

| Client | Active account at 0176 | Account in the 24 hours at 0176 |
|--------|------------------------|---------------------------------|
| c6.1, closed test (`1fd2cae6`) | same as at 0174 | Profile opens, Keep and Delete now work; other screens "Something went wrong" |
| staging app of 26 Dec (`a9ef1a43`) | same as at 0174 | the same, in Settings instead of Profile |
| C2, on build 7 and build 8 (`96d82b8c`) | same as at 0174 | the same, in Settings instead of Profile |
| Release A app | same as at 0174 | the pending screen: Keep, Delete now, Sign out |
| website before release A | same as at 0174 | no pending page exists, and signed-in pages can't load their data: why the website goes first |
| website of release A | same as at 0174 | /account-pending: Keep, Delete now, Sign out (Chrome, English and Arabic) |

Each line is a separate GO from Paul and starts only when the one before it is confirmed.

## Release A: website and app, database unchanged at 0174 (`prep/r1-clients`)

| # | Step | Owner | Confirmed by |
|---|------|-------|--------------|
| A1 | release A on int | Main | all CI green on int |
| A2 | website on staging | Main | `/account-pending` opens; signed-in pages as before |
| A3 | staging-db `stage_attest` (read only) on that commit, and its record | Main | run id; staging=0174, 166 applied |
| A4 | update of the STAGING app: Android build 7, iOS build 8 (c6.1 is not touched) | Aux | update ids |
| A5 | Paul's phones, ordinary use only: open, sign in, book, cancel. No deletion | Paul | both phones |

Undo A: the website's previous deployment is promoted again; the app gets a new update from the C2 commit, or the built-in
version. The database was not touched.

## Between A and B
| # | Step | Owner | Confirmed by |
|---|------|-------|--------------|
| M1 | step M on int: the backup fix (`fix/backup-shared-snapshot`), `deletion_test`, `s18_accounts`; only once the Release A update is out. From then on a backup made by the old code no longer allows an apply | Main | CI green |
| M2 | one staging backup with it, as its rehearsal | Main | RESTORE VERIFIED, encrypted copy kept |
| M3 | `deletion_test`: check, request, look at both phones, Keep, remove (each its own GO) | Main, Paul | the pending screen seen; the account and everything of it removed |

## Release B: the gate (`prep/r2-candidate`: release A + 0175, 0176 + app requirement s18)

| # | Step | Owner | Confirmed by |
|---|------|-------|--------------|
| B1 | release B on int | Main | all CI green, the database suites at 0176 included |
| B2 | staging-db `s18_accounts` (read only) | Main | the numbers; every account in the 24 hours named to Paul before going on |
| B3 | staging-db `closed_reads_check`, evidence `baseline` (makes and removes 3 throwaway accounts) | Main | every gap shown, clean-up confirmed |
| B4 | verified backup, then apply 0175 | Main | preflight 10 of 10, postcheck all OK |
| B5 | verified backup, then apply 0176 | Main | postcheck all OK, the push worker's role included |
| B6 | `closed_reads_check`, evidence `after`; c6.1 on one phone: sign in, book, cancel; one push arrives on a STAGING-app phone (live since 29 Dec; c6.1 has no push), and the sender's queue stays empty | Main, Paul | all passed |
| B7 | `stage_attest` and its record (the next staging-app update needs it, from release B or later) | Main | run id |

Production comes only with the public launch, in the same order. After B5 a closed-test update needs int's new record first.

Stop between B4 and B5: nothing is broken. 0175 is complete by itself; 0176 only checks it.

**0175 while people use the app** (`activation.sh`, `apply_under_traffic.sh`): it locks every table for a moment. A table
busy for 5 seconds makes it give up and leave nothing; run it again. An error at its end, or a connection cut before its
commit, also leaves nothing. No request of a player failed in any of these. PostgREST takes the gate up within about
50 ms; until then the read rules already return no rows. A call already running when its account asks for deletion finds
no rows from then on.

**Undo B:** apply `supabase/rollback/0176_down.sql`, then `0175_down.sql` (each with a GO). They reset the setting first and
keep an empty gate function, because PostgREST fails every request when the function it names is gone. Running them twice
does no harm. The API then answers exactly as at 0174.

| Can be undone | Cannot be undone |
|---------------|------------------|
| the gate, the read rules, the Realtime setting, the own-rows rules, the index, `delete_account_data`'s body | data of an account whose deletion was COMPLETED: name, sign-in, messages, levels, and from 0175 on also its notices. Only a backup from before holds them, and a deleted person's data is not brought back |
| a request in its 24 hours (Keep my account) | a closed account (from "Delete my account" on) |
