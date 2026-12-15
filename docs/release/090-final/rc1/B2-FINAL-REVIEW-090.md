# B2 backup storage — final review package (WS10, Main, 14 Dec)

**Status: proposal only.** No bucket, key, secret, schedule or workflow change has been created. Source: PR **#466**
`ops/backup-b2-proposal` `2df29321`, `docs/ops/BACKUP-B2-PROPOSAL-090.md` §3–§9 (design, threats, steps A–E,
reviewer claims R1–R9). This page is the index and the decisions; the proposal holds the detail.

**What exists today (unchanged):** `.github/workflows/db-backup.yml` dumps, restores the dump into a scratch database
inside the runner (verification), encrypts with a symmetric passphrase and keeps it as a GitHub artifact (staging with
`keep_staging`; live by hand on `main` with the `live-backup` reviewer). That already satisfies "a verified backup
before a staging promotion". **B2 is not needed for staging; it is what takes live backups out of GitHub.**

## 1. Properties, where each is enforced

| Property | Design (proposal §) | Enforced by |
|---|---|---|
| Private bucket | one bucket, `allPrivate`, prefixes `live/`, `staging/` (§3.1) | B2 bucket type |
| Encryption | **public-key** (gpg) in the runner before upload; private key never in GitHub (§3.4) | the runner has only the public key |
| Key isolation | upload key per environment, held as an **environment** secret (`live-backup`, `staging-backup`), never repository-wide (§3.2) | GitHub environment scoping + reviewer gate |
| Least privilege | upload key: `writeFiles` only, one bucket, one prefix, 365-day expiry (§3.2) | B2 key capabilities (claim R1) |
| Recovery credentials | read-only key (`listFiles`+`readFiles`) and the private key: Paul's password manager + encrypted USB + paper; never GitHub (§3.3, §8.4) | not stored anywhere a workflow can reach |
| Retention and lock | Object Lock **compliance**, 35 days; lifecycle hide at 36 d, delete 1 d later (§3.1) | B2 (claims R3, R4) |
| Integrity | runner restore-verify before upload; sha256 in the run summary and a `.sha256` file; B2 SHA-1 on receipt; Paul compares before decrypting (§3.5) | runner + B2 + Paul's check |
| Restore | `restore-kept-backup.sh` into an empty local database, census compare (§6 E) | Paul's computer |
| Rotation | upload keys yearly; recovery and private keys on suspicion; B2 account 2FA (§3.10) | Paul |
| Owner recovery without any Claude session, GitHub, Vercel or Supabase | B2 login + recovery key + private key + printed runbook (B2-EVIDENCE §3) | Paul alone |
| Monitoring | a failed upload fails the job → one GitHub issue per failure; monthly independent restore is the bucket-side check (§3.9) | GitHub + Paul |
| Cost | $0 expected (below) | B2 pricing; optional $0 caps (R7) |

## 2. Recommended policy

1. **Staging: weekly scheduled backup** (Monday 02:23 Beirut, `cron: '23 0 * * 1'`), the `staging-backup` approval gate
   **kept** (one tap a week), plus a **mandatory verified backup before every consequential promotion**. With #485 the 0136
   apply enforces it (`evidence` = `<run id> <sha256>` of a kept, restore-verified backup ≤ 12 h old, no migration
   after it); without #485 it is a register step only. Daily is not needed for a staging database with synthetic data.
2. **Live: hand-started only**, `live-backup` reviewer kept; one before every live migration and one weekly once a club
   is live. Live goes to B2 (no GitHub artifact).
3. **Monthly restore test** on Paul's computer (§6 E), recorded.

The prepared schedule in #466 is daily and commented out behind `vars.DAILY_STAGING_BACKUP`; the only change for this
policy is the cron line (weekly) and the variable's name. Not done until Paul says so.

## 3. Does it protect against a compromised developer account?

**The backups, yes. The live database, no.** A compromised GitHub account of Paul (or a Claude session acting with it)
can approve its own runs, so it can read an environment's database URL and damage that database (as today). Against
the **backups** it can only upload more files or hide files with the write-only key: it cannot list, read, decrypt,
overwrite or delete a locked version, and cannot shorten the lock (compliance). Hidden versions stay retrievable with the
recovery key (R2). Filling the bucket with junk can at worst hit the $0 cap and stop new uploads, which fails the job
visibly. Recovery after compromise: B2-EVIDENCE §4 (rotate the upload key; restore the newest clean locked backup to a
new project; rotate app credentials).

Compromised application credentials (Supabase service role, Vercel): backups unaffected (different system).
Compromised B2 account: locked versions survive until their lock ends; Paul's local copies are the second line.

## 4. Cost (checked 14 Dec, Backblaze pricing page)

Storage $6.95/TB/30 days, **first 10 GB free**; downloads free up to 3× average stored; classes A, B, C free, class D
2,500/day free. Measured backup size 1.7 MB (full 0.9.0 test database); 35-day retention × 2 sources ≈ 70 files, far
under 10 GB. **Expected $0/month.** Object Lock has no separate charge.

## 5. Shortest owner setup (when authorized; about 30 minutes; each a separate act)

1. Backblaze: account, two-factor, bucket Private + Object Lock on, default **compliance 35 days**, lifecycle 36/1.
2. Three keys: `gh-live-upload` (write only, `live/`), `gh-staging-upload` (write only, `staging/`), `paul-recovery`
   (read only). Values into the password manager only.
3. On your computer: one gpg key pair; send Main the **public** key file; private key to password manager + USB + paper.
4. GitHub → Environments → add `B2_KEY_ID`, `B2_APP_KEY` to `live-backup` and `staging-backup` (names only ever shown).
5. Review and approve the workflow change (not yet written: upload to B2, weekly staging schedule).
6. First live backup by hand; then the first restore test on your computer.

## 6. Still to verify live (after authorization only)

R3 master-key delete refused under compliance; R4 lifecycle versus lock; R1/R2 upload-key refusals; R7 $0 caps.

## Classification

B2: **Blocks production only** (live backups must leave GitHub before a club's real data is held). Staging uses the
existing verified backup. Writing the workflow change: after Paul approves this design.
