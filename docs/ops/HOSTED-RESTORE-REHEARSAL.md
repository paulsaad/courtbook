# Restoring a backup into a hosted Supabase project: the rehearsal (built and self-tested 30 Dec, NOT run on a hosted project)

Why: every backup is already restored and compared on the GitHub runner. It has never been restored into a hosted project,
which is what a real recovery would be. Needs its own GO: `GO hosted restore rehearsal`.

**Target:** a NEW, empty, throwaway project in the organization MatchSlot (Pro), never production or staging. Only a Pro project gets the
daily backup that step 5 needs. About $10 a month, billed by the hour while it exists. Exact inputs: `PRODUCTION-TRIAL.md`.
**Source:** production's own backup from the trial (LAUNCH-DAY A6), recommended: it also proves production's passphrase and its Windows line
ends. It holds the three existing accounts' data, so the project is deleted after step 6, the next day. Or a staging backup, test data only.

| # | Step | Who | Must be true before going on |
|---|---|---|---|
| 1 | Supabase → New project `matchslot-restore-test`, Frankfurt, PostgreSQL 17 | Paul | a new ref |
| 2 | Connect → Session pooler: the address, with the new project's password, as the secret `RESTORE_TARGET_DB_URL` in the GitHub environment **live-backup** (for a staging backup: **staging-backup**) | Paul | — |
| 3 | GO; workflow **Hosted restore rehearsal**, from `main`, mode `hosted`, source, the new ref, that backup's run and sha256; Paul approves | Main starts | "HOSTED RESTORE VERIFIED", 0 different |
| 4 | Note the seconds it prints: with entering the settings, this is the real recovery time | Main | — |
| 5 | **Practice of the real way back.** Keep the project one night, until it has a daily backup of its own. Then in its SQL Editor: `create table public.restore_practice_mark ();` and restore that daily backup from Database → Backups | Paul | it says finished; note the minutes |
| 6 | The same workflow, step `compare` (writes nothing) | Main starts, Paul approves | "IN-PLACE RESTORE VERIFIED": 0 different, the mark is gone |
| 7 | Delete the project and the secret | Paul | gone |

The job refuses production, staging, a target that holds anything, and a file that isn't the one named; the restore is one transaction,
so a failure leaves the target empty. Self-test on Supabase's own stack in every change of these files, from the finished database and from production's exact 0077.
**If step 5's own daily backup doesn't appear in time:** Supabase's "Restore to new project" (LIVE project → Database → Backups) copies one of production's daily
backups into a new project and leaves production untouched; `compare` then runs against that copy. It is available now (paid plan, physical backups). It shows its cost first, leaves out
photo files, sign-in settings and API keys, and such a copy can't be copied again. Only before launch: from group H on the database holds scheduled jobs, and they
start by themselves in the copy, with production's Vault secrets.

What a restore does not bring back: club photo files (Storage bucket `club-media`; workflow **Club photos backup** keeps those. Players' profile photos are inside the database and do come back), Auth settings (providers, SMTP, redirect addresses), API keys,
Vault secrets, and the database settings of the project. A real recovery needs those entered again: the settings checklist in
LAUNCH-CHECKLIST.md is that list.
Real recovery on production, if ever needed, is a different decision: restoring over it, or pointing the website and apps at a
new project. The second needs a new app build, because the app holds the project's address.

