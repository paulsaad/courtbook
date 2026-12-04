# D1: the 0.6.0 staging website, exact procedure (prepared 4 Dec for final approval; NOT yet authorized)

**Status: D1 approved by Paul (4 Dec) and deployed.** `staging-web` was fast-forwarded `3d17d7a` → `b70db2f3` at 18:03 UTC. Vercel `courtbook-staging` reported "Deployment has completed" at 18:04:53 UTC. D1-3 (`deployed_accept` run #295, 47393900147) and D1-4 (Aux) were pending at the time of writing. The `deletion-retry` schedule stays Disabled until G2.

**Preconditions:**
- S16 is done (`int/pilot-26nov-staging` @ `3ff4db20`).
- G2-0 is done.
- **G2-D is done (4 Dec):** the `deletion-retry` schedule is Disabled.
- **The 4 Dec safety checks are accepted** (Paul): the deletion audit with all four records reconciled, `m86_worker_check` and `apple_0112_postcheck` (`staging-g2-deletion-worker.md`).
- **Remaining condition:** D1-0b shows no schedule execution after the disable.

A static schedule keeps its disabled state across deployments, so D1 does not run the new worker code on its own.

## What gets deployed
| | Value |
|---|---|
| Build head (accepted candidate + `staging=0114`) | `int/pilot-26nov-staging` @ `3ff4db2017ccf6459b45e51472396a15566cac14`, tree `3f356c8a9a5b9f2234f250b9ab2a9d9f2b69e56c` |
| **D1 commit** (branch `cand/staging-web-060`) | `b70db2f3ce0aff12fb3ab001c578dd22fe68ca7e`: tree `3f356c8a…` (= the build head), parents `3d17d7a` (today's `staging-web`) and `3ff4db20`. It **fast-forwards** `staging-web` |
| **Rollback commit** (branch `cand/staging-web-060-rollback`) | `3dce4f767987843cbe8689c1ad17319ec4b1fae2`: tree `88ea61b4…` (= `3d17d7a`'s, today's website), parent the D1 commit. Also a fast-forward |
| Project | Vercel `courtbook-staging` builds only `staging-web` (every push to other branches shows "Canceled by Ignored Build Step"). Served at `https://staging.matchslot.app` |
| Unchanged | `vercel.json` (the `deletion-retry` schedule declaration) is byte-identical to `3d17d7a`'s. The deployment keeps the schedule's state (Inactive after G2-D) |

The old website `3d17d7a` was checked against the database at every stage up to 0114: no missing object, no refused call. So the rollback is safe at 0114.

## D1-0. Before D1, read only: the Vercel variables (names and scopes, never values)
**Done 4 Dec (Paul): as required.** `NATIVE_PAYMENTS`, `APPLE_TOKEN_KEY`, `CANONICAL_ORIGIN` and `OLD_HOSTS` are absent; `CRON_SECRET` is present (Preview, `staging-web`). Repeat only if any variable has changed since.

Vercel → courtbook-staging → Settings → **Environment Variables**. List each name with its environments and branch. What the 0.6.0 code needs on **Preview / staging-web**:

| Variable | Must be | Why |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | present, **staging** (`pwznauyioqykdwodwpvx`) | as today |
| `NEXT_PUBLIC_SENTRY_DSN` | present | as today |
| `CRON_SECRET` | present, Preview + `staging-web` only (G2-0/G2-1) | the deletion route |
| **`NATIVE_PAYMENTS`** | **absent** (or anything but `1`) | app payment routes stay off (503 `payments_not_configured`). If a November test left `NATIVE_PAYMENTS=1`, **stop**: removing it is a configuration change for Paul's approval before D1 |
| `PAYMENT_PROVIDER` | absent, or ignored | 0.6.0 no longer reads it (real payments stay off) |
| **`APPLE_TOKEN_KEY`**, `APPLE_TOKEN_KEY_ID` | **absent** | Apple token capture stays off |
| `CANONICAL_ORIGIN`, `OLD_HOSTS` | absent | the old-host redirect stays off on staging |
| `SITE_URL` | `https://staging.matchslot.app` (C7) or absent | only the (inactive) notification e-mail links and indexing use it; staging is never indexed |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | absent on Preview | alert e-mails stay off on previews |

Anything else unexpected (another Supabase project, a live key): **stop and report** before D1.

## D1-0b. Before D1, read only: the schedule is disabled (Paul)
Vercel → courtbook-staging → Observability → Schedules → Environment **Preview**, branch **staging-web**:
- `deletion-retry` shows **Inactive**;
- its history (newest first) shows **no execution after the disable time**. The last run is the one before the disable, at minute 13, 28, 43 or 58 (slot + 6 min);
- the Activity log (courtbook-staging → **Activity**) shows the disable event. Its time is recorded in G2.

Read the history at least 20 minutes after the disable, so that at least one slot has passed.

**Cross-check (optional, read only):** `m86_worker_check`. Its last run must match the last execution in the history, and the heartbeat must be older than the disable.

Active, or any execution after the disable: stop; D1 does not go ahead.

**Done 4 Dec (Paul):** Disabled; latest execution 18:37:34 as displayed in Vercel; no execution after the disable for more than 20 minutes; no next run scheduled; error rate 0%. The Activity log's disable timestamp was not recovered.

## D1-1. Re-check, right before the push (Main, read only)
Last verified 4 Dec, evening:
- `staging-web` is `3d17d7a0`;
- `int/pilot-26nov-staging` is `3ff4db20`, with 13 of 13 checks green;
- `cand/staging-web-060` is `b70db2f3`. Its tree `3f356c8a` equals the build head's, its parents are `3d17d7a`/`3ff4db20`, it is a fast-forward, and `vercel.json` is identical;
- `cand/staging-web-060-rollback` is `3dce4f76`. Its tree `88ea61b4` equals today's site.

Repeat right before the push:
`git ls-remote origin refs/heads/staging-web refs/heads/int/pilot-26nov-staging refs/heads/cand/staging-web-060 refs/heads/cand/staging-web-060-rollback` → `3d17d7a0…`, `3ff4db20…`, `b70db2f3…`, `3dce4f76…`. Any difference: stop. And the newest Vercel status on a recent push is not "Deployment rate limited".

## D1-2. Deploy (only with Paul's D1 approval)
`git push origin b70db2f3ce0aff12fb3ab001c578dd22fe68ca7e:refs/heads/staging-web` (a plain push: fast-forward only, **never `--force`**).
- Pass: accepted; Vercel `courtbook-staging` status on `b70db2f3`: "Deployment has completed" (a few minutes).
- Rejected (not a fast-forward) or build failed: stop. The old site keeps serving and works at 0114.

## D1-3. Deployed-site acceptance (read-mostly; throwaway accounts, removed after)
Actions → **Staging database** → Run workflow, from `int/pilot-26nov-staging`: action `deployed_accept`, `confirm_ref` `pwznauyioqykdwodwpvx`, `expected_sha` `b70db2f3ce0aff12fb3ab001c578dd22fe68ca7e`, **`known_gaps` empty**. Approve `staging-db`.
- Pass: the read-only preflight (deployed SHA, Vercel built it, the new build is served, `/api/health`), then every check ok, cleanup ok.
- Preflight fail: 0 writes; stop. A website fault: rollback (below) with Paul's approval.

## D1-4. Native API reachability (read only; Aux)
`node mobile/scripts/check-api-origin.mjs --app staging --base https://staging.matchslot.app --mode fail`: every route answers **401 JSON**, never 302 or HTML. Payment routes may answer 503 `payments_not_configured` (expected: payments off), Apple routes 503 `not_configured`; both are reported, not hidden.

## D1-5. Quick look (Paul, phone or browser)
Open `https://staging.matchslot.app`: MatchSlot branding; sign in by e-mail code works; the demo club and its courts show; a profile-photo upload is refused (paused).

## D1-6. Right after D1, read only (Paul)
Schedules (Preview, `staging-web`): `deletion-retry` still **Inactive**, with no new run. Active or a new run: disable it at once (G2-D) and report.

## Rollback (website only; Paul's approval)
`git push origin 3dce4f767987843cbe8689c1ad17319ec4b1fae2:refs/heads/staging-web` (fast-forward). The database is never rolled back here.

## After D1 (each separately approved)
G2-3 onwards (the deletion worker): the probe, then G2-3b (repeat the pending-deletion checks against the 4 Dec baseline), one run on the new code, then re-enable. Then the native builds and device acceptance (Aux's procedures).

**After D1 (4 Dec, late):** #233 was squash-merged into `int/pilot-26nov-staging` (Paul's authorization; app files only). The native build head is now 574867e9 (tree 240be151), and the candidate is 08b60190 (tree 1f2ad704). D1's website (b70db2f3, tree 3f356c8a) is unaffected: the change touches no website file, and staging-web is not redeployed.
