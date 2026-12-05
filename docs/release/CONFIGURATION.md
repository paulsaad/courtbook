# MatchSlot release: migrations, deployments, configuration, activation switches, acceptance gates (3 Dec, updated evening)

One page for the integrated staging release and the later production cutover. It keeps five things apart, because
each has its own owner and its own approval:

1. **Migration order**: database changes, in the gated workflows.
2. **Application deployment order**: website, then apps.
3. **Configuration requirements**: settings in external services and environment variables.
4. **Activation switches**: what turns a merged, dormant feature on (all OFF today).
5. **Operational acceptance gates**: what must be observed before the next step.

Nothing here is done or authorized by this document. Every line is a separate GO by Paul. Secrets are entered by Paul
only, directly into the service. Click-by-click steps per service: project docs "MatchSlot — configuration steps outside
DNS" and "Namecheap DNS checklist for matchslot.app". Apple specifics: `docs/m5/apple-sign-in.md`.

Today: staging database at 0102, live at 0093. Merged into integration and not applied anywhere: 0111, 0112. In review:
0103 (#170), 0104 (#190), 0105–0110 + 0114 (#199); the workflow gates for 0111 and 0112 (#207). Registry:
`docs/migrations/REGISTRY.md`. Combined, reproducible candidate (no-deploy): branch `cand/3dec-integration`.

---

## 1. Migration order

Applied with the "Staging database" workflow (staging) and the "Live database" workflow (live), one number per run,
each with its read-only preflight before and postcheck after, in **number order**:

| Step | Migration | Depends on | Preflight / postcheck | Undo or recovery |
|---|---|---|---|---|
| M1 | **0103** table privileges (#170) | 0102 | `supabase/live/privileges_0103_*.sql` (mode all) | `supabase/rollback/0103_down.sql` (exact re-grant; separate approval) |
| M2 | **0104** MatchSlot player texts (#190) | 0102 (independent of 0103) | `supabase/live/rebrand_0104_*.sql` | `supabase/rollback/0104_down.sql` |
| M3 | **0105 → 0110** M12 payments (#199), one at a time | each the previous | `supabase/live/m12_*_{preflight,postcheck}.sql`; plan `docs/m12/STAGING-STEPS.md`, wired in **#210** (draft, on #199): own phrase `apply <number> payments on staging`, one per run, 0105 after 0103 and 0104, part-1 preflight, postcheck after commit | per `docs/m12/PORT.md` |
| M4 | **0111** photo pre-approval | 0101 | #207: `supabase/live/preapproval_0111_{preflight,postcheck}.sql` (status); own phrase `apply 0111 photo pre-approval on staging` / `… on live`; the preflight needs an **operational** photo moderator (C8, signed in within 14 days) and the **hold** (uploads paused): 0111 lands as schema only; photos are activated separately (A1–A7 in `docs/release/gates-0111-0112.md`) | forward only: `supabase/recovery/0111_pause_photo_uploads.sql` (the undo is local development only) |
| M5 | **0112** Apple token storage | 0086 | #207: `supabase/live/apple_0112_{preflight,postcheck}.sql` (status); own phrase `apply 0112 apple token storage on staging` / `… on live` | forward only: `supabase/recovery/0112_pause_capture.sql` (the undo is local development only) |
| M6 | **0114** M12 platform fault and owed back (#199) | 0110 | `supabase/live/m12_7_0114_*.sql` | `supabase/rollback/0114_down.sql` (refuses once used) |

- 0094–0098 are retired and refused by both workflows. 0113 is unused. 0115 and up are free.
- Live: the same order, after the already planned 0099–0102, in the production cutover (R5).
- Each migration needs its own reviewed workflow step before it is applied:
  - 0103 and 0104 are wired in their own PRs (#170 and #190), on staging and live.
  - 0111 and 0112 are wired in **#207** (draft), on staging and live. Each needs its own typed phrase, and the staging and live phrases differ. Each has a read-only preflight and postcheck and forward recovery only. Details: `docs/release/gates-0111-0112.md`.
  - #207 also closes the generic path: staging refuses any migration from 0099 on that has no reviewed step.
  - M12 (0105–0110, 0114) is wired on staging in **#210** (stacked on #199); live has no payment step.
  - **Rehearsed together:** `.github/tests/staging-release-sequence.sh` on `cand/3dec-integration` applies 0103 → 0114 through the workflow's own apply step from 0102 + seed, each authorized, checked and recorded. At the end, every postcheck passes, the existing money is unchanged, photos are still held, and the schema equals a straight build.
  - **Old clients:** the deployed staging website and its app (`staging-web` `3d17d7a`) were checked by stage-compat at every stage 0103 → 0114 against 0102: 0 missing, 0 regressions.

## 2. Application deployment order

The website is deployed only after the migrations its code needs; the apps are built only after the website they
call is deployed.

| Step | What | Requires | Notes |
|---|---|---|---|
| D1 | Website: the integration candidate (all merged PRs) to **staging** (`staging-web`) | M1–M6 applied on staging | The M12 pages read `payment_attempts` / `fee_charges` (0105+); stage-compat at 0102 lists them. Deploying before M3/M6 is not allowed |
| D2 | Apps: staging builds (iOS ad-hoc, Android APK) from the same integration head | D1 serving; app stage-compat at the staging stage: 0 regressions | EAS builds are each a separate approval |
| D3 | Website to **production** | live migrations done (R5 §1) | Domain attached first (configuration C5); old-address move still OFF |
| D4 | Production app builds, then store submissions | D3; store records (R4) | Separate approvals |

## 3. Configuration requirements (external services and environment)

| # | Where | What | When |
|---|---|---|---|
| C1 | DNS (`matchslot.app`) | staging subdomain, email (SPF, DKIM, DMARC), `support@` forwarding, Google verification | **Done 3 Dec**: `staging.matchslot.app` (Vercel), `mail.matchslot.app` (Resend: DKIM and both sending CNAMEs verified, DMARC `p=none`), `support@matchslot.app` → the support Gmail (inbound tested; the first message landed in Spam). Production-domain parking untouched |
| C2 | Apple Developer | App IDs `app.matchslot.mobile` (primary) and `.staging` (grouped); one Sign in with Apple key; private-relay email sources | **Done 3 Dec**: team 28GH75WDR6; both App IDs with Sign in with Apple; key "MatchSlot Apple Sign In" (X8DYDFWYT9, private key held by Paul only); relay sources `mail.matchslot.app` (Apple shows an SPF warning, DKIM passes), `send.mail.matchslot.app`, `support@matchslot.app`; relay failure notices on. **Relay delivery verified 4 Dec (AP3, reported by Aux):** a sign-in code requested from the staging website for the relay address arrived at once, sender "MatchSlot Staging"; no account was created (users 8 → 8). `app.courtbook.mobile.staging` was deleted by accident: old staging profiles are invalid; iOS staging builds only from candidates with #193 (assessment: project doc "configuration handover response (3 Dec)") |
| C3 | Google Cloud | consent screen: MatchSlot name, logo, URLs, authorised domain | Google sign-in verified on `staging.matchslot.app` |
| C4 | Email provider (Resend) | domain verified; staging credential (R3), live credential (R5) | **Staging done 3 Dec**: region eu-west-1, sending only, tracking off, a dedicated staging API key (held by Paul). Live credential: R5 |
| C5 | Vercel domains | `staging.matchslot.app` on `staging-web` (R1/R3); `matchslot.app` and `www` on production (R5) | **Staging done 3 Dec** (project courtbook-staging, Preview, branch `staging-web`; the old CourtBook site is still served, no new deployment). Production: R5 |
| C6 | Supabase auth, staging then live | SMTP to the provider; Site URL; redirect entries (add MatchSlot, keep CourtBook until R6); Apple provider client ID; manual identity linking on | **Staging done 3 Dec** (`pwznauyioqykdwodwpvx`): SMTP `smtp.resend.com:465`, sender `noreply@mail.matchslot.app` "MatchSlot Staging" (code delivered to the Inbox, SPF/DKIM/DMARC pass); Site URL `https://staging.matchslot.app`; added `https://staging.matchslot.app/auth/callback*` and `matchslot-staging://auth-callback`, the three older entries kept; Apple provider on, client ID `app.matchslot.mobile.staging`, no OAuth secret (native only), users without email off, manual linking on. Email code and Google verified. Live: unchanged (R5) |
| C6b | Supabase auth email templates, staging then live (exact staging subjects, HTML, previews, checks and steps: `docs/release/staging-signin-alert-and-email.md`) | Magic Link and Confirm signup still say CourtBook (staging: "CourtBook Staging"). Replace with `docs/release/email/staging-*.html` (staging) and `production-*.html` (live): code only (`{{ .Token }}`, `{{ .Email }}`), subjects "Your MatchSlot sign-in code" / "Welcome to MatchSlot: your sign-in code" (staging: "MatchSlot Staging"; no em dashes, Paul 4 Dec). First read the project's Email OTP Expiration: the text says 1 hour, so it must be 3600 s or the sentence is changed. Copy the current text before replacing (undo). Verify: one code email each, from a test address | **Staging done 4 Dec** (Paul): both installed and tested, originals backed up; OTP 3600 s, 6 digits; Supabase 30 emails/hour, 60 s interval; Resend Free 100/day, 3,000/month. Live: R5 (live sending limits to decide) |
| C6c | Support replies | Branded outgoing replies from `support@matchslot.app` | Not configured. Until then replies go from the support Gmail; say so in WP9 I5 |
| C7 | Vercel environment, staging then production (different values) | `SITE_URL`; `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_CLIENT_ID`, `APPLE_SIGNIN_KEY`, `DELETION_INTENT_SECRET`; `APPLE_TOKEN_KEY`, `APPLE_TOKEN_KEY_ID`; `CRON_SECRET`; `PAYMENT_SITE_URL` (M12) | Staging: `SITE_URL=https://staging.matchslot.app`, `APPLE_TEAM_ID=28GH75WDR6`, `APPLE_KEY_ID=X8DYDFWYT9`, `APPLE_CLIENT_ID=app.matchslot.mobile.staging` (production: `app.matchslot.mobile`); the key values are entered by Paul only. **Leave `APPLE_TOKEN_KEY`/`_ID` unset** for the first Apple tests (capture stays off), and leave `CANONICAL_ORIGIN`/`OLD_HOSTS` unset on staging |
| C8 | Database settings (not secrets) | at least one **photo moderator** (`docs/profile-photo/MODERATION.md`) before 0111 serves players | with M4; #207's preflight refuses 0111 without one |

Setting a variable does nothing until the next deployment, which is its own approval.

## 4. Activation switches (all OFF today)

| Feature | Switch (server) | Switch (app build) | Default / today | Turned on only after |
|---|---|---|---|---|
| Apple deletion with a fresh code (E1) | C7 Apple variables + `DELETION_INTENT_SECRET` (routes 503 until set) | `EXPO_PUBLIC_APPLE_DELETION=1` | off | RV-E1 on a staging iPhone |
| Apple revocation from every platform (0112) | C7 Apple variables + `APPLE_TOKEN_KEY`/`_ID` (capture 503, revocation skipped until set) | `EXPO_PUBLIC_APPLE_TOKEN_CAPTURE=1` (#204) | off | M5 applied; G2 (the retention sweep runs); RV-0112 1–7 **with dedicated test Apple IDs only**: the staging and production App IDs are grouped, so a staging revocation may end that person's authorization for the production app too (Apple does not document the boundary) |
| 0112 capture pause (recovery) | `app_settings.apple_token_capture_paused = 'on'` | — | off (setting absent) | only as forward recovery |
| Photo pre-approval (0111) | **the migration itself**: active the moment M4 commits (new uploads wait for review) | — | not applied | C8 moderator; #207 preflight |
| Photo uploads pause (recovery) | `app_settings.photo_uploads_paused = 'on'` | — | off | only as forward recovery |
| Native fee payments (M12) | `NATIVE_PAYMENTS=1` (else 503 `payments_not_configured`) and a club's `payment_mode = 'fee_online'` | `EXPO_PUBLIC_FEE_PAYMENTS=1` | off; clubs at the desk | provider answers and merchant account; simulated only until then |
| Payment reconciliation run (M12) | a Vercel schedule for `/api/internal/payments/sweep` (none configured) | — | off | provider verified |
| Deletion retry run | the Vercel schedule `deletion-retry` (in `vercel.json`; INACTIVE on Preview branches until enabled per branch) | — | per environment | it also runs the 0112 retention sweep: must be enabled wherever 0112 is applied |
| Old-address page move | `CANONICAL_ORIGIN` + `OLD_HOSTS` | — | unset | gate G7 |
| A sport in the catalogue (e.g. table tennis) | `sports.active` (admin Sports screen) | — | table tennis inactive | separate approval |

## 5. Operational acceptance gates

| Gate | Observed | Blocks |
|---|---|---|
| G1 | Each migration: preflight PASS before, postcheck PASS after, apply job green | the next migration |
| G2 | Deletion retry schedule enabled (**staging stays a Preview deployment after the 4 Dec protection exception.** `vercel.json` uses Vercel *Schedules*, not legacy Cron Jobs. Schedules run on Preview branches, but a static schedule starts **inactive** on a Preview branch. Two steps, each with approval:
- set `CRON_SECRET` for Preview in `courtbook-staging`; schedules send it as `Authorization: Bearer`;
- after D1, Vercel → courtbook-staging → **Schedules** → branch `staging-web` → `deletion-retry` → **Enable**.

**REOPENED 5 Dec 2026 (Paul).** The earlier "closed and accepted" (four scheduled runs 12:22–13:07 UTC, all 200) is withdrawn: the schedule was found Disabled after 13:07:45 (13:22 Unavailable), most likely a timed enable that expired (not proven), and `m86_worker_check` stayed green on a stale heartbeat (fixed by #252). Recovery R0–R3 and the acceptance rule (permanence by CLI `inspect` with no `activeUntil`, or a pass more than 24 h 15 min after a plain Enable; Sentry delivery verified) are in `docs/release/staging-g2-deletion-worker.md`. Production: not configured. **Paul, 4 Dec: G2 is verified on staging, not deferred.** Steps, checks and undo: `docs/release/staging-g2-deletion-worker.md`); worker heartbeat under 1 hour; Sentry cron check-in on time; a run answers 200 without `apple_tokens` or other problems | D1 acceptance; enabling 0112 |
| G3 | Monitoring: Sentry receives the fixed-message test event from the deployment (`/api/monitoring/test`, approval) and the deletion alerts route to email (R2 rule) | D1 acceptance |
| G4 | Sign-in email: a code arrives through the provider with `spf=pass dkim=pass dmarc=pass`; the redirect probe accepts only the intended return addresses | D2 |
| G5 | Device checks on the staging builds: sign-in (email, Google, Apple S1–S9), deletion (RV-E1, RV-0112 1–7), photos (pre-approval and moderation), payments (M12 with the simulator), branding (A17 and iPhone) | R4, R5 |
| G6 | Website visual acceptance (#190): actual renders reviewed; optionally a Preview deployment (separate approval, test environment, old-address move off) | merging #190 |
| G7 | Old-address move: `matchslot.app` serves; sign-in verified on it (C6 live); `support@` delivers; `/api` and `/api/native/pay/*` answer on it | setting `CANONICAL_ORIGIN`/`OLD_HOSTS` |
| G8 | Real payments: provider answers, merchant account, security review, legal review of terms and refund policy | any switch in the M12 rows of §4 beyond simulated |
| G9 | Store submissions: store and legal review (WP9) complete. Decided 3 Dec: store name **MatchSlot**, tagline **FIND • BOOK • PLAY**, support URL `https://matchslot.app/support`, support email `support@matchslot.app`. **Before submission:** the production support page answers at that URL (D3, domain attached), and an outgoing reply from `support@matchslot.app` is verified (branded replies, C6c). Photo retention and fee terms: separate review. **Decided 4 Dec: Sign in with Apple stays in the iOS release scope.** So the iOS submission also needs: RV-E1 and RV-0112 1–7 passed with dedicated test Apple IDs; 0112 on live; production Apple variables plus `APPLE_TOKEN_KEY`; capture and deletion switched on in the production iOS build; G2 on production. Android is not affected | D4 |

## Order of the whole staging release (R3)

M1 → M2 → M3 → M4 → M5 → M6 (each G1) → C6 staging, C7 staging, C8 → D1 → G2, G3, G4 → D2 → G5.

**Exact staging plan (3 Dec evening).** Each line is its own approval, and nothing on the list is approved yet.

| # | Action | Who | Needs | Proof |
|---|---|---|---|---|
| S0 | Merge, in dependency order, each PR once it is approved: #170, #190, #203, #199, #207 (and Aux's app PRs) | Main/Aux | approvals; the rehearsal on `cand/3dec-integration` | CI green on each merge commit |
| S1 | #210: M12's staging steps (0105–0110, 0114) | Main (done, draft) | review | `staging-m12-steps.sh`, `staging-release-sequence.sh` |
| S2 | Staging backup ("Database backup (verified)", source staging) | Paul approves | — | kept line + sha256 |
| S3 | `apply` 0103, then 0104 (any order; each after 0102) | Paul approves each | S0 | preflight, postcheck |
| S4 | `apply` 0105 … 0110, one per run | Paul approves each | S1, S2 | each pair of checks |
| S5 | C8: one photo moderator on staging, who signs in there; the hold (`0111_pause_photo_uploads.sql`); then `apply` 0111 with its phrase (schema only) | Paul | S0 | 0111 checks (F5 operational, F6 held) |
| S6 | `apply` 0112 with its phrase | Paul | S0 | 0112 checks |
| S7 | `apply` 0114 | Paul | S4 | 0114 checks |
| S8 | C6b staging templates; C7 staging variables (no `APPLE_TOKEN_KEY`) | Paul | — | one code email (G4) |
| S9 | D1: `staging-web` set to the merged integration head by the same release procedure as `3d17d7a`, then `deployed_accept` with that sha | Paul approves | S3–S8 all green | deployed_accept PASS; website stage-compat at the then staging stage: 0 missing |
| S10 | G2 (deletion retry on staging, heartbeat; see G2), G3 (monitoring test event), Sentry rule N1 (staging): **created 4 Dec, test notification received; synthetic check `docs/release/sentry-n1-synthetic.sh` pending** | Paul approves | S9 | worker_check; Sentry event; N1 test notification |
| S10b | Photos: O1 (the moderator opens `/admin/photos`), then activation (resume uploads), then O2 | Paul approves the resume | S9 | A5–A7 |
| S11 | D2: Android staging APK and iOS staging ad hoc build from the same head | Paul authorizes each EAS build | S9, S10 | the build checks; installs |
| S12 | G5 device acceptance (A17, iPhone): sign-in incl. Apple AP1–AP10, deletion, photos, payments (simulated), branding | Paul | S11 | results sheet |

The isolated iOS Apple sign-in build (`app/cand-apple-auth-staging` @ `558291ec`, Aux) can run before S9. It uses only Supabase auth, which is already configured, and the deletion server on the current staging URL. It needs its own build authorization, but no merge or deployment. Its result is the device evidence #192 needs for merge review.
