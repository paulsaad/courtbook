# MatchSlot: production readiness review and administration checklist (Main, 22 Dec 2026)

**Status words:** **Verified** = run or read today. **Recorded** = from an earlier verified record (date given). **To verify** = not seen. **Gap** = something missing.

**Nothing in production was read or changed today.** Production is recorded at migration **0093** (pilot).

## 1. Database migrations
| Item | State |
|---|---|
| Path to the candidate | 0094 → 0165, 64 migrations |
| Local rehearsal | **Verified 22 Dec (PASS).** A disposable database built at exactly 0093, holding 300 players, 2,000 bookings and 120 games, then every migration in order. Bookings are identical (count and digest), there are 0 overlaps, and no migration took more than 2 s. Script `supabase/tests/promotion/prod_0093_to_int.sh`, commit `ae30fc90` |
| Drafts not in any stage | 0166 retention, 0167 closed-test testers, 0168 message filter, 0169 language, 0170 lesson-booking moves. Each needs Paul's decision and its own reviewed stage |
| Running it on production | A live backup comes first (J4: no live backup exists yet). Then the gated workflow `live-db` (#133), one approved step at a time, each with its preflight and postcheck. **Needs GO** |
| Rollback | Forward-only. Recovery means restoring that backup (a separate GO). Website and app containment: neither calls a new function until it is deployed |

## 2. Secrets and configuration (names only; no values seen or requested)
The website reads the variables below (from the code, 22 Dec). Every production value must differ from staging's.

| Group | Variables | Production state |
|---|---|---|
| Database | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | To verify (the build guard #238 refuses a build whose database is behind) |
| Site | `SITE_URL`, `CANONICAL_ORIGIN`, `OLD_HOSTS`, `NEXT_PUBLIC_SITE_SURFACE` | To verify at the domain move |
| Scheduled jobs | `CRON_SECRET`, `NOTIFY_WEBHOOK_SECRET` | To verify |
| Deletion and Apple | `DELETION_INTENT_SECRET`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_CLIENT_ID`, `APPLE_SIGNIN_KEY`, `APPLE_TOKEN_KEY` (+`_ID`, `_PREVIOUS`, `_PREVIOUS_ID`) | Apple production key: I10 (open) |
| Push | `PUSH_ENABLED`, `EXPO_ACCESS_TOKEN`, `SUPABASE_PUSH_SENDER_JWT` | Production keys: J2 (open) |
| E-mail | `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `ADMIN_NOTIFY_EMAIL` | **Gap:** notice e-mails still go through a personal Gmail SMTP. Resend was decided for production (D3, 2 Dec). Before launch, move the notice and admin e-mails to Resend (provider register #4/#5) |
| Photos | `PHOTO_SCREENING_KEY`, `GCP_*` (workload identity), `NEXT_PUBLIC_PHOTO_UPLOADS` | Verified on staging: uploads on (run 50913228494). Production to verify |
| Monitoring | `NEXT_PUBLIC_SENTRY_DSN`, `NEXT_PUBLIC_MONITORING_ENV` | To verify: production environment name, and the alert S1 widened to production (open since 29 Nov) |
| Payments | `NATIVE_PAYMENTS`, `PAYMENT_*` | **Must stay off.** No real payments until Paul decides |
| Language | `NEXT_PUBLIC_LOCALES` | **Unset (English only)** until Paul authorizes Arabic. Setting it is all it takes to offer Arabic, on both the website and the server's push and e-mail texts |
| Legacy switches | `NEXT_PUBLIC_DESK_LEGACY_BOOKING`, `NEXT_PUBLIC_UNQUOTED_BOOKING` | To verify against the staging values at the promotion |

**Repository secrets.** The release-credential review (28 Nov) found `EXPO_TOKEN` reachable from any branch's workflow. Protected environments were introduced after that. **To verify before production builds:** every production credential sits in a protected environment that only `main` can use, with Paul's approval.

## 3. Sign-in
- **Methods:** e-mail code, Google, Apple (iPhone). Supabase Auth settings (Site URL, redirect allow-list, providers, SMTP, rate limit): set per environment, following the 2–3 Dec checklist. **Production: to verify** at the cutover.
- **E-mail code delivery:** **Gap (owner decision).** Production SMTP should be Resend, with the per-hour sign-in e-mail limit (29 Nov email doc). On the Free plan's daily cap, a busy launch day can exhaust a 100-per-day quota.
- **Admin accounts:** a second factor is not enforced by MatchSlot. Admin rights are a role on the profile. Recommended before launch:
  - keep the number of admins minimal;
  - use a separate admin account per person;
  - turn on Sentry organisation 2FA (deferred by Paul).

## 4. Push notifications
- **Production:** FCM and APNs credentials go into Expo for `app.matchslot.mobile`, then `EXPO_ACCESS_TOKEN` and `PUSH_ENABLED` are set (J2).
- **Already in place:** the sender reports credential refusals every run (19 Dec), and texts are limited to the six fixed lock-screen texts.
- **Arabic texts:** ready behind draft 0169 and `NEXT_PUBLIC_LOCALES` (22 Dec).

## 5. Rate limits (in the database; verified in the code)
| Area | Limits |
|---|---|
| Lesson requests | 10 sent per player and 3 to one coach per 24 h (`slow_down`); 3 waiting per player (`request_limit`); one waiting per player and coach (`request_limit_coach`) (tests R21–R23) |
| Games and bookings | `too_many_games`, `too_many_upcoming` (9 checks) |
| Applications | `too_many_open_applications`, `too_many_applications_today` |
| Photos | `too_many_uploads` |
| Favourites and areas | `too_many_favourites`, `too_many_areas` |
| Invitations | `too_many_invitations` |
| Sign-in e-mails | Supabase Auth's own per-hour limit (production setting, §3) |
| Photo screening cost | **Gap (recorded 5 Dec):** no global daily cap on screening calls. Low risk at pilot scale; propose a cap before public launch |

## 6. Recovery
- **Staging:** verified backups by `db-backup` (restore and compare), latest #42 `75497fdb` (19 Dec).
- **Production:**
  - **Gap J4:** no verified live backup exists yet.
  - Prerequisite before any production migration: a `live-backup` run (protected environment, `main` only, Paul approves), with a restore test into a disposable local database.
  - A schedule, for example weekly plus before every change, is Paul's decision.
  - The Supabase Free plan's own backups are **to verify** in the dashboard; nothing relies on them.
- **Photo uploads:** pausing them is a forward recovery (`supabase/recovery/0111_pause_photo_uploads.sql`).
- **Push:** `PUSH_ENABLED=false` stops sending; nothing is lost (outbox).
- **Website:** Vercel instant rollback to the previous deployment. The legal-only project is kept 2 weeks after the domain move.

## 7. Data exposure and admin privilege boundaries (22 Dec)
- **Phone numbers:**
  - **Profiles:** read and update are own-row only (0164).
  - **The 9 functions that return a phone** are pinned by test A13; any new one fails CI.
  - **Admin access to a player's phone:** only through `admin_player_contact`, which requires a real case and a reason of 10–300 characters, and is logged. The deletion board masks phones.
  - **Self-made club membership is refused** (0164 A12). This closed the one bypass found.
- **Drafts reviewed today:**
  - 0169: `set_my_language` touches only the caller's row; the two lookups are service-role only (language097 L2–L3).
  - 0170: no client function.
  - 0166–0168: closed to clients (their tests).
- **Unchanged since 21 Dec:**
  - every table has RLS;
  - no security-definer function lacks `search_path`;
  - anonymous callers have only the read-only discovery functions and `forget_push_device`.
- **Telemetry:**
  - **Website:** events are rebuilt from an allowlist; no user, IP, headers, bodies or free text.
  - **App (Aux, 22 Dec):** `sendDefaultPii` is off on both platforms in builds 6/7. A native crash carries the installation ID, language, time zone, device state and the system's error text. Each of these is declared on the privacy page (`b942f9cd`, "Error reports" section).

## 8. Operational administration checklist
**Daily during the closed test and the first launch weeks (about 10 min):**
1. Admin → Reports: open reports, photo reports.
2. Admin → Deletions: anything not finished in 24 h → Retry (or Release a held account), per the runbook.
3. Admin → Notices: "Notices not delivered" should be empty.
4. Sentry: new issues in `booking`, `auth`, `payments`, `push`. Deletion monitor check-ins.
5. Club and coach applications: decide or ask for a change within 2 days.

**Weekly:**
6. E-mail provider log: bounces and refusals.
7. A database backup run and its restore check, once production backups exist (J4).
8. Admin access log (`admin_support_access`): every phone access has a real case and a reason.

**At every release:**
9. The candidate's release guards are green (CI on the exact commit; do not rely on a badge).
10. Fresh `stage_attest` for staging; preflight and postcheck for each migration; backup before; `deployed_accept` after the website deploy.
11. Store declarations still match the provider register.

**When something goes wrong:**
12. Pause the affected path first:
    - photos: pause uploads;
    - push: `PUSH_ENABLED`;
    - a website regression: Vercel rollback.

    Then follow the incident steps in the privacy operations plan (72-hour authority notice where it applies).
