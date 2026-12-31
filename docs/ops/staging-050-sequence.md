# 0.5.0 on staging: order, checks and stop rules (prepared 28 Nov; nothing run; each step needs Paul's go)

Staging today (after the completed 0.4.0 rollout, 27 Nov): database 0001–0093; `staging-web` = WP `9567ed9`; the 0.4.0
staging app (build 1, runtime 0.4.0, channel `staging`) on Paul's Galaxy A17. Payments (M12, 0094–0098) stay off and
are refused by the workflow (any 0094–0098 file on the branch, named, or recorded blocks `apply`).

Workflow branch for every step below: **`int/pilot-26nov-staging` once this candidate (#109) is merged into it**
(updated 28 Nov for G1/G2). The staging database credentials now live only in the GitHub environment `staging-db`,
which allows named branches only (not `cand/*`) and waits for Paul's approval on every run; the branch carries the
0.4.0 staging tooling (merged from `staging-pilot-0093` a809671), the 0099–0101 actions and the G1/G2 guards.
**Exception:** while staging is still at 0093 (steps 1–2), run `smoke` and `api` from `staging-pilot-0093` (also
allowed by `staging-db`): this branch's versions test the 0099 calls and fail at 0093.

| # | Step | Before (read only) | After (read only) | Stop if |
|---|---|---|---|---|
| 0 | `check` | pending = 0099, 0100, 0101 only; nothing 0094–0098 | — | anything else pending |
| 1 | **Website WP-0.5.0** (`staging-web` fast-forward to the reviewed WP-0.5.0 commit: the head of `cand/050-staging-website`, PR #110) | `staging-web` unchanged since the review; the WP-0.5.0 commit contains it (fast-forward) and the candidate; guard SAFE (`bash docs/ops/staging-web-wp.sh --check <WP-0.5.0 commit>`). The script is **not on this branch**: it is on #61's branch `staging-0087-0092-sequence` (`git show origin/staging-0087-0092-sequence:docs/ops/staging-web-wp.sh > /tmp/staging-web-wp.sh`), and is needed only to rebuild WP-0.5.0 if the candidate changes | Vercel Ready; `deletion-retry` schedule Active; `m86_worker_check` < 35 min; next Sentry check-in ok; `/api/health` ok; `smoke` + `api` **from staging-pilot-0093** pass | any worker check fails |
| 2 | `apply 0099` (staff moves compare what the desk saw) | `f1_0099_preflight` | the workflow's postcheck; `f1_0099_postcheck`; `smoke`, `api` from this branch | postcheck fails (0099 IS applied; undo needs separate go) |
| 3 | `apply 0100` (sports catalogue; table tennis **inactive**) | `sports_0100_preflight` | postcheck; `smoke`, `cancel`, `api` | as above |
| 4 | `apply 0101` (player photos) | `photos_0101_preflight` | postcheck; `photos_0101_postcheck`; `m86_worker_check` | as above |
| 5 | Photo moderators (with MFA) named | — | `is_photo_moderator` for each | — |
| 6 | **Staging APK 0.5.0** (Mobile build: app `staging`, android, from `int/pilot-26nov-staging`; environment `eas`, Paul approves) — separate decision | the build page: version 0.5.0, runtime 0.5.0, channel `staging`, package `app.courtbook.mobile.staging`, version code above the installed 0.4.0's (`autoIncrement`) | installed **over** the 0.4.0 app (same package and EAS signing key; never uninstall); About shows 0.5.0; phone checks | the build page shows anything else |
| 7 | Table tennis activation — separate decision | — | — | — |

**App version (28 Nov):** the candidate is version **0.5.0** (`app.json`, `package.json`; `runtimeVersion` follows
the app version), so the 0.5.0 app reaches the A17 as a new APK, not as an OTA to the 0.4.0 build (an update for
runtime 0.5.0 never applies to runtime 0.4.0). The 0.4.0 app keeps working at every stage below.

**Between steps 1 and 2:** staff moves use 0091's call (the website falls back on PGRST202). After step 2 an open
pre-0.5.0 page is told to reload (`move_needs_reload`); the new page uses the 8-argument call.

**Between steps 1 and 4:** the website shows no photos and no photo controls (each photo call is optional and its
failure is ignored); the upload route answers 500 if called. Nothing else changes for players.

**Undo** (`undo_0099_0101`, one number, newest first, confirm_ref): 0101 (refused while any photo is stored; the
workflow never confirms discarding), then 0100 (refused while a new sport is in use), then 0099. Each returns the schema
exactly to the previous step (rehearsed: `.github/tests/staging-050-steps.sh`). The 0.4.0 app works at every stage; so
does WP-0.5.0 (it falls back while 0099 is absent). Undoing therefore never needs an app or website rollback first.

**Once 0099 is applied, the website must stay at WP-0.5.0 or later.** The old website (`9567ed9`, staging today) moves
bookings with the 5-argument `move_booking_priced`, which 0099 turns into `move_needs_reload`: on it, **no staff move
works** (everything else does). To put `staging-web` back on `9567ed9` after step 2, undo 0099 first (then 0100 and
0101 before it, newest first).

**Clients checked at every stage** (static database-call check, website-stage-compat and its app variant):
- WP `9567ed9` (staging today) at 0099, 0100, 0101: 0 missing, 0 refused by the static check, **but its staff moves are
  refused at run time** (`move_needs_reload`, see above): the static check sees that the 5-argument function exists, not
  that 0099 makes it always refuse. Staff moves are the one exception; the rest of that website works.
- WP-0.5.0 at 0101: 0 missing; at 0093/0099/0100 only the photo functions (optional, handled) and, at 0093, the
  8-argument move (fallback) are absent.
- 0.4.0 app `d20e799` at 0093, 0099, 0100, 0101: 0 missing, 0 refused. 0.5.0 app at 0093 and 0101: 0 missing.
