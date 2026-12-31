# Production website launch: release, settings, domain (Main, 29 Dec; prepared, nothing done)

Order and timing: the launch plan. Database: `docs/ops/live-rollout.md`. Order: `LAUNCH-DAY.md`; "step 5" = B10 there, "step 9" = B19, "step 3" = B4, "step 10" = C2.
Values are entered by Paul in each service. None goes into chat, code or logs.

## 1. The release
- Launch commit = int after the staging builds, plus `prep/150-launch-final` and Aux's freeze commit: int with the 12 sports, app 1.0.0, the final legal text, the production tooling and `main`'s own
  six commits. `main` only moves forward to it, `[no-deploy]`: nothing is built.
- Step 5: the commit that sets the legal texts' date to that day (`LEGAL_UPDATED`, `src/lib/legal.ts`), without `[no-deploy]`, builds the Vercel project `courtbook`. Address: courtbook-three.vercel.app.
- Check it: GitHub workflow **Launch site check**: `locked`, `inside`, and after the domain move `open` (LAUNCH-DAY A2, B10, B19).
- `main`'s website of November must never be promoted again once group F is applied.

## 2. Vercel, project `courtbook`, environment Production
| Variable | Value | When |
|---|---|---|
| NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY | production project; the publishable key (`sb_publishable_…`) | there since November: check |
| SUPABASE_SERVICE_ROLE_KEY | the secret key `vercel_production` | there since November: check |
| CRON_SECRET | new, long, random; not staging's | before step 5 |
| DELETION_INTENT_SECRET | new, 48+ characters; not staging's | before step 5 |
| APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_SIGNIN_KEY, APPLE_CLIENT_ID | Apple key; client id `app.matchslot.mobile` | before step 5 |
| APPLE_TOKEN_KEY, APPLE_TOKEN_KEY_ID | new encryption key for stored Apple tokens; not staging's | before step 5 |
| NEXT_PUBLIC_SENTRY_DSN, SENTRY_AUTH_TOKEN, SENTRY_ORG, SENTRY_PROJECT | as in November | check |
| NEXT_PUBLIC_LOCALES | `ar` | before step 5 |
| ADMIN_NOTIFY_EMAIL, GMAIL_USER, GMAIL_APP_PASSWORD, NOTIFY_WEBHOOK_SECRET | application e-mail | before step 5, or later: without them no such e-mail is sent |
| SITE_URL | `https://matchslot.app` | step 9 (before that, search engines are kept out) |
| CANONICAL_ORIGIN / OLD_HOSTS | `https://matchslot.app` / `courtbook-three.vercel.app` | step 9, after the domain works |

**Must NOT exist at launch**
| Variable | Why |
|---|---|
| PAYMENT_PROVIDER, PAYMENT_SITE_URL, PAYMENT_PAGE_HOSTS, PAYMENT_ATTEMPTS_ONLY_APPROVAL, NATIVE_PAYMENTS | payments stay off. The database refuses online fees for a real club without a provider |
| PUSH_ENABLED | push off: the sender answers "disabled". EXPO_ACCESS_TOKEN and SUPABASE_PUSH_SENDER_JWT come with its own GO |
| NEXT_PUBLIC_PHOTO_UPLOADS | photo upload is not shown; the database also has uploads paused since group C. GCP_* come with its own GO |
| NEXT_PUBLIC_SITE_SURFACE | would show the legal pages only |
| NEXT_PUBLIC_UNQUOTED_BOOKING, NEXT_PUBLIC_DESK_LEGACY_BOOKING | the old booking route, closed in group G |

The deletion worker needs nothing else: `vercel.json` runs `/api/internal/deletions/retry` every 15 minutes on the production
deployment. (The GitHub workflow `deletion-retry` is staging's.) Check after an hour: live-db `worker_check`, `active`.

## 3. Supabase, production project
| Setting | Value | When |
|---|---|---|
| Plan | Pro | **at least one night before launch day**: its first daily backup must be visible, it is the way back (`LAUNCH-DAY.md`) |
| Enforce SSL | on | before launch day |
| SMTP | Resend: host `smtp.resend.com`, port 465, user `resend`; sender **`noreply@mail.matchslot.app`** (the domain verified in Resend and registered with Apple is `mail.matchslot.app`, as on staging; another sender is refused), name `MatchSlot`; its own sending-only production key | before launch day; one real code received |
| Rate limit, e-mails per hour | 30. Resend's free plan stops at 100 a day for staging and production together (record of 26 Dec): enough for launch day, not for a public opening | before launch day |
| E-mail templates | the MatchSlot ones, as on staging | same |
| Google provider | on; in Google Cloud the production client allows `https://lgujfbwunokobjxlvpuf.supabase.co/auth/v1/callback`; consent screen published, privacy and terms links on matchslot.app | before launch day |
| Apple provider (the app only: the website has no Apple button) | on; client IDs include `app.matchslot.mobile` (keep `app.courtbook.mobile` until the old app is gone) | before launch day |
| Manual identity linking | on ("Connect Apple") | before launch day |
| Return addresses: add | `https://matchslot.app/auth/callback*`, `matchslot://auth-callback` | before step 5 |
| Return addresses: keep until the launch is accepted | `https://courtbook-three.vercel.app/auth/callback*` | removed after step 10 |
| Return addresses: remove | `courtbook://**` | step 9 |
| Site URL | `https://matchslot.app` | step 9 |
| Exposed schemas | `public` only: never `net`, `private`, `release_meta` | before step 3 |
| Vault | empty: `push_send_url` and `push_cron_secret` come with push | check |

## 4. Domain (step 9)
matchslot.app and www are on the Vercel project `matchslot-legal` today.
Never remove the domain first: that leaves it without a website. Vercel moves it in one step inside a team (its guide "Transferring domains
between projects"), so the legal pages stay reachable throughout. E-mail and DNS are not part of it: no record is added, changed or deleted.
1. `courtbook` → Environment Variables → SITE_URL. Then Deployments → the one marked **Production** (B10's, not a newer `[no-deploy]` commit) → Redeploy.
2. Deployment Protection → **Standard Protection**, before the move: All Deployments would put Vercel's login in front of matchslot.app and its legal pages.
   For these minutes the new website is open at its old address; new sign-ups are still off.
3. `courtbook` → Domains → Add Existing → matchslot.app → the window **Move Domain** → it must name `matchslot-legal` as the source, and matchslot.app and www → confirm.
   www redirects to matchslot.app. If Vercel asks for a DNS record, stop and report.
4. matchslot.app, /privacy and /delete-account open and show the new website.
5. CANONICAL_ORIGIN and OLD_HOSTS → Redeploy, as in 1. Supabase: Site URL, then new sign-ups on.
6. Workflow **Launch site check**, mode `open`, matchslot.app. Then the bypass secret is deleted.
Back: the same move the other way (`matchslot-legal` → Domains → Add Existing), after CANONICAL_ORIGIN and OLD_HOSTS are removed and redeployed.
`matchslot-legal` is kept, untouched, for at least a month.

## 5. Plans (prices looked up 30 Dec)
| Service | Now | For launch |
|---|---|---|
| Supabase | **Done 30 Dec:** production alone in the organization MatchSlot, Pro ($25 a month); staging alone in Paul's Org, Free. After the transfer `/api/health` answered ok (it reads the database) and the home page loaded | the first daily backup must be seen. The throwaway restore project goes into MatchSlot too: only there does it get a daily backup (about $10 a month, by the hour) |
| Vercel | Pro, period 2 Dec to 2 Jan. A trial lasts 14 days, so this looks like a paid month | nothing, if it renews. Needed: the free plan is for non-commercial use and can't run the deletion worker every 15 minutes |
| GitHub, Sentry | free | nothing |
| Resend | free: 100 e-mails a day, 3,000 a month, shared by staging and production (record of 26 Dec) | nothing for launch day. **Pro before the apps are public** (about $20 a month): the 101st sign-in code of a day would not be sent |
| Expo | paid builds as before | two staging and two production builds |
| Apple, Google | developer accounts | nothing |
Links: https://supabase.com/dashboard/org/_/billing · https://vercel.com/paul-bc50/~/settings/billing
