# 0.9.0 website and backend: exact inventory of the intended release changes (WS1, Main, 14 Dec)

**Baseline:** int `int/pilot-26nov-staging` **`e7209cba`**. This is what staging's website runs today; staging DB at 0135, live DB at 0093.

**Measured on:** `prep/090-final-4` **`b23ca75e`** (#472, a review tree; **never merged as a whole**).
- 392 files differ from int: +30,613 / −512 lines.
- **`supabase/migrations` and `vercel.json` are byte-identical to int.** Nothing applied is modified; the push schedule is not included.

**Preserved, unchanged tonight:**
| PR | Branch | Head |
|---|---|---|
| #472 | `prep/090-final-4` | `b23ca75e` |
| #470 | `web/090-a-plus` | `3756b052` |
| #471 | `club/090-c10` | `bb11ec58` |
| #468 | `ops/push-schedule-090` | `b64658ef` |
| #469 | `prep/090-final-3` | `8968b048` |
| #467 | `club/090-c9` | `852f69d3` (contains the #360 photo-screening correction `e286497e`) |
| #466 | B2 proposal | `2df29321` |
| #465 | design | `6e0600f8` |
| #464 | `prep/090-final-2` | `b1e7ddf9` |
| #463 | | `93a24f0b` |
| #461 | | `a8a690c7` |
| #459 | | `9343452f` |
| #458 | | `983b821b` |
| #453 | | `f801867c` |

Fingerprint **`ae0d9b0491245be5e59a8613edd449c6`**.

## Categories

| Category | What | Where (count of files vs int) | Enters the release? |
|---|---|---|---|
| **Database migrations** | 14 drafts → 0136–0149, manifest order, the internal helper grants (draft 0144) last as **0149**; sha256 of each in `docs/club/090/backend-manifest-090.json` (14/14 equal to the files) | `supabase/drafts/` (14 added) | **Yes**: as numbered files created at promotion (`supabase/tools/promotion/promote_090.sh`), never edited |
| **Application code (website/server)** | club workspace (overview, bookings, customers, hours, money, reports + CSV, team, set-up, settings), club invitations, onboarding, money corrections, customer phone fix, report game/coach, failed-read handling, push sender check-ins, photo screening (keyless) | `src/app/**` (31 added, 33 changed), `src/lib/**` (16 added, 14 changed), `src/components/**` (10 added, 14 changed) | **Yes** |
| **Website visual implementation (A+)** | tokens in `globals.css`, Phosphor icons, sports icons, lockups, tab bar, ticket, Home, Courts, club header and grid, booking panel, game hero, workspace shell; tonight's polish (§below) | part of the above + `web/090-polish` | **Yes** |
| **Disabled functionality** (in the code, off by switch, enforced server-side) | photo uploads (`photo_uploads_paused = on` in the database; `NEXT_PUBLIC_PHOTO_UPLOADS` only changes the words); online payments (`REAL_PROVIDERS = []`, database refuses `simulated` for real clubs); push (`PUSH_ENABLED` unset + `push_delivery = off`; no schedule); payouts recording off; legacy booking doors (`legacy_booking_allowed` server-side, S1 doors closed) | `src/lib/payments/onlineReady.ts`, `src/lib/push/*`, `src/app/profile/ProfilePhoto.tsx`, 0117/0124/0133 | **Yes, switched off.** Each switch needs Paul's separate authorization |
| **Infrastructure preparation** | promotion tools, per-file pre/post checks for staging and live, staging-db workflow steps, staging club fixture (`dfx-090-club.1`), fixture census v2, stage-compat lists | `supabase/live/` (29), `supabase/tools/` (4), `supabase/fixtures/dfx-090-club/` (5), `.github/scripts` (4), `.github/tests` (6), `.github/workflows` (2 changed) | **Repository yes, runtime no**: used by the gated workflows only |
| **Test-only infrastructure** | club090 suites, controls, journeys, fixtures, local API harness; `src/test/p2PrivacyGuard.test.ts` | `supabase/tests/**` (112 added, 7 changed), `src/**/*.test.ts(x)` | Repository yes; **never in a build** (Next excludes tests; release-excludes on the app) |
| **Documentation** | release, club, push, photo, security, design docs | `docs/**` (88 added/changed) | Repository yes |
| **Preparation-only, must NOT enter the release tree** | the merge commits of #464/#469/#472 themselves (review trees); `design/090-a-plus` sources; `ops/backup-b2-proposal` (#466); backup preparation #459/#453; `qual/090-overnight` (tonight: test suites + documents, mergeable later on their own merits but not a release input); `aux/*` branches (Aux's) | — | **No** |
| **Shared app types** | `mobile/shared/types.ts` (+20 lines: shared response types used by the website) | 1 changed | Yes (types only; no runtime effect on the app's build) |

## Tonight's changes to the intended inputs

| Branch | Head | What | Category |
|---|---|---|---|
| `web/090-polish` (base `web/090-a-plus` `3756b052`) | see the report | WS2–WS4: signed-out "How MatchSlot works"; club photo fallback; calendar toolbar wraps at 1024 px; contrast fixes; ticket and My bookings wrap; booking panel durations wrap; `a11y_responsive` extended (+11 pages, 1024 px, 200 % text) | Website visual + regression tests |
| `qual/090-overnight` (base `prep/090-final-4`) | see the report | WS5 booking safety suite, WS6 untrusted-client probes, WS7 multi-club companion, WS18 DR fault suite, WS21 `test.sh` midnight fix, WS10 checker hardening + self-test, documents, promotion sequence table corrected | Test-only + documentation |
| `prep/090-final-5` | see the report | review tree = prep-4 + polish + qual | Preparation only |

**No database draft, migration, RPC contract, quote/booking/cancellation rule or authorization changed tonight.** The fingerprint stays `ae0d9b04`.
