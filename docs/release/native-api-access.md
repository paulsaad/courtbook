# Native API access on staging: the Vercel login wall, the safe configuration, endpoint expectations (4 Dec)

**Resolved 4 Dec by Paul** with a Deployment Protection Exception (§2). The production-branch plan and PR #215 are not needed.

## 1. Cause (Aux's finding)
- The apps call the website's API routes, for example `/api/native/pay/*`, `/api/player-photo/*` and `/api/account/*`.
- Aux's build check (run 47199974444) found every native route on the generated address answering **302 → vercel.com/sso-api**.
- Vercel's Standard Protection protects every domain except production domains. `staging.matchslot.app` was a **Preview** domain of `courtbook-staging` (branch `staging-web`), so it was protected too.
- A browser signed in to Vercel passes the wall; the app has no Vercel session.

**Never the fix:**
- a protection-bypass secret in the app: anyone who unpacks the app would hold it;
- turning protection off for the whole project: every preview build would be exposed.

## 2. The fix applied (Paul, 4 Dec)

**Change:** Vercel → `courtbook-staging` → Settings → Deployment Protection → **Deployment Protection Exceptions**: `staging.matchslot.app` added.

**Verified by Paul (anonymous, PowerShell, 4 Dec):**
- `staging.matchslot.app`: **HTTP 200**;
- the generated `courtbook-staging-git-staging-web-…vercel.app` address: **HTTP 302**, still protected.

**Not changed:** production branch, environment variables, cron, deployments. The live project `courtbook` is untouched.

**Consequences:**
- **Staging stays a Preview deployment.** Monitoring already tags `preview` + `staging-web` as environment **staging** (`src/lib/monitoring.ts`), so #215 is dropped from the candidate (corrected base `cand/4dec-integration-b`).
- **Anyone with the address can reach the staging website and API**, as production will be. Data protection never relied on the Vercel wall:
  - the database enforces it (row security, `auth.uid()`);
  - the API enforces it (bearer token checked with Supabase Auth, §3);
  - staging holds test data only.
- **The `deletion-retry` schedule does not run on staging yet.**
  - `vercel.json` uses Vercel Schedules, which can run on Preview branches, but each static schedule starts **inactive** there.
  - For gate G2 (the deletion worker heartbeat, and the 0112 retention sweep that runs with it), Paul enables it for branch `staging-web` after D1, with `CRON_SECRET` set for Preview. Steps are in `CONFIGURATION.md` G2.
  - This follows Vercel's documentation; it has not been seen on this project yet.
- **Every Preview deployment that is assigned `staging.matchslot.app` is public.** Only the `staging-web` branch is assigned that domain, and it receives only reviewed `[no-deploy]` candidate pushes (D1).
- **The exception is a project setting with no record in the repository.** Undo: remove the domain from Deployment Protection Exceptions. The wall then returns for the apps.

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

## 4. Verification

**Done (Paul, 4 Dec; not to be repeated):** custom domain 200, generated address 302.

`docs/release/staging-domain-check.sh` stays in the repository as the read-only check for any later change. It sends anonymous GETs only and prints a reading key.

**After D1 (the new candidate deployed on `staging-web`), with the deployment's own routes:**
```
node mobile/scripts/check-api-origin.mjs https://staging.matchslot.app   # Aux's probe (#217): every native route answers as §3, none behind the wall
```
- The payment routes answer 503 `payments_not_configured` while `NATIVE_PAYMENTS` is off.
- The Apple routes answer 503 `not_configured` until the C7 Apple variables are set.
- After that, a staging Sentry event shows environment **staging**.

**App side (Aux, #220):** switch the staging API origin to `https://staging.matchslot.app` only after D1 is serving there and the probe passes. It is a separate reviewed PR, with no secret in the app.
