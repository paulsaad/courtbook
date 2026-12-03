# MatchSlot release: migrations, deployments, configuration, activation switches, acceptance gates (3 Dec)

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
0103 (#170), 0104 (#190), 0105–0110 + 0114 (#199). Registry: `docs/migrations/REGISTRY.md`.

---

## 1. Migration order

Applied with the "Staging database" workflow (staging) and the "Live database" workflow (live), one number per run,
each with its read-only preflight before and postcheck after, in **number order**:

| Step | Migration | Depends on | Preflight / postcheck | Undo or recovery |
|---|---|---|---|---|
| M1 | **0103** table privileges (#170) | 0102 | `supabase/live/privileges_0103_*.sql` (mode all) | `supabase/rollback/0103_down.sql` (exact re-grant; separate approval) |
| M2 | **0104** MatchSlot player texts (#190) | 0102 (independent of 0103) | `supabase/live/rebrand_0104_*.sql` | `supabase/rollback/0104_down.sql` |
| M3 | **0105 → 0110** M12 payments (#199), one at a time | each the previous | `supabase/live/m12_*_{preflight,postcheck}.sql`; plan `docs/m12/STAGING-STEPS.md` | per `docs/m12/PORT.md` |
| M4 | **0111** photo pre-approval | 0101 | **none yet** (to write; the checks in `docs/profile-photo/VERIFICATION.md` are the basis) | forward only: `supabase/recovery/0111_pause_photo_uploads.sql` (the undo is local development only) |
| M5 | **0112** Apple token storage | 0086 | **none yet** (to write; the database suite `supabase/tests/apple/apple_tokens.sh` is the basis) | forward only: `supabase/recovery/0112_pause_capture.sql` (the undo is local development only) |
| M6 | **0114** M12 platform fault and owed back (#199) | 0110 | `supabase/live/m12_7_0114_*.sql` | `supabase/rollback/0114_down.sql` (refuses once used) |

- 0094–0098 are retired and refused by both workflows. 0113 is unused. 0115 and up are free.
- Live: the same order, after the already planned 0099–0102, in the production cutover (R5).
- Each migration needs its own reviewed workflow step before it is applied: 0103 and 0104 are wired in their PRs
  (staging and live); M12's preflights and postchecks and its staging map are in #199. **0111 and 0112 have no
  dedicated step yet:** on staging the generic apply would run them without checks, and the live workflow cannot run
  them at all. Their read-only preflight and postcheck, and their workflow steps, are to be written and reviewed before
  M4 and M5 (open item for Claude Main).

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
| C1 | DNS (`matchslot.app`) | staging subdomain, email (SPF, DKIM, DMARC), `support@` forwarding, Google verification | R1, now |
| C2 | Apple Developer | App IDs `app.matchslot.mobile` (primary) and `.staging` (grouped); one Sign in with Apple key; private-relay email sources | R1 (sources after C1 email) |
| C3 | Google Cloud | consent screen: MatchSlot name, logo, URLs, authorised domain | R1, after C1 |
| C4 | Email provider (Resend) | domain verified; staging credential (R3), live credential (R5) | R1 / R3 / R5 |
| C5 | Vercel domains | `staging.matchslot.app` on `staging-web` (R1/R3); `matchslot.app` and `www` on production (R5) | |
| C6 | Supabase auth, staging then live | SMTP to the provider; Site URL; redirect entries (add MatchSlot, keep CourtBook until R6); Apple provider client ID; manual identity linking on | R3 / R5 |
| C7 | Vercel environment, staging then production (different values) | `SITE_URL`; `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_CLIENT_ID`, `APPLE_SIGNIN_KEY`, `DELETION_INTENT_SECRET`; `APPLE_TOKEN_KEY`, `APPLE_TOKEN_KEY_ID`; `CRON_SECRET`; `PAYMENT_SITE_URL` (M12) | R3 / R5 |
| C8 | Database settings (not secrets) | at least one **photo moderator** (`docs/profile-photo/MODERATION.md`) before 0111 serves players | with M4 |

Setting a variable does nothing until the next deployment, which is its own approval.

## 4. Activation switches (all OFF today)

| Feature | Switch (server) | Switch (app build) | Default / today | Turned on only after |
|---|---|---|---|---|
| Apple deletion with a fresh code (E1) | C7 Apple variables + `DELETION_INTENT_SECRET` (routes 503 until set) | `EXPO_PUBLIC_APPLE_DELETION=1` | off | RV-E1 on a staging iPhone |
| Apple revocation from every platform (0112) | C7 Apple variables + `APPLE_TOKEN_KEY`/`_ID` (capture 503, revocation skipped until set) | `EXPO_PUBLIC_APPLE_TOKEN_CAPTURE=1` (#204) | off | M5 applied; RV-0112 1–7 |
| 0112 capture pause (recovery) | `app_settings.apple_token_capture_paused = 'on'` | — | off (setting absent) | only as forward recovery |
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
| G2 | Deletion retry schedule enabled; worker heartbeat under 1 hour; Sentry cron check-in on time; a run answers 200 without `apple_tokens` or other problems | D1 acceptance; enabling 0112 |
| G3 | Monitoring: Sentry receives the fixed-message test event from the deployment (`/api/monitoring/test`, approval) and the deletion alerts route to email (R2 rule) | D1 acceptance |
| G4 | Sign-in email: a code arrives through the provider with `spf=pass dkim=pass dmarc=pass`; the redirect probe accepts only the intended return addresses | D2 |
| G5 | Device checks on the staging builds: sign-in (email, Google, Apple S1–S9), deletion (RV-E1, RV-0112 1–7), photos (pre-approval and moderation), payments (M12 with the simulator), branding (A17 and iPhone) | R4, R5 |
| G6 | Website visual acceptance (#190): actual renders reviewed; optionally a Preview deployment (separate approval, test environment, old-address move off) | merging #190 |
| G7 | Old-address move: `matchslot.app` serves; sign-in verified on it (C6 live); `support@` delivers; `/api` and `/api/native/pay/*` answer on it | setting `CANONICAL_ORIGIN`/`OLD_HOSTS` |
| G8 | Real payments: provider answers, merchant account, security review, legal review of terms and refund policy | any switch in the M12 rows of §4 beyond simulated |
| G9 | Store submissions: store and legal review (WP9) complete | D4 |

## Order of the whole staging release (R3)

M1 → M2 → M3 → M4 → M5 → M6 (each G1) → C6 staging, C7 staging, C8 → D1 → G2, G3, G4 → D2 → G5.
