# Restoring a backup into a hosted Supabase project: the rehearsal (prepared, NOT run)

Why: every backup is already restored and compared on the GitHub runner. It has never been restored into a hosted project,
which is what a real recovery would be. Needs its own GO: `GO hosted restore rehearsal`.

**Target:** a NEW, empty, throwaway Supabase project, never production or staging. It may cost money: on a paid organization an
extra project is billed by the hour while it exists (about $10 a month on the smallest size); on a Free organization it is free, but
only two active projects are allowed and MatchSlot already has two. Paul decides which.
**Source:** the newest verified STAGING backup (test data only). Production's data is not used for a rehearsal.

| # | Step | Who | Must be true before going on |
|---|---|---|---|
| 1 | Supabase → New project `matchslot-restore-test`, region Frankfurt, PostgreSQL 17 | Paul | its ref is neither `lgujf…` nor `pwzna…` |
| 2 | Download the encrypted staging backup; check its sha256 against the run's Kept line | Paul | equal |
| 3 | Restore, on Paul's computer with the script, or in a one-off workflow with its own environment and approval: decrypt; `roles.sql`, `schema.sql`, `data.sql` (replication role), `security.sql`, in one transaction | Main, script | no error |
| 4 | Compare: row counts, data hashes, security, structure (the same comparison as `db-backup.yml`) | Main | 0 different |
| 5 | Sign in with one test account through the new project's own address; read its bookings | Main | works |
| 6 | Measure the time from step 3 to 5: this is the real recovery time | Main | noted in the launch plan |
| 7 | Delete the project | Paul | gone from the list |

What a restore does not bring back: photo files (Storage objects), Auth settings (providers, SMTP, redirect addresses), API keys,
Vault secrets, and the database settings of the project. A real recovery needs those entered again: the settings checklist in
LAUNCH-CHECKLIST.md is that list.
Real recovery on production, if ever needed, is a different decision: restoring over it, or pointing the website and apps at a
new project. The second needs a new app build, because the app holds the project's address.

Not yet built: the one-off workflow for step 3. It is written only after Paul chooses where to run it, because it needs a new
credential place.
