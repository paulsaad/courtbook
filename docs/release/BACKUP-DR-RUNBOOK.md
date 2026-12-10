# MatchSlot database backup and disaster recovery: operator runbook (Main, 10 Dec night)

This runbook is for the person who runs a backup or a restore: Paul, or Main/Aux on Paul's explicit go. Nothing in
it runs by itself. Every action that touches staging or live needs Paul's approval in the GitHub environment.
Running it on live also needs Paul's explicit instruction for that run.

## 1. Taking a verified backup

**Where:** Actions → **Database backup (verified)** → Run workflow.

**Inputs:**
- `source` = `staging`, or `live` (live only on `main`).
- For a staging backup that must be KEPT: tick `keep_staging`. Without it the run is a rehearsal that keeps nothing.
- `keep_days`: 30 unless you have a reason.

**What a successful run proves.** The run's last lines say `RESTORE VERIFIED`, then
`Kept: <name>.tar.gpg sha256 <hash>`. That means all of the following happened:

1. The dump came from the right project over verified TLS. The source was opened read only.
2. The dump restored into a fresh local Supabase in ONE transaction: roles, schema, data, then the source's exact
   permissions.
3. The restored copy matched the source: every table's row count, every public table's data hash, auth and storage
   records, every security setting and the schema fingerprints.
4. The comparison was not empty. The twelve required lines (bookings, payments, accounts, schema, policies,
   functions, grants, server version) were present on BOTH sides. See WS9 below.
5. The encrypted file opens with the passphrase and contains roles, schema, data, security and counts.

**Write down:** the run id, the artifact name and its sha256 (from the run summary).

**A run that ends in any of these keeps NOTHING. That is correct; do not retry blindly:**

| Message | Meaning | What to do |
|---|---|---|
| `The source connection is not encrypted and verified` | TLS or CA problem | Stop. Check the CA file and the connection string with Main. |
| Restore precheck lists missing tables or columns (`auth.*`, `storage.*`) | the hosted platform moved ahead of the local stack | Main pins the local service version named in the message. Never loosen the check. |
| `The restore failed` | the dump does not restore | Stop. Keep the run log. Main investigates (values in the log are hidden). |
| `DIFFERENT: <check> source=… restored=…` | the copy is not the source | Stop. This is the case the backup exists to catch. |
| `REQUIRED LINE MISSING: <line>` | a snapshot came back empty or cut short | Stop. A broken snapshot must never pass as "equal". |
| `changed during the dump (sign-in data)` | only `auth.sessions` / tokens differ, on both sides | Reported, not failed. This is normal on a live system. |
| `BACKUP_PASSPHRASE is not set` / `STAGING_BACKUP_PASSPHRASE … shorter than 32` | a secret is missing | Paul sets the secret in the environment. Nothing is ever kept unencrypted. |

## 2. Restoring (only on Paul's explicit instruction; never onto a database in use without a fresh backup of it)

1. **Choose the target.** Prefer a NEW Supabase project, or the local stack, over the damaged one. Restoring over
   live is a last resort and needs its own backup first (section 1).
2. **Get the file.** Download the artifact from the run (section 1 record). Check its sha256 against the recorded
   one. A different hash means stop.
3. **Decrypt locally:**
   `gpg --batch --pinentry-mode loopback -d <name>.tar.gpg > <name>.tar`. The passphrase is typed or piped from the
   password manager; it never goes on the command line or into a file. Then `tar -xf <name>.tar` gives `backup/`.
4. **Restore with the same steps the workflow proved:**
   `psql "$TARGET" -X --single-transaction -v ON_ERROR_STOP=1 -f roles.sql -f schema.sql -c 'SET session_replication_role = replica' -f data.sql -c 'SET session_replication_role = origin' -f security.sql`.
   Any error rolls the whole restore back. Nothing is half-restored.
5. **Verify before anyone uses it.** Run `.github/scripts/db-snapshot.sql` on the target and compare it with
   `backup/counts.txt`. That file is the source snapshot taken during the backup, and it is inside the encrypted file.
   Use the same comparison as the workflow's step (`backup-compare.py` exercises it). Every line must match, apart from
   the documented tolerances, and the twelve required lines must be present. If anything differs, the target is not
   used.
6. **Point the apps at it** only after step 5, and only on Paul's go. That means the website environment variables
   and the app's Supabase URL (a new build or OTA is its own decision).
7. **Delete** the decrypted files from the machine.

## 3. What is proved locally, and what only a real run proves

| Property | Proved by |
|---|---|
| A differing restored copy is never reported verified (counts, data hashes, accounts, security, schema, Postgres version) | `.github/tests/backup-compare.py` (20 cases; 15 before WS9) |
| **WS9:** two empty snapshots, two snapshots cut short the same way, snapshots without data hashes, a sign-in table missing on either side: all refused | `backup-compare.py` WS9 cases (5); all 5 FAILED before the fix (vacuous "RESTORE VERIFIED") |
| The twelve required lines are written by `db-snapshot.sql` on a working database | checked on a local 0.9.0 copy (182 lines, all 12 present) |
| Dump and fingerprint come from one snapshot (no heartbeat between them) | `.github/tests/backup-snapshot.sh` (15; #403) |
| Read-only sessions hold through a transaction pooler; the token is never forwarded on a redirect | `.github/tests/readonly-sessions.sh` (28), `live-backup-proof-http.py` (#398) |
| The restore precheck finds platform-version gaps before restoring | `.github/tests/backup-restore-precheck.sh` |
| The real Supabase CLI, hosted TLS, a full-size restore | only a real run (staging rehearsal first) |

## 4. Never

- Never keep or upload an unencrypted dump. Never put a passphrase on a command line or in a log.
- Never mark a backup good by hand. "Verified" is only the workflow's own `RESTORE VERIFIED` line.
- Never restore over a database without a verified backup of it taken first.
- Never weaken a check to get a run through. Pin the version the message names, or stop.
