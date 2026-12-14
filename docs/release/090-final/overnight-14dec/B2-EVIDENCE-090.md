# Private B2 backup: evidence package for the independent reviewer (WS17, Main, 14 Dec)

**Status: nothing is set up.**
- No account, bucket, key, upload or backup exists or was run.
- The staging backup approval gate stays.
- This continues `ops/backup-b2-proposal` #466 (`2df29321`), §3–§9, claims R1–R9.

**Sources:** the vendor's own documentation, re-read 14 Dec, and local measurements.
- Backblaze pricing: backblaze.com/cloud-storage/pricing and transaction-pricing.
- Backblaze docs: Object Lock, application keys, lifecycle rules.
- GnuPG documentation.

Anything below that depends on behaviour **not** documented by the vendor is marked **needs a live test**. Those tests are listed in §4 and run only after authorization.

## 1. The claims, one by one

| # | Claim | Mechanism | Prerequisite (configuration) | Reproducible verification (after setup, read-only except where stated) | Known limitation | If the claim is false |
|---|---|---|---|---|---|---|
| R1 | The upload key cannot list, read, delete or replace existing backups | B2 application key restricted to **one bucket**, a **name prefix** and the capability **`writeFiles` only** | Key created with exactly `writeFiles`, bucket = backups, prefix `matchslot/` | With the upload key: `b2 ls` → refused; `b2 download-file` → refused; `b2 delete-file-version` → refused; upload a file with an existing name → a **new version**, the old one listed by the recovery key | Uploads are versioned, so a stolen key can add junk files (cost and noise, not loss) | A stolen GitHub secret could delete backups. Mitigated by R3 (lock), so it would be detected and recoverable |
| R2 | "Hiding" is not deleting | `writeFiles` includes `hide_file`; a hidden version stays retrievable by id | Recovery key with `listFiles` + `readFiles` (+ `listAllBucketNames`) | Hide a test file with the upload key; list versions with the recovery key → version present; download it by id → bytes identical | A careless restore that only reads the latest visible names would miss hidden versions; the runbook lists versions | Restore picks the wrong copy; corrected by listing versions |
| R3 | Compliance-mode Object Lock cannot be shortened or removed, not even by the account owner | B2 Object Lock, **compliance** mode, default retention 35 days, set at bucket creation | Bucket created **with** Object Lock enabled (it cannot be added later); default retention Compliance 35 days | `b2 get-bucket` shows `defaultRetention: compliance 35 days`; try `update-file-retention` to shorten → refused; try `delete-file-version` with the master key → refused | Account **closure** or a court order is outside the vendor's promise; **needs a live test**: confirm "refused" for the master key | A compromised B2 owner account could delete backups. Then the two local copies (Paul's computer) are the fallback |
| R4 | Lifecycle rules never remove a locked version | Lock retention is enforced before any lifecycle deletion | Lifecycle: hide after 36 days, delete hidden after 1 day | Upload a test file under a 1-day test bucket lock and a 0-day lifecycle; it is still there until the lock ends (**needs a live test** in a throwaway bucket) | — | Silent loss of old backups (detected by the monthly restore, §1 R9) |
| R5 | Neither GitHub nor Backblaze, nor both together, can read a backup | The dump is encrypted inside the runner to Paul's **offline public key** (gpg). The private key never touches GitHub, B2 or any Claude session | Public key stored as a repository variable (public, not secret); private key and passphrase only on Paul's devices and a paper copy | Encrypt a sample in the workflow; download it; `gpg --list-packets` shows a public-key packet for Paul's key id only; decrypt on Paul's computer only | **Today's** staging/live backups use a symmetric passphrase held as a GitHub secret (db-backup.yml). R5 holds only after the switch to a public key | GitHub compromise = backups readable. That is today's state, which this proposal removes |
| R6 | Two Claude sessions on Paul's GitHub account are not independent approvers | GitHub environment protection with **Paul** as the required reviewer; sessions cannot approve (the proxy refuses the environments API) | Environment `backup-live` with Paul as reviewer; no bypass for admins | Try to approve the run from a session → refused; check the environment settings page | Paul approving on his phone is the control; a stolen phone with GitHub signed in is out of scope | An unattended run could push data out; the gate stays |
| R7 | Expected cost $0/month | First **10 GB free**; storage $6.95/TB/30 days beyond; Class A, B, C transactions **free**; Class D (event notifications, not used) 2,500/day free; downloads free up to **3×** the average monthly stored volume, then $0.01/GB (pricing page, 14 Dec) | No Object Lock surcharge: none is published. Pay-as-you-go account | B2 "Caps & Alerts": set the storage cap to **$0** and daily transaction caps to **$0**. Then any cost blocks instead of billing | Pricing can change; the $0 caps make a change visible as a refusal, not a bill | A small monthly charge (see §2 for when) |
| R8 | The staging approval gate stays | db-backup.yml `environment:` approval | Unchanged | Run → waits for Paul | One tap a day for staging (Paul's choice: daily or weekly) | — |
| R9 | A monthly restore on Paul's computer is the integrity check of what is in the bucket | Download the latest version with the recovery key, decrypt with the offline key, restore into a local Postgres, compare counts with the recorded snapshot | Recovery key on Paul's computer only; Postgres or Docker installed | `restore_rehearsal_090.sh`-style comparison (V1–V5) and the WS18 checks: checksum, counts, relationships | Needs Paul's computer for about 30 min a month | Undetected corruption. The gpg integrity check and the checksum detect damage at restore time anyway (WS18 D2, D5) |

## 2. Cost assumptions behind "$0", checked

**Measured on 14 Dec.**
- A compressed dump of the local 0.9.0 test database (2,136 bookings, 1,089 ledger rows, full schema) is **1.7 MB**.
- Plain SQL (as `supabase db dump` writes it) compresses with gzip to about the same order.

**Projection, deliberately generous.**
- 5 pilot clubs at 100 bookings a day in total is about 36,500 bookings a year: roughly **+20 MB a year** compressed, with ledger, notices and chat.
- Daily backups kept 35 days, for 2 sources (staging and live): about **70 files**. At 5 MB average that is about **350 MB**, far under 10 GB.

**When cost would start.**
- Stored volume above 10 GB. At 70 retained files that means an average backup above about **140 MB compressed**, about 7–10 years of the projection above, or a change to the retention.
- Restores: downloads up to 3× stored volume per month are free. One full restore a month is a fraction of that.
- Storage objects (club photos and logos) are **not** in this backup. If they are added later, re-estimate.

## 3. What Paul personally controls, in plain words

To be able to recover **without** GitHub, Vercel, Supabase, or any Claude session:

1. **The B2 account** (email, password, two-factor) is Paul's alone. Nobody else gets the master key.
2. **The private decryption key and its passphrase** live on Paul's computer, plus a printed copy in a safe place.
   - Lose both and **no backup can ever be read**: not by us, not by Backblaze.
3. **The recovery key** (list and read only) lives on Paul's computer, not in GitHub.
4. **The one-page restore runbook** (download → decrypt → restore → compare) is printed with the key.

GitHub holds only the **upload** key, which cannot read or delete anything, and the **public** encryption key, which is safe to publish.

## 4. Scenarios

| Scenario | Effect | Recovery |
|---|---|---|
| GitHub account or secrets compromised | The attacker can upload junk (R1). They cannot read (R5), delete or shorten locks (R3) | Rotate the upload key (B2 → App keys → delete, create; update the GitHub secret). Existing backups are intact |
| Application credentials compromised (Supabase service role, Vercel) | Live data at risk; backups unaffected (different system) | Restore from B2 to a new project (WS18 procedure); rotate app credentials |
| Primary database lost | — | Latest locked backup, restored on a new Supabase project. Auth users and passwords are in the dump (auth schema); storage FILES are not (club photos re-uploaded; the site shows initials meanwhile) |
| Development environment lost (Claude sessions, local machines) | Nothing: no backup secret lives there | Paul's three items (§3) suffice |
| B2 account compromised | Locked versions cannot be deleted until 35 days (R3; **needs a live test**) | Paul's local copies; rotate the B2 credentials |
| Paul loses the private key | Backups are unreadable | Prevent: the paper copy. There is no other recovery, by design |

**Live tests, only after authorization:**
1. Master-key delete refused under compliance lock (R3).
2. Lifecycle versus lock in a throwaway bucket (R4).
3. Upload-key refusals (R1, R2).
4. $0 caps take effect (R7).

## 5. Steps A–E

Unchanged from #466 §8.4. Each step is a separate act, and none is authorized by this document.
