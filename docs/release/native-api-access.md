# Native API access on staging: the Vercel login wall, the safe configuration, endpoint expectations (4 Dec)

Nothing here is applied. Vercel settings are Paul's, after approval.

## 1. Cause (Aux's finding, explained)

The apps call the website's API routes, for example `/api/native/pay/*`, `/api/player-photo/*` and `/api/account/*`.

**What we know**
- Aux's build check (run 47199974444) found that every native route at `courtbook-staging-git-staging-web-paul-bc50.vercel.app` answers **302 → vercel.com/sso-api**.
- Vercel documents that Standard Protection, the recommended setting, protects all domains except production domains. ([deployment protection](https://vercel.com/docs/deployment-protection.md))
- `staging.matchslot.app` is attached to the `staging-web` branch of `courtbook-staging` as a **Preview** domain (configuration record, 3 Dec).

**What follows (an inference, to be confirmed by the check in §4)**
- Because `staging.matchslot.app` is a preview domain, Standard Protection covers it too, so the custom domain alone does not open the API to the apps.
- A browser where Paul is signed in to Vercel passes the wall, which would explain why the site "loads" for him. The app has no Vercel session.

**Not a fix**
- A protection-bypass secret in the app. It is forbidden: anyone who unpacks the app would hold the secret.
- Turning protection off for the whole project. That exposes every preview build.

## 2. Proposed configuration (one setting, in the staging project only)

Make `staging-web` the **production branch of the separate `courtbook-staging` project**.

**Effect**
- `staging.matchslot.app` becomes that project's production domain, which Standard Protection leaves public.
- Every generated `*.vercel.app` URL and every preview stays protected.
- The live project `courtbook` is not touched: its production branch stays `main`.

**Prerequisites, all in code: PR #215 (draft)**
- A production deployment of `staging-web` is tagged **staging** in monitoring, never production.
- The monitoring test page still needs the staging database.
- The site stays noindex: `seo.indexable` requires `SITE_URL=https://matchslot.app`.

**Side effects to plan for**
- **Environment variables.** `courtbook-staging` variables scoped to *Preview* must also be scoped to *Production*: the staging Supabase URL and keys, `SITE_URL=https://staging.matchslot.app`, Sentry, and later the C7 variables. Values are staging values; that project never holds live ones.
- **Vercel Cron.** Cron jobs run on production deployments, so the `vercel.json` schedule `deletion-retry` (every 15 minutes) starts running on staging.
  - Set `CRON_SECRET` there first. Without it, every run is refused and the worker never runs.
  - This is wanted: gate G2 needs the worker, and the 0112 retention sweep runs with it.
- **Public reachability.** The staging website becomes reachable by anyone who knows the address, like production will be. Data protection doesn't rely on the Vercel wall:
  - the database enforces it (row security, `auth.uid()`);
  - the API enforces it (bearer token checked with Supabase Auth, §3);
  - the only data on staging is test data.

**Alternatives considered**
- Deployment Protection Exceptions for `staging.matchslot.app`: Vercel designs these for preview domains. Its plan availability on the Hobby team is not confirmed here.
- Moving the API to a separate host: no gain.

## 3. Expected behaviour per endpoint (from the code and its tests; verified on the deployment only by §4)

How requests are authenticated:
- **App requests** use `Authorization: Bearer <Supabase access token>`, checked with Supabase Auth (`src/lib/supabase/bearer.ts`): an expired, revoked or forged token is refused. The database client then acts **as that player**, so row security and `auth.uid()` apply as in the app.
- **Website requests** use the session cookie; the server checks it with `getUser`.
- **Tokens:** a malformed header is refused without asking Auth, and tokens are never logged.

| Endpoint | Anonymous | Valid token | Expired / invalid token | Another user's resource | Suspended / closed account | Wrong role | Malformed input | Switch off |
|---|---|---|---|---|---|---|---|---|
| `GET /api/health` | 200 (no data) | 200 | 200 | — | — | — | — | — |
| `POST /api/native/pay/start` | 401 `not_authenticated` | starts or resumes the player's own fee payment | 401 | not found: the payment is read as the player, so row security hides it | refused by the database (closed accounts write nothing; booking functions refuse) | — | 400 `bad_request` (ids must be UUIDs) | 503 `payments_not_configured` (`NATIVE_PAYMENTS` ≠ 1: **today**) |
| `POST /api/native/pay/status` | 401 | the player's own attempt, as the server records it; uncertain is never shown as paid or failed | 401 | not found | read only | — | 400 | 503 |
| `POST /api/player-photo` (upload) | 401 | 0111: goes to pending review | 401 | — (own photo only) | 403 `account_closed` / `suspended` | — | 400 / 413 (size) / 415 (type) / 429 (rate) | 503 `uploads_paused` when paused |
| `DELETE /api/player-photo` | 401 | removes own pending and approved | 401 | — | 403 | — | — | — |
| `GET /api/player-photo/[id]` | 404 | 200 only if allowed to see it (shared game, approved); 304 cached | 404 | 404 (no hint that it exists) | 404 for a suspended or closing subject | — | 404 | — |
| `GET /api/player-photo/pending` | 404 | own pending photo only | 404 | never | 404 | — | — | — |
| `POST /api/account/apple-delete/intent` | 401 | a signed, short-lived intent for this user | 401 | — | — | — | — | 503 `not_configured` (**today**) |
| `POST /api/account/apple-delete` | 401 | 202, deletion requested | 401 | the intent is bound to the user: refused | refused | — | 400 | 503 |
| `POST /api/account/apple-token` | 401 | stores the encrypted token (0112) | 401 | `wrong_apple_account` / `identity_rejected` (the Apple `sub` must be linked to the caller) | `account_closed` | — | 400 | 503 `not_configured` (**today**: no `APPLE_TOKEN_KEY`); 503 `capture_paused` when paused |
| `POST /api/account/close` (website) | 401 | closes own account | — | — | 409 already closing | 403 staff or admin roles | 400 | — |

The tests behind this table are `nativeRoutes.test.ts`, `deletionRoutes.test.ts`, `playerPhoto.test.ts`, `storedTokens.test.ts` and the database suites (photo, apple, M12 role matrix).

## 4. Paul's steps (after approval), with verification

**Read only, now (no approval needed):** from any computer, in a private window or with curl:
```
curl -sI https://staging.matchslot.app/api/health
```
- `HTTP/2 302` with `location: https://vercel.com/sso-api…` confirms §1.
- `HTTP/2 200` means the domain is already public. Then tell me: the login wall is elsewhere (the `vercel.app` address in the app's configuration).

**The change (approval needed)**
1. Vercel → project **courtbook-staging** → Settings → Environment Variables. For each staging variable now scoped to Preview, add **Production** to its environments. Values stay as they are; don't open them.
2. Add `CRON_SECRET` for Production. Paul generates a random value of 32 characters or more and enters it only there.
3. Settings → **Git** → Production Branch: `staging-web` → Save.
4. Settings → **Domains**: `staging.matchslot.app` → assign to **Production**. Leave `courtbook-staging-git-staging-web…` as it is.
5. Deployments → redeploy `staging-web` (or push its next approved commit, D1).
6. Settings → **Deployment Protection**: confirm *Vercel Authentication* with **Standard Protection**. Do **not** pick "All Deployments", and do **not** add a bypass.

**Verification**
```
curl -s https://staging.matchslot.app/api/health                    # 200 JSON
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://staging.matchslot.app/api/native/pay/status \
  -H 'content-type: application/json' -d '{"paymentId":"00000000-0000-4000-8000-000000000000"}'
                                                                     # 503 today (payments off); 401 once enabled
curl -s -o /dev/null -w '%{http_code}\n' https://courtbook-staging-git-staging-web-paul-bc50.vercel.app/api/health
                                                                     # 302/401: generated URLs still protected
node mobile/scripts/check-api-origin.mjs https://staging.matchslot.app   # Aux's probe; must pass before the app switches origin
```
Then Sentry: a staging event shows environment **staging**.

**Undo:** set the production branch back to the previous value, and re-assign the domain to Preview.

**App side (Aux):** switch the staging API origin to `https://staging.matchslot.app` only after D1 is serving there and the probe passes. It is a separate reviewed PR, with no secret in the app.
