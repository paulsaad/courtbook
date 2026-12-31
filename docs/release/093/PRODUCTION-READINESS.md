# Production readiness, launch day and rollback (Main, 19 Dec)

**Status: production is NOT ready.** Nothing on this page was run against production. Every check below is read
only and has to be run by Paul. Production has not moved since its last recorded live step (the live-db step list
ends at 0112). Staging is at 0161. The gap is 49 migrations plus the 0.9.0 website and apps.

## 1. Isolation (what keeps production apart; how to check)

| What | Production | Staging | Guard in the repo | Check (read only) |
|---|---|---|---|---|
| Database | Supabase `lgujfbwunokobjxlvpuf` | `pwznauyioqykdwodwpvx` | Every staging script refuses the live ref. `live-db` is a separate environment with its own approval, and secret-guard refuses repository-level copies | `live-db` → action `check`: schema fingerprint and live snapshot |
| Website | Vercel project `courtbook` (matchslot.app) | `courtbook-staging` (staging.matchslot.app) | `[no-deploy]` commits; production builds only from `main` | Vercel → courtbook → Deployments: the latest Production deployment's commit is on `main` |
| Apps | EAS channel `production` | `staging`, groups s10 to s12 | `eas-target` guard; `app` input is exactly live or staging | `mobile-update` refuses a live target without `eas-live` |
| Fixtures | none, ever | dfx-090, demo-093 | Each fixture script refuses the live ref and the missing `staging_meta` marker | Rehearsals R2 in both suites |

## 2. Domain, auth callbacks, email

| Item | Must be | Where to check |
|---|---|---|
| Site URL | `https://matchslot.app` | Supabase (live) → Authentication → URL Configuration |
| Redirect URLs | `https://matchslot.app/**` and `matchslot://auth-callback`, nothing on staging | same page |
| Apple | Services ID and the bundle `app.matchslot.mobile` (production has a single bundle, so the two-ID list is staging only) | Supabase → Auth → Providers → Apple; Vercel courtbook `APPLE_CLIENT_ID` = `app.matchslot.mobile` |
| Google sign-in | the production OAuth client; redirect to the live Supabase callback | Google Cloud → Credentials |
| Auth email | Resend custom SMTP on the matchslot.app domain, with SPF, DKIM and DMARC passing (LB9) | Supabase → Auth → SMTP; Resend → Domains (all green) |
| Application email | Gmail `matchslot.contact@gmail.com` app password set on courtbook (production) only after Paul's approval | Vercel courtbook → Environment Variables: names only |

## 3. Database permissions

- **Check (read only):** `live-db` `check` → the live snapshot lists functions executable by `anon` and
  `authenticated`.
- **Expected after the 0.9.0 promotion:**
  - the same grant list as staging at 0161;
  - internal helpers revoked (0149, 0161);
  - RLS on every table.

  Staging's deployed acceptance (#410, 41/0) is the reference.
- **No direct grants** to `anon` on tables that hold personal data. The regression suite checks the grant inventory in
  CI.

## 4. Recovery

| Layer | Recovery | Proven |
|---|---|---|
| Database | A verified backup (`db-backup.yml`) right before each live migration. Forward-only fixes. A hosted restore once (PB6) | backup with `--keep-comments` rehearsed at 0158–0161 in CI (#38 fix). **Hosted restore: not rehearsed** |
| Website | Vercel → Instant Rollback to the previous Production deployment | used on staging (RB12b) |
| Apps | Republish the previous update group on the channel | s10 groups recorded; `rollback-group-check` test |
| Push | `push_switch_off`, always allowed with no phrase | staging status #409 |
| Photos | `0111_pause_photo_uploads.sql` | used on staging |

## 5. Launch-day instructions (in order; each step is its own GO)

1. **Freeze.** No merges to `main` except the launch commit. Run `live-db` `check` and keep the output.
2. **Backup.** Run `db-backup` on live and check that it is verified. Stop if it is not.
3. **Database.** Apply the 0.9.0 steps one by one (`live-db` preflight → apply → postcheck), the same sequence as
   staging's 0113–0161 register. Stop at the first failed postcheck.
4. **Server settings** on Vercel courtbook: the same names as on courtbook-staging (Vercel → courtbook-staging → Environment Variables),
   with production values. Do not enable `PHOTO_SCREENING` or push yet.
5. **Website.** Promote the launch commit to production, then run deployed acceptance against matchslot.app (read
   only).
6. **Apps.** Submit the store builds. After store approval, publish the production update group.
7. **Activate one feature at a time.** Photos (P3–P5 as on staging), then push (B1, then push_switch_on, then V1–V5),
   each with its own GO and a 24-hour watch on `push_health` and the Sentry rules.
8. **First club.** The onboarding pack `ONBOARDING-FIRST-CLUB-090.md`.

## 6. Rollback plan

| Symptom | Action | Time |
|---|---|---|
| Website error after promote | Vercel Instant Rollback | 1 min |
| Booking or money defect | Pause the club (admin → club → unpublish). Fix forward with a new migration. Never down-migrate | minutes |
| Push misfire | `push_switch_off` | 1 min |
| Bad photo or Vision cost | `0111_pause_photo_uploads.sql` | 1 min |
| App update broken | Republish the previous group on `production` | 5 min |
| Migration failed postcheck | Stop; the transaction rolled back. If it committed: forward correction (as with 0157 on staging) | hours |

## 7. Ops tools that exist (staging-proven)

| Need | Tool |
|---|---|
| Clubs | admin → Applications (approve, request changes, reject); admin → Clubs (publish and unpublish, owner transfer) |
| Coaches | admin → Coach applications; block or unblock a coach (0160 lifecycle) |
| Reports and moderation | admin → Reports (notes, holds, suspensions); admin → Photos (remove) |
| Deletions | admin → Deletions (requests, retries); worker every 15 min (`vercel.json`); `m86_worker_check` |
| Money | admin → Payments; club money pages and drawers (0137) |
| Health | admin → Monitoring (Sentry test), `notices_health`, `push_health`, `/api/admin/photo-screening` |
| Data fixes | `staging-db` / `live-db` actions only; nothing by hand except the documented recovery SQL |

**Missing for launch:** a purge job for retention periods (legal decision D5), and a reports-review routine with
named people (LB10).
