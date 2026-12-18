# MatchSlot 0.9.0 s11+s12 — release register (one plan, executable)

Main, 18 Dec. Verified against the workflow files of the frozen candidate (`staging-db.yml`, `db-backup.yml`,
`mobile-update.yml`, `.github/scripts/staging-backup-proof.py`, `c090-backup-gate.sh`, `push-switch.sh`,
`scripts/release/stage-record.py`, `post-freeze-check.sh`). Nothing in this register has been run.

**Who does what.** "Paul" = you click it. "Main" = I do it, only after your GO in chat. A step that writes anything
needs its own GO; the GO text is given with the step.

## 0. Facts

| | |
|---|---|
| Frozen candidate | `cand/092-rc` **`609c9dda511c51721e885429c384dbe852dd94b2`** — PR https://github.com/paulsaad/courtbook/pull/517 |
| CI on 609c9dda (all green) | Database https://github.com/paulsaad/courtbook/actions/runs/50297809760 · Website https://github.com/paulsaad/courtbook/actions/runs/50297809721 · Mobile https://github.com/paulsaad/courtbook/actions/runs/50297809747 · Workflow https://github.com/paulsaad/courtbook/actions/runs/50297809694 |
| Aux | verified 609c9dda: release-verify PASS, fingerprints 858f6a5aacd2 / 36abc53a4268 = installed Android 4 / iOS 5 (ships as an update), Jest 4106/4106, localdb 68/68 on 0150–0161, schema 46e22f8c |
| Today | int = R10b `cd2e8c90`; staging database 0155 (147 applied, `05d67d2f…`); staging-web W10 `1cd30bf8`; phones on the s10 update; push OFF; photo uploads PAUSED |
| Target | int = R12 (609c9dda + stage record); database 0161 (153 applied, schema `46e22f8c70157e6faa0b1f8331719aa2`, 326 client functions); staging-web W12 = 609c9dda; phones on the s12 update; then photos on, then push on |

**Workflows (Actions tab):**
- Database backup (verified): https://github.com/paulsaad/courtbook/actions/workflows/db-backup.yml
- Staging database: https://github.com/paulsaad/courtbook/actions/workflows/staging-db.yml
- Mobile update (Expo): https://github.com/paulsaad/courtbook/actions/workflows/mobile-update.yml

To start one: open the link → **Run workflow** (right) → **Use workflow from: `int/pilot-26nov-staging`** → fill the
fields exactly as written → **Run workflow**. If GitHub then shows **Waiting for review**, open the run → **Review
deployments** → tick the environment → **Approve and deploy**. Only you ever approve.

## 1. Before you start (read only, 5 minutes)

- **U1 — pg_cron and pg_net on staging.** Supabase → staging project (`pwznauyioqykdwodwpvx`) → **Database →
  Extensions** → search `pg_cron`, then `pg_net`. Each must be **listed** (on or off does not matter; 0157 turns them on).
  Do not switch anything. If either is missing, stop before step 6 and tell me (0157's preflight would refuse anyway).

## 2. The checklist

### Step 1 — Freeze (Main, after your GO)
GO: "AUTH-F1: I authorize fast-forwarding int to 609c9dda511c51721e885429c384dbe852dd94b2."
- Main fast-forwards `int/pilot-26nov-staging` `cd2e8c90..609c9dda` (verified: a fast-forward, 81 commits).
- You see: CI on int at 609c9dda goes green (the same four checks). Vercel ignores the push.
- Stop if: any check is red. Nothing else has changed; tell me.

### Steps 2–13 — Six backups and six migrations, one pair at a time

Each pair is **a fresh backup, then one migration**. The workflow refuses a backup older than 12 h or taken at another
stage, so every migration needs its own new backup (as for 0154 and 0155).

**Backup (every pair).** Database backup (verified) → Run workflow:
- Use workflow from `int/pilot-26nov-staging`; Which database `staging`; days `30`; **keep_staging ticked**.
- Wait for the green tick (about 10 minutes).

**How to read the backup's evidence (important).**
1. The **run id** is the number in the page address: `…/actions/runs/<run id>`.
2. The **sha256** is on the run's **Summary** page, in the line **Kept: `courtbook-staging-<date>-<time>.tar.gpg` ·
   sha256 `<64 characters>`** (the same line is in the log of the step "Encrypt and keep").
3. **Not** the "Digest sha256:…" shown next to the artifact in the **Artifacts** box: that is the checksum of GitHub's
   ZIP wrapper, a different file. The workflow compares against the Kept line only.
4. In the log, step **"Counts and fingerprints on the source"**: the line **`source stage: <N> applied, last <file>`**
   (table below); step **"Compare the restored copy with the source"**: the line **`RESTORE VERIFIED: …`**.

**Apply (every pair).** Staging database → Run workflow:

| Field | Value |
|---|---|
| Use workflow from | `int/pilot-26nov-staging` |
| action | `apply` |
| migrations | the number (table) |
| confirm_ref | `pwznauyioqykdwodwpvx` |
| expected_sha | `609c9dda511c51721e885429c384dbe852dd94b2` |
| authorize | the phrase (table), exactly |
| evidence | `<backup run id> <sha256>` (one space) |
| everything else | empty / unset |

| Pair | Backup log must say `source stage:` | migrations | authorize (exact) | After: staging | client functions |
|---|---|---|---|---|---|
| 2–3 | `147 applied, last 0155_s10_internal_helper_grants.sql` | `0156` | `apply 0156 push token hardening on staging` | 0156, 148 applied | 286 |
| 4–5 | `148 applied, last 0156_push_confirm_disabled_row.sql` | `0157` | `apply 0157 push events and section saves on staging` | 0157, 149 | 288 |
| 6–7 | `149 applied, last 0157_push_events_and_section_saves.sql` | `0158` | `apply 0158 s11 final hardening on staging` | 0158, 150 | 288 |
| 8–9 | `150 applied, last 0158_s11_internal_helper_grants.sql` | `0159` | `apply 0159 coaching platform on staging` | 0159, 151 | 315 |
| 10–11 | `151 applied, last 0159_coaching_platform.sql` | `0160` | `apply 0160 coaching chat and lifecycle on staging` | 0160, 152 | 326 |
| 12–13 | `152 applied, last 0160_coaching_chat_lifecycle.sql` | `0161` | `apply 0161 s12 final hardening on staging` | 0161, 153 | 326 |

(Row numbers 4–5 apply 0157, etc. Pair 2–3 contains the **first staging backup**.)

**What a good apply log shows, in order:**
1. `0136: verified staging backup ok, stage <N>|<file>`;
2. `<number>: authorized, byte for byte its manifest; running the preflight before applying`;
3. the preflight rows, then `c090_<number>_preflight.sql: every required check ok`;
4. `applying <file>` and `applied 1 migration(s)`;
5. the postcheck rows, then `c090_<number>_postcheck.sql: every required check ok`;
6. after **0161 only** (nothing pending): `STAGING API OK`, `STAGING SMOKE OK`, `STAGING CANCEL OK`;
7. `STAGE ATTESTATION: staging=<number> contiguous=yes applied=<count> …`.

**GO for each pair:** "AUTH-D<k>: I authorize applying <number> on staging with backup `<run id> <sha256>`." Then
dispatch it yourself (you have done this for 0154 and 0155).

**Stop rules (any one → stop, send me the log, run nothing else):**
- the backup is red, or its `source stage:` line differs from the table;
- the apply run says "Nothing was applied" (a refusal: wrong phrase, sha, evidence or order). Fix the input only if the
  message names it plainly (for example a typo in the phrase); otherwise stop;
- a preflight row says STOP (nothing is applied);
- "`<number>` IS APPLIED … but its postcheck failed", or "the outcome could not be determined": **never re-run**;
  recovery is forward (§7).

**Push stays off throughout:** 0157 installs the sender's schedule, which does nothing while `push_delivery` is off;
0158's and 0161's postchecks and 0160's preflight check that it is still off.

### Step 14 — Vercel settings for the new website (Paul; inert until switched on)
Put these in **before** step 15, so the deploy picks them up and no second deploy is needed. Each is harmless while
uploads are paused and push is off. Details and where each value comes from: §5 (push) and §6 (photos).

Vercel → project **courtbook-staging** → **Settings → Environment Variables**. For every variable: environment
**Preview**, branch **`staging-web`** only. Never Production, never Development.

| Variable | Value | Sensitive |
|---|---|---|
| `GCP_PROJECT_NUMBER` | from §6 check line 1/23 | no |
| `GCP_WORKLOAD_IDENTITY_POOL_ID` | from §6 check line 14/16 | no |
| `GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID` | from §6 check line 16 | no |
| `GCP_SERVICE_ACCOUNT_EMAIL` | from §6 check line 20/21 | no |
| `NEXT_PUBLIC_PHOTO_UPLOADS` | `on` | no |
| `EXPO_ACCESS_TOKEN` | §5.3 | **yes** |
| `SUPABASE_PUSH_SENDER_JWT` | §5.4 | **yes** |
| `PUSH_ENABLED` | `1` | no |

Also: **Settings → Security → Secure backend access with OIDC federation** = **Team** → Save (photo screening needs it).

### Step 15 — Website W12 (Main, after your GO)
GO: "AUTH-W12: I authorize fast-forwarding staging-web to 609c9dda511c51721e885429c384dbe852dd94b2."
- Main fast-forwards `staging-web` `1cd30bf8..609c9dda` (verified: a fast-forward). Vercel courtbook-staging builds it;
  the production project ignores it.
- Main checks: the deployment is Ready, and `https://staging.matchslot.app/api/health/m1` reports `609c9dda…`.
- Stop if: the build fails or the served commit differs → recovery §7 (website).

### Step 16 — Deployed acceptance (Paul)
Staging database → Run workflow: action `deployed_accept`; confirm_ref `pwznauyioqykdwodwpvx`; expected_sha
`609c9dda511c51721e885429c384dbe852dd94b2`; worker_expected `active`; known_gaps **empty**.
- Good: every check ok, 0 failures (W10 gave 41/0), and the cleanup line.
- Stop if: any FAIL → send me the log; recovery §7 (website).

### Step 17 — Stage attestation (Paul)
Staging database → Run workflow: action `stage_attest`; nothing else.
- Good: `STAGE ATTESTATION: staging=0161 contiguous=yes applied=153 applied_sha256=<64 hex> read_at=…`.
- Send me the run id. **From now until step 20 is published, run nothing in Staging database** (the update's gate reads
  the newest runs).

### Step 18 — Stage record R12 (Main, after your GO)
GO: "AUTH-R12: record run <run id>."
- Main writes R12 = 609c9dda + `deployed-stages.txt` only (`staging=0161`, the run id, its `applied_sha256`), with
  `scripts/release/stage-record.py`, checks it with `post-freeze-check.sh` (rehearsed today: PASS, 1 path), and
  fast-forwards int to R12.
- The update must be published within **24 h of the attestation's read_at**.

### Step 19 — Expo variables for the update (Paul)
expo.dev → the staging app's project → **Environment variables** → environment **development**:
- `EXPO_PUBLIC_PUSH` = `1`, visibility **Plain text**;
- `EXPO_PUBLIC_PHOTO_UPLOADS` = `1`, visibility **Plain text**.
(Plain text is required: the update's guard refuses a feature switch whose value it cannot read. Pending Aux's
confirmation on #517.)

### Step 20 — The app update (Paul dispatches; Aux prepared)
Mobile update (Expo) → Run workflow, from `int/pilot-26nov-staging` (R12):
1. action `check`; app `staging`; platform `all`; approved_builds
   `3a6e3771-307a-48e7-b716-f5daf4f64df8,5f65b0cc-75d9-4a3f-8b99-1eb2c619776e`; message empty. Approve the `eas`
   environment when asked. Good: every gate passes, nothing published.
2. The same with action `publish`, message `0.9.0 s12`. Good: the summary lists one **group ID** per platform (iOS and
   Android). Send me both.
- Stop if: the check fails → send the log; nothing was published.

### Step 21 — Phones
On each phone: open the app, close it fully, open it again (the first launch downloads, the second runs it).
Profile → About shows the update's commit (R12).

### Step 22 — Photos on (§6, P3–P6)
### Step 23 — Push on (§5.6), only now that the update is published
### Step 24 — Acceptance campaign (`ACCEPTANCE-092.md`)

## 3. Database compatibility while the six files are applied (verified 18 Dec)

stage-compat (every database call in the code against a database built to that stage; reference 0155):

| Client | 0156 | 0157 | 0158 | 0159 | 0160 | 0161 |
|---|---|---|---|---|---|---|
| Website W10 `1cd30bf8` (live on staging during steps 2–13) | 0/0/0 | 0/0/0 | 0/0/0 | 0/0/0 | 0/0/0 | 0/0/0 |
| App, s10 update `cd2e8c90` (on the phones) | 0/0/0 | 0/0/0 | 0/0/0 | 0/0/0 | 0/0/0 | 0/0/0 |
| App, c6 update `9597dba4` (rollback target) | | | | | | 0/0/0 |
| App, the builds' own code `58318699` | | | | | | 0/0/0 |
| Website W12 `609c9dda` | — | — | — | — | — | CI gate green |

(0/0/0 = missing / regression / refused.) The three constraints 0159–0160 widen (`moderation_log`, `reports`,
`admin_notifications`) are strict supersets of staging's current ones, so no existing row can fail them.

**Rehearsal of the twelve live checks** on a copy built like staging at 0155 (147 names recorded), each file applied as
the workflow does (file + record in one transaction): every preflight and postcheck **OK**, except three platform rows
of 0157 that need pg_cron/pg_net, which this machine lacks and Supabase provides (U1).

## 4. Facts the gates check (so nothing surprises you)
- Backup: run of `db-backup.yml`, by hand, on `int/pilot-26nov-staging`, ≤ 12 h old, with the Kept, RESTORE VERIFIED,
  encryption and `source stage:` lines; the backup implementation at its commit equals the reviewed one (digest
  `f09b80fd…`, identical at cd2e8c90 and 609c9dda); no migration applied since the backup started; its stage = staging's
  stage now.
- Apply: one file per run; its own phrase; the file, its two checks and its manifest byte for byte those of
  `expected_sha`; the previous file applied; the rollout order; production cannot be reached (the job refuses any
  endpoint but the staging project's Session pooler, before connecting, and verifies TLS against the reviewed CA).

## 5. Push: configuration and activation

Push delivery stays **OFF** until the s12 update is published (step 20). Everything below can be prepared earlier
because it is inert while `push_delivery` is off.

### 5.1 What turns delivery on
The database schedule `matchslot-push-send` (0157, every minute) calls the website's sender **only** when all hold:
`push_delivery` = on; Vault has `push_send_url` and `push_cron_secret`. The sender then works only with
`PUSH_ENABLED=1`, `EXPO_ACCESS_TOKEN` and `SUPABASE_PUSH_SENDER_JWT`. `staging.matchslot.app` is public to machines
(Deployment Protection exception, 4 Dec), so the database can reach it.

### 5.2 Settings, by service

| # | Service · where | Name | Value / where you get it | Sensitive | Environment | Verify without seeing it |
|---|---|---|---|---|---|---|
| S1 | Supabase staging · Vault (left menu Integrations → **Vault**, or search "Vault" → Add new secret) | `push_send_url` | `https://staging.matchslot.app/api/internal/push/send` (exactly; nothing else is accepted) | no | staging project | Staging database `push_switch_status` → `Vault secrets present (names only): push_cron_secret,push_send_url` |
| S2 | same | `push_cron_secret` | the staging `CRON_SECRET` value (§5.5) | **yes** | staging project | same line; and after activation the sender answers 200, not 401 (§5.6 V1) |
| S3 | Vercel courtbook-staging · Env Vars | `EXPO_ACCESS_TOKEN` | §5.3 | **yes** | Preview, `staging-web` | §5.6 V2 |
| S4 | same | `SUPABASE_PUSH_SENDER_JWT` | §5.4 | **yes** | Preview, `staging-web` | `tools/push/sender-credential.py check` → PASS |
| S5 | same | `PUSH_ENABLED` | `1` | no | Preview, `staging-web` | visible in the list |
| S6 | same | `CRON_SECRET` | exists (deletion worker). Only if you change it: §5.5 | **yes** | Preview, `staging-web` | deployed_accept D1c (401 to an unsigned call) |
| S7 | expo.dev · staging project · Environment variables | `EXPO_PUBLIC_PUSH` | `1` | no (Plain text) | development | the update's check lists it as approved |

Use the Vault screen for S2, not the SQL editor (the editor keeps your query history).

### 5.3 `EXPO_ACCESS_TOKEN`
expo.dev → your account → **Settings → Access tokens** (or **Robot users** → create `matchslot-staging-push` → create
its token). Copy it once into Vercel S3. Never in chat. (Server credentials already uploaded on 8 Dec: FCM V1 key for
`app.matchslot.mobile.staging`, APNs key `T4VCL5CQXQ`.)

### 5.4 `SUPABASE_PUSH_SENDER_JWT` (the restricted sender credential; never the service-role key)
1. **Read only first.** Supabase staging → **Project Settings → JWT Keys**. Note which applies:
   - **A.** "Legacy JWT Secret" is the current key, or a previous key that is **not revoked** → continue;
   - **B.** the legacy secret is **revoked** → stop; tell me (the sender cannot use a key it is not signed with; we
     then import a shared-secret signing key first, a separate step).
2. On your computer or Cloud Shell, get `tools/push/sender-credential.py` (branch `next/092-native-ops`) and run
   `python3 sender-credential.py make`. Paste the **Legacy JWT Secret** when asked (hidden). It prints only the token.
3. Vercel S4 (Sensitive). Close the window.
4. `python3 sender-credential.py check` → paste the token and the project's **anon** (or publishable) key (both
   hidden). Good: `C1 push_health … 200`, `C2 … refused`, `C3 … refused`, `SENDER CREDENTIAL: PASS`.
   (Rehearsed today against a real PostgREST on the s12 schema: PASS; a wrong secret fails C1 with 401.)

### 5.5 `CRON_SECRET` and Vault's `push_cron_secret`
They must be equal. If your password manager holds the staging `CRON_SECRET`, use it for S2. If not (Vercel cannot
show a Sensitive value), make a new one (64 random characters) and set it in **all three** places before step 15:
Vercel `CRON_SECRET` (S6), GitHub repository secret `CRON_SECRET_STAGING` (Settings → Secrets → Actions; the deletion
retries workflow uses it), and Vault `push_cron_secret` (S2).

### 5.6 Activation and verification (after step 20)
1. Staging database → action `push_switch_status`. Good: `push_delivery: off`, `stage s11 complete …: t`,
   `schedule matchslot-push-send active: 1`, `Vault secrets present (names only): push_cron_secret,push_send_url`.
2. GO "AUTH-P1: turn push on on staging". Staging database → action `push_switch_on`, authorize
   `turn push delivery on on staging`. Good: `push_delivery now: on`.
3. Within 2 minutes, Supabase → SQL editor (read only):
   ```sql
   select status, start_time from cron.job_run_details
    where jobid = (select jobid from cron.job where jobname = 'matchslot-push-send') order by start_time desc limit 3;
   select status_code, left(content, 120) from net._http_response order by created desc limit 3;
   select * from push_health();
   ```
   - **V1 scheduler:** `succeeded`. **Website sender:** status_code 200 with counts. 401 = S2 ≠ CRON_SECRET; 503 =
     CRON_SECRET missing; `{"skipped":"disabled"}` = PUSH_ENABLED is not 1 on the deployed site.
   - **V2 Expo handover:** after a phone event (step 4), `push_outbox` rows become `sent` with a ticket;
     `push_health()` shows `failed_24h 0` and `unsent_2min 0`.
   - **V3 retries:** transient Expo errors are retried at 1, 5, 15, 60 min (at most 5 attempts); `failed_24h` shows
     what gave up.
4. **V4 device:** Aux's phone rows (in `ACCEPTANCE-092.md` §D): a message, a lesson update and a booking change
   arrive on both phones; a tap opens the right screen; the icon badge matches the app's counts.
5. **V5 emergency stop:** Staging database → `push_switch_off` (no phrase). The next minute's tick does nothing;
   `push_switch_status` → `push_delivery: off`. The Bell and Messages keep working.

## 6. Photos: keyless confirmation, cost control, activation

**What the code requires (609c9dda).** `src/lib/playerPhoto/googleAuth.ts` reads exactly `GCP_PROJECT_NUMBER`,
`GCP_WORKLOAD_IDENTITY_POOL_ID`, `GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID`, `GCP_SERVICE_ACCOUNT_EMAIL` (none secret) and
the Vercel OIDC token of the request. No key of any kind; never create one. None set → "screening unavailable"; a
partial set → refused (fail closed). The token's subject for staging-web is
**`owner:paul-bc50:project:courtbook-staging:environment:preview`** (staging-web is a Preview deployment); issuer
`https://oidc.vercel.com/paul-bc50`; audience `https://vercel.com/paul-bc50`.

**P1 — Google read-only check (Paul, 2 minutes).** Open `docs/photos/GCLOUD-READONLY-CHECK.md` on branch
`next/092-native-ops`, paste its grey block into Cloud Shell, send me the report (no secrets in it). Expected: lines 8
(Vision, STS, IAM Credentials on), 10–11 (0 keys), 17 (Vercel team issuer), **18 OK** (the condition names
`courtbook-staging` and `preview`), 21 (the account with only Service Usage Consumer), 23 (the Vercel values).
**If line 18 says ATTENTION** (a production-only condition, as the 10 Dec isolation design proposed), every staging
photo would be refused. The fix is yours in Google Cloud: IAM & Admin → Workload Identity Federation → the provider →
Edit → Attribute condition `assertion.sub == 'owner:paul-bc50:project:courtbook-staging:environment:preview'`, and the
same subject on the service account's Workload Identity User binding. Separate GO.

**Cost control.**
- In force (no change): 1 image × 1 feature (SafeSearch) per request; 10 uploads an hour per account; **500 screenings
  a day** in total, taken before each call; no retries; one pause switch.
- Google side (yours, console): Cloud Vision **Requests per minute = 10** (IAM & Admin → Quotas & system limits →
  filter Cloud Vision API); a budget on the screening project only, **measured before credits**, alerts 50/90/100 %.
  A budget warns, it does not stop spending.
- Monitoring: APIs & Services → Cloud Vision API → **Metrics** (requests by credential). Optional: a Cloud Monitoring
  alert above 600 requests a day.
- Price (Google, checked 6 Dec): 1,000 free a month, then $1.50 per 1,000. A pilot: $0. Our cap every day: ≈ $21/month.

**Activation (each its own GO), after step 15 (W12 deployed with the settings of step 14):**
- **P3 paused check.** On `https://staging.matchslot.app/profile`, try to add a photo. Good: "New photos are paused for
  now. Your current photo hasn't changed. Please try again later." Vision Metrics: 0 requests.
- **P4 resume.** GO "AUTH-PH1: resume photo uploads on staging". Supabase staging → SQL editor → paste
  `update app_settings set value = 'off' where key = 'photo_uploads_paused'; select key, value from app_settings where key = 'photo_uploads_paused';`
  (= `supabase/recovery/0111_resume_photo_uploads.sql`). Good: `photo_uploads_paused | off`.
- **P5 safe screening test** with the generated images (no person, no face; sent with this register):
  `pass-court.jpg`, `pass-gradient.png`, `pass-shapes.webp`, `pass-large.jpg` → published (then remove);
  `refuse-not-image.jpg`, `refuse-gif.gif` → refused before Google is called. Vision Metrics: 4 requests.
  "We couldn't check this photo…" on a `pass-` file = federation refused → pause again and send me the P1 report.
- **P6 phones** (after step 20): add, crop, save, replace, remove on both phones (`ACCEPTANCE-092.md` §C).
- **Pause again at any time:** the same SQL with `'on'` (= `supabase/recovery/0111_pause_photo_uploads.sql`). Every
  upload is refused at once and nothing reaches Google.

**Already proven by CI on 609c9dda** (photo suites): store, replace (higher version), remove, the owner only writes,
anon nothing, block either way hides, suspension hides, closing hides then deletes, 10/hour, daily cap, publish
fail-closed. Coaching suite K31: a coach and their participant see each other's photo; a stranger sees only a listed
coach's. Game partners: 30 days after the game.

## 7. Recovery (forward-only database; no schema downgrade)

| Failure | What you see | What to do |
|---|---|---|
| Backup fails | red run; "NOT kept" or no Kept line | Nothing changed. Run a new backup. Twice red → send me the log. |
| Migration refused before writing | "Nothing was applied" | Fix only a plainly named input (phrase, sha, evidence); else stop. Staging is unchanged and W10 works. |
| Migration failed during the transaction | "`<file>` failed; it was rolled back" | Staging stays at the previous stage (each file is one transaction). W10 and the phones keep working there (§3). Send me the log; a fix is a new reviewed file, never an edit. |
| Applied, postcheck failed / outcome undetermined | "IS APPLIED … postcheck failed" / "could not be determined" | Never re-run. Run `check`, send both logs. Recovery is forward: a new reviewed file. The kept backup is the restore point of last resort (restore needs its own GO). |
| Website W12 fails (build or step 16) | Vercel error, or FAIL rows | GO "AUTH-RB12": Main fast-forwards staging-web to **RB12 `d56f646eba01c38c2741e49226d26df39a99635b`** (branch `rb/092-w10`): the W10 website (tree of `1cd30bf8`), proven compatible at 0161. Database untouched. |
| Push misconfigured | V1 shows 401/503/skipped; phones get nothing | `push_switch_off` (immediate). Fix the named setting; redeploy if it is a Vercel variable; switch on again. Nothing is lost from the Bell. |
| Photo screening fails | "We couldn't check this photo…" | Pause uploads (SQL above). Run P1, send me the report. Fail closed: nothing unscreened is ever published. |
| Update check fails | red check | Nothing published; send the log. |
| Update publish fails midway | one platform published, the other not | Stop; send me the log. Do not re-run (the update's order check decides what may follow). The unpublished platform stays on s10, which works at 0161. |
| Regression on one platform | that phone misbehaves | Mobile update → `rollback-to-previous`, app `staging`, platform = that one, **group** = its s10 group: iOS **`bbc3c940-728b-47b9-b1af-0c696899914f`**, Android **`4e6db5ca-b2e8-4b1c-b3e5-db25caacd9f3`**. Two launches. The s10 code works at 0161 (§3). |
| Regression on both | both misbehave | The same, one run per platform (iOS, then Android). Push off first if notifications are involved. |

**IDs, kept apart.** A **group ID** names one published update for one platform and is what rollback takes. An
**update ID** is the individual record inside it. s10 (run 50183752121, from cd2e8c90): iOS group `bbc3c940-…` (update
`01a2865d-f700-7f67-bf32-07276b69530f`), Android group `4e6db5ca-…` (update `01a2865e-d8a8-7b60-ba63-388787e809ab`).
Earlier: c6 (run 74) iOS group `1cbbca40…`, Android group `0b52d788-caad-4e70-b7c7-05a74936ed84`.
Last resort: `rollback-to-built-in` (the code inside the builds, `58318699`, also compatible at 0161).

**Website recovery revisions:** W12 → RB12 `d56f646e` (= W10 `1cd30bf8381c2ba0f900e7c8aceb5c86acb3e524`). Earlier
RB10 `c6b3a285024692f1ad883d91f56b31e4a30a99d4` (the c6 website).
