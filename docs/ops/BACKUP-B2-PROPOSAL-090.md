# Private Backblaze B2 backup storage: proposal (13 Dec, Main)

**Status: proposal only.** No B2 account, subscription, bucket, key, GitHub secret, workflow change or backup has been
made, and none is authorized by this document. Decisions confirmed by Paul (13 Dec): keep the staging backup approval
gate; investigate private B2 storage. Facts about Backblaze are taken from its documentation (links at the end); check
them again on the day of setup.

## 1. Approval gate versus security boundary

| | What it is | Who can get past it |
|---|---|---|
| **Approval gate** (GitHub environment reviewer) | a human click by `paulsaad` before a job can read the environment's secrets | anything acting as `paulsaad`: Paul, a leaked token, or a development session using Paul's GitHub access (sessions act as `paulsaad`, a repository admin; self-review is allowed). A procedural control, not a boundary |
| **Security boundary** | a limit enforced by a system the attacker does not control | nobody, without a credential that is not in GitHub |

The B2 design below adds three real boundaries that GitHub does not provide: a **write-only** storage key (enforced
by Backblaze), **Object Lock** (enforced by Backblaze, not removable in compliance mode), and **public-key encryption**
whose private key never enters GitHub. The approval gates stay as Paul decided.

## 2. Today versus proposed

| Question | Today: encrypted artifact on the public repository | Proposed: private B2 bucket |
|---|---|---|
| Can a development session **retrieve** a backup? | **Yes, the ciphertext**: sessions can list artifacts through the API (checked 13 Dec, read only); a public repository's artifacts are downloadable by signed-in users | **No**: sessions hold no B2 credential; the only key in GitHub cannot read or list |
| Can it **decrypt** one? | Not directly (the passphrase is an environment secret; the secrets API is refused through the session proxy). A merged malicious workflow could print it during an approved run | **No**: decryption needs the private key, which exists only offline with Paul |
| Can it **replace** or **delete** one? | Deleting an artifact is an ordinary API call with Paul's access (not tested; assume yes) | **No**: the key has no delete or read capability, and each backup is locked for the retention period. An upload under the same name makes a new version; the locked one stays |
| Retention | 1–90 days per run; deleted by hand | bucket lifecycle rule plus a lock of N days |
| Exposure of ciphertext | public to signed-in users for the retention period (hours for live under rule R8) | private bucket; nobody without a read key |
| Restore depends on GitHub | yes | no |

## 3. Recommended architecture (simplest defensible)

```
GitHub Actions (public repo, environments + reviewers unchanged)
  dump → restore-verify in the runner (unchanged) → encrypt to Paul's PUBLIC key → upload with a WRITE-ONLY key
                                                                                  ↓
                              B2 bucket "matchslot-backups" (private, Object Lock on, lifecycle rule)
                                                                                  ↓
Paul's computer: READ-ONLY key + PRIVATE key (offline) → download → sha256 check → decrypt → restore-kept-backup.sh
```

1. **Bucket:** one private bucket (`allPrivate`), prefixes `live/` and `staging/`. Object Lock enabled; default
   retention **compliance mode, 35 days** (protects even against the B2 account owner; costs nothing extra beyond
   storage). Lifecycle: a custom rule that hides each file 36 days after upload and deletes it 1 day after hiding
   (file names carry the date, so each backup is its own file); a locked version cannot be deleted before its lock
   ends, whatever the rule says.
2. **Upload key (in GitHub):** an application key restricted to that bucket and a name prefix (`live/` in
   `live-backup`, `staging/` in `staging-backup`), capability **`writeFiles` only** (no `listFiles`, `readFiles`,
   `deleteFiles`, `bypassGovernance`), with an expiry (≤ 1000 days; plan yearly rotation). Stored as an environment
   secret, never at repository level.
3. **Recovery key (not in GitHub):** a second key, bucket-restricted, `listFiles` + `readFiles` only, kept in Paul's
   password manager. Never stored in the repository or in GitHub secrets.
4. **Encryption before upload:** replace the symmetric passphrase with **public-key encryption** (`gpg --encrypt -r`
   to a MatchSlot backup key). The public key may be committed; the private key is generated on Paul's computer and
   kept in two offline places (password manager + an encrypted USB key). Nothing in GitHub can then decrypt a backup.
   Risk accepted: losing both private-key copies loses every backup, so the restore test (step 8) also proves the key
   copies.
5. **Integrity:** the workflow already records the ciphertext's sha256 in the run summary; it also uploads a small
   `.sha256` file next to it. B2 checks the upload's SHA-1 on receipt. Paul's restore compares the downloaded file's
   sha256 with the run summary before decrypting.
6. **Live backups:** hand-started only, `live-backup` reviewer kept, `LIVE_DB_URL` present only during the session
   (rule R8 unchanged). GitHub artifact for live: **none** (B2 replaces it). Two local copies stay optional.
7. **Staging daily schedule with the gate kept:** a scheduled run waits for approval. GitHub's mobile app can approve a
   pending deployment, so a daily backup costs Paul one tap a day; a run left unapproved expires after 30 days and
   the daily failure issue says so. If that is too much, the alternative is a weekly schedule, not removing the gate.
8. **Independent recovery test:** monthly, on Paul's computer (not GitHub): download the newest live and staging
   files with the recovery key, check sha256, decrypt with the private key, restore into an empty local database with
   `restore-kept-backup.sh`, run the census. A checklist and the exact commands are in §6. Recorded in the register.
9. **Failure monitoring:** the workflow's existing failure issue (one per failure) covers upload errors (a failed
   upload fails the job). Without a read key, GitHub cannot check the bucket itself; the monthly test is the bucket-side
   check.
10. **Rotation:** upload keys yearly (create new, update the environment secret, delete old); recovery key and private
    key on any suspicion; the account itself with a strong password and two-factor authentication.

## 4. Threat review

| Threat | Result with this design |
|---|---|
| Compromised repository or a session acting as Paul merges a workflow change and runs it in an approved environment | can upload extra files and read the database URL of that environment (as today); can **hide** a file (the `writeFiles` capability includes hiding), which only adds a marker: the locked version stays and the recovery key lists and downloads it by version; **cannot** read, list, replace or delete existing backups, and cannot decrypt any |
| Leaked upload key | same as above, without needing GitHub |
| Leaked recovery key | ciphertext readable; still needs the private key |
| Leaked private key | decryption possible for anyone who also gets ciphertext (needs the recovery key or bucket access) |
| B2 account takeover | locked versions cannot be deleted before their lock ends (compliance mode); new uploads could be blocked; two-factor authentication required |
| Accidental bad upload | stays (locked) for 35 days, costs nothing meaningful |

What it does **not** fix: database credentials in GitHub environments remain reachable by an approved run of a
modified workflow. That is the approval gate's job, and it is procedural (§1).

## 5. Costs (Backblaze B2 pay-as-you-go, as published 13 Dec)

- Storage: first 10 GB free; then about $6.95 per TB per 30 days. Our backups are KB–MB each; 35 days × 2 sources
  stays well under 10 GB, so **expected cost: $0**.
- Downloads: free up to 3× the average stored amount per month; monthly restore tests are far below that.
- Transactions: classes A, B and C are free for pay-as-you-go accounts; class D has 2,500 free per day.
- Object Lock: no extra charge beyond storage.

## 6. Exact steps for Paul (prepared; do not run until authorized, each a separate act)

**A. Account and bucket (Backblaze website)**
1. Create a Backblaze account at backblaze.com → B2 Cloud Storage → Sign up. Turn on two-factor authentication
   (My Account → Security). You should see the B2 dashboard.
2. Buckets → Create a Bucket: name `matchslot-backups-<random 6 characters>`; Files in Bucket: **Private**; Default
   Encryption: Enable; Object Lock: **Enable**. Create.
3. Open the bucket → Object Lock → Default retention: **Compliance**, **35 days** → Save.
4. Lifecycle Settings → **Use custom lifecycle rules** → file name prefix empty; days from uploading to hiding **36**;
   days from hiding to deleting **1** → Save.

**B. Keys (Backblaze website → Application Keys → Add a New Application Key)**
5. Upload key for live: name `gh-live-upload`; bucket: that bucket; type of access: **Write Only**; file name prefix
   `live/`; duration: 365 days. Copy keyID and applicationKey once (shown one time) into your password manager.
6. Upload key for staging: same, name `gh-staging-upload`, prefix `staging/`.
7. Recovery key: name `paul-recovery`; bucket: that bucket; **Read Only**; no prefix; no expiry. Password manager
   only; never into GitHub.

**C. Encryption key (your computer)**
8. `gpg --quick-generate-key "MatchSlot backups <backups@matchslot.app>" ed25519 sign,encrypt never` (or rsa4096);
   set a strong passphrase. Export: `gpg --armor --export backups@matchslot.app > matchslot-backup-public.asc`
   (send this to me; it is public) and `gpg --armor --export-secret-keys backups@matchslot.app > private.asc`
   (store in the password manager and on an encrypted USB key; then delete the loose file).

**D. GitHub (only after I prepare and you approve the workflow change)**
9. Settings → Environments → `live-backup` → Add secret `B2_KEY_ID` and `B2_APP_KEY` (from step 5).
   `staging-backup` → the same names from step 6. Reviewers unchanged.
10. The workflow change (a reviewed PR on `main`): encrypt with the committed public key, upload to
    `live/<date>.tar.gpg` or `staging/<date>.tar.gpg` with the upload key, upload the `.sha256`, stop keeping a GitHub
    artifact for live. Not written yet: it waits for your go-ahead on this design.

**E. Monthly restore test (your computer)**
11. Install the `b2` command line tool; `b2 account authorize <paul-recovery keyID> <key>`;
    `b2 ls b2://<bucket>/live/` → download the newest file and its `.sha256`; `sha256sum -c`; `gpg -d file > dump.tar`;
    `bash .github/scripts/restore-kept-backup.sh dump… <sha256> <empty local database URL>`; the census prints the row
    counts to compare with the run summary.

## 7. Recommendation

Adopt §3 for **live first** (hand-started backups, rule R8) and then staging. It is the simplest design in which a
compromised GitHub account or development session can neither read, decrypt, replace nor delete existing backups. Keep
the approval gates. Expected cost $0. Effort: about half a day for the workflow change and tests, plus Paul's steps
A–D (about 30 minutes), then one monthly restore test.

Sources: Backblaze docs — application key capabilities and write-only keys
(backblaze.com/docs/cloud-storage-application-keys, …/cloud-storage-map-iam-policies-and-s3-acls-to-backblaze-b2-access-controls),
Object Lock (backblaze.com/docs/cloud-storage-object-lock, …/cloud-storage-enable-and-manage-lock-features),
pricing (backblaze.com/pricing.md).
