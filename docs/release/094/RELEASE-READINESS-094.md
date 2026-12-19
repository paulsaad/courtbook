# Release readiness: backend, deletion, data inventory, production gaps, blockers (Main, 20 Dec 2026, overnight)

Covers WS-M04, M09, M10, M12 and M13. Read-only review plus local runs on a copy of the s13 database; nothing was
changed on staging or production.

---

## 1. Backend entry points for external testers (WS-M04)

**Question asked:** do external testers, the ct-094 test data or 0162 create a situation the existing evidence does not
cover? Existing evidence kept as is (not re-run): deployed_accept #424 41/41 (sign-in-free paths, double-booking
refusal, token reuse, cross-player access, legacy doors), exposure_audit #421, coach_guard 8/8, run.sh 408 checks.

**New local evidence (20 Dec, s13 copy with ct-094 set up), through the app's own functions as two brand-new players:**

| # | Journey step | Result |
|---|---|---|
| J1 | Book a free 20:00 court at a test club (quote, then reserve) | confirmed |
| J2 | Same request again with the same token (a network retry) | the same booking returned, no second booking |
| J3 | Count | exactly one booking |
| J4 | Read other people's bookings (walk-in names and numbers) | 0 rows |
| J5 | Join an open test game | joined |
| J6 | Second player books the same court-hour | refused (`slot_taken`) |
| J7 | Second player reads the first player's booking | 0 rows |
| J8 | Second player cancels the first player's booking | refused (`not_found`) |
| J9 | First player cancels their own booking | cancelled |
| — | Second player makes itself a coach (insert into coaches with `independent_at`) | refused (`forbidden`, 0162) |

**Findings (severity, practical impact):**
1. **Time shown in Lebanon time, unlabelled** (later improvement). Testers are in India, 3½ hours ahead. Court times,
   holds and cut-offs use club time; a few "as of" clocks use the phone's zone (`mobile/lib/timeLabels.ts` describes the
   unadopted fix). Covered for this test by the onboarding sentence "Times are Lebanon time". No build change proposed.
2. **Tester club and coach applications** (operational). A tester can apply; Paul receives the email. Approving one would
   list a real tester as a coach for everyone. Rule in the handbook: do not approve tester applications during the test.
3. **Tester data after the test** (decision, not a defect). Testers are real people; their accounts, names, photos and
   messages are real personal data on staging. Decision 6 in the legal package.
4. No new correctness or authorization gap found. No code change proposed.

---

## 2. Account deletion and the legal text (WS-M09)

**How it works** (`close_my_account`, `src/lib/deletion/pipeline.ts`, `delete_account_data`, 0151, 0160):

| Stage | What happens | When |
|---|---|---|
| Request + closure | Re-confirmed with an email code, then the account is closed at once: signed out, no new bookings, games or messages | immediately |
| Access revoked | Sign-in banned (no new sign-in, no refresh) | first worker step |
| Data removed | Future bookings cancelled; games organised cancelled (players told); bookings anonymised ("Former player"); game chat messages deleted; notices naming them reworded; coach profile deleted; profile emptied; feedback messages deleted | worker |
| Sign-in deleted | the auth user and the profile go | worker |
| Kept | anonymised bookings and payment records; lessons and lesson chat ("Former member"); reports and their snapshots; club-application decision records; the deletion record (account id, dates, counts) | — |
| Coaching (0160) | on closing: a coach's future lessons cancelled and players told; a participant leaves future lessons, coach told; a client's account deleted → "Former client" | at closing |
| Held | admin role, staff role (sole owner waits for a handover), legal hold, legacy coach bookings: the account stays closed and waits for an administrator | until resolved |
| Failed steps | recorded with a code, retried with back-off; every step safe to repeat | worker, four times an hour on staging |
| Apple | token revocation code exists (0112) but **is not configured** on staging (APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_SIGNIN_KEY, APPLE_TOKEN_KEY absent): deletion completes, Apple tokens are not revoked | — |

**Mismatches found and fixed on `prep/094-legal-web` (for review):** "chat messages deleted" (lesson chat is kept),
lessons not mentioned, "under the club's normal cancellation rules", "cleared on schedule". Details in the legal package
section 3. **Not stated anywhere:** how long the deletion record (`account_deletions`) is kept (claim C17).

**Production:** the live project has no deletion worker and is at stage 0093. The 30-day aim holds for the closed test
(it runs on staging), not for production until the worker exists there (section 4).

**Acceptance procedure for the first native builds (no real account is deleted without a GO):**
1. Android closed-test build, Paul's Galaxy: sign in with a new email-code test address → Profile → Delete my account
   → code → confirm. Expect: signed out at once; signing in again with the same address starts an empty account
   **after** the worker has run (within 30 minutes). Main confirms with `m86_worker_check` (read only): no record in
   failure.
2. Same on the website path is already covered (staging deployed_accept).
3. **iOS (TestFlight internal, iPhone 11) with Sign in with Apple:** create an account with Apple (Hide My Email) →
   delete it in the app. Today expect: deletion completes, **but MatchSlot still appears** under iPhone Settings →
   [your name] → Sign-In & Security → Sign in with Apple, because tokens are not revoked. Before App Review this must show
   MatchSlot removed after deletion: that needs the four Apple server settings above (credentials: Paul) and one
   capture check. **Blocks iOS public review, not TestFlight internal.**

---

## 3. Data inventory for the store forms (WS-M10)

Main owns these facts; Aux owns the form wording. Storage for all rows: Supabase Postgres (Frankfurt) unless stated.
"Delete" = what account deletion does.

| Data | How collected | Purpose | Access | Providers | On deletion |
|---|---|---|---|---|---|
| Email | sign-in (code, Google, Apple) | sign-in | the person; admins | Supabase Auth; Resend/Gmail send codes | sign-in deleted |
| Name | profile (required to book/chat) | identify to club and players | club staff for their bookings; players in shared games; admins | — | emptied |
| Phone | profile, optional | club contacts the player | that club's staff | — | emptied |
| Sports, levels, 18+ answer, rules acceptance | profile / prompts | matching; age policy | the person; organisers see levels | — | emptied / deleted with profile |
| Areas, favourite clubs | the person | convenience across devices | the person | — | deleted (cascade) |
| Profile photo | optional upload | shown in games, lessons, coach profile | rules in privacy "Who can see what" | Google Cloud Vision (screening copy, not stored); Supabase Storage | hidden at once, then deleted |
| Bookings (time, court, price, status) | booking | the booking; club records | the person; that club's staff | — | anonymised, kept |
| Payment records (amount, method label) | typed by club staff or coach | club and coach records | that club / coach; the person sees their own | — | anonymised, kept |
| Games, join requests | the person | games | players of the game | — | upcoming cancelled; removed from lists |
| Game chat | the person | chat | the game's players | — | deleted |
| Lessons, lesson chat | coach / participants | coaching | coach and participants | — | kept without name ("Former member/client") |
| Coach profile, applications, client list | coach | coaching | signed-in players (profile); admins (applications); coach (clients) | Gmail (admin notice email) | profile and clients deleted; application personal fields erased, decision kept |
| Reports, feedback | the person | moderation, support | admins | — | reports kept (evidence, 180-day text clearing); feedback deleted |
| Push token, installation id | only if notifications allowed (not in the closed-test build) | notifications | server | Expo, Apple, Google | device records deleted (90 days without check-in, or sign-out) |
| Update installation id | app update checks | updates | Expo only (not MatchSlot) | Expo | not held by MatchSlot |
| Crash and error reports | automatic | fixing errors | Main | Sentry (approximate location) | not linked to the account |
| Server logs (IP) | automatic | security, debugging | providers | Supabase, Vercel | providers' own retention |
| Approximate position (Near me) | on the phone only | sort by distance | never leaves the phone | — | — |

**Corrections sent to Aux for STORE-093 §5b (closed-test build):**
1. **Google Data safety: add "Personal info → Other info"** (the 18+ answer, sports and levels): collected, not shared,
   required (the 18+ answer is needed before booking), App functionality. Apple already lists these as Other Data Types.
2. **Google Data deletion questions:** say that some data is kept after deletion without the name (bookings and payment
   records, lessons, reports), matching the deletion page.
3. Everything else in §5b matches the backend: no payment processing (User payment info No), Purchase history Yes,
   no push data in the closed-test build, Device ID not linked, approximate location from Sentry.

**One product statement (website, privacy policy, both stores):** "MatchSlot books sports courts at clubs, finds
players and games, and lists coaches. It is free: nothing is paid through MatchSlot; you pay the club or coach
directly." Coaching is described as "lists coaches and lets coaches schedule and record lessons".

---

## 4. Production readiness gaps (WS-M12, read only)

Production today: database `lgujfbwunokobjxlvpuf` at stage **0093**; website project `courtbook` on `main`
(`b3640276`, 28 Nov), 2,065 commits behind int; no deletion worker; no legal site yet (matchslot-legal holds the
domain, unpublished).

| Area | Status | Notes |
|---|---|---|
| Migrations 0094–0162 (61 files, stages s8–s13) | Implemented; **needs authorization** | Applied on staging in a fixed order, each stage with its preflight, postcheck and backup gate. A production runbook for applying them in that order has not been written: **needs development** (documentation, no new feature) |
| Production backup and restore | Implemented (`db-backup.yml`, live only from `main`, `live-backup` approval) | **Needs verification**: one restore-verified live backup before the first migration |
| Authentication | Configured for staging | Production: redirect URLs, Google consent screen and branding, Apple service ID and keys, SMTP sender and rate limit: **needs authorization** (settings) |
| Website configuration | Staging configured | Production env vars (Supabase keys, CRON_SECRET, ADMIN_NOTIFY_EMAIL, Gmail, photo WIF, Apple): **needs authorization** |
| Domain | matchslot.app on `matchslot-legal` | Move to the production website at cutover (LEGAL-SITE-094 N-steps): **needs authorization** |
| Email | Staging only | Production provider, sender, daily cap decision (Resend free = 100/day): **needs authorization** |
| Push | Staging on | Production Expo token, FCM/APNs for production app ids; #518 reviewed first: **needs verification** |
| Photos | Staging on (Cloud Vision via WIF) | Production project and quota: **needs authorization** |
| Deletion worker | Staging active | Production schedule + CRON_SECRET + Sentry monitor: **needs authorization** |
| Apple token revocation | Implemented, not configured | **Needs authorization** (credentials) before iOS public review |
| Seed | Sports, towns come with migrations (0154) | No demo or test clubs in production: **explicitly deferred** decision on a reviewer club |
| Real club onboarding | Implemented (0150 applications, admin decision) | First real club: **needs verification** on production |
| Reviewer accounts | Staging (demo-093) | Production store builds need production reviewer accounts or the staging channel: **needs decision** |
| Privacy and deletion pages | Prepared (`prep/094-legal-web`) | Publication: Paul's decisions + GO |
| Monitoring and rollback | Staging: Sentry, worker monitor, RB website commits, forward-fix migrations | Production runbook: **needs development** (no new feature) |

---

## 5. Remaining blockers and what can run in parallel (WS-M13)

| # | Item | Owner | Reason | Action | Evidence | Paul? | New build? |
|---|---|---|---|---|---|---|---|
| B1 | Legal decisions D2, date, review fixes | Paul | pages must be final for the app's release gate and Play forms | decide (legal package §1) | LEGAL-REVIEW-PACKAGE-094 | **yes** | no |
| B2 | Publish legal site | Main after GO | release gate checks the live pages | merge fixes into `legal-web`, status final, Build Command override off, deploy, check from outside | LEGAL-SITE-094, rehearsal 9/9 | **GO + one Vercel switch** | no |
| B3 | ct-094 setup | Main after GO | testers need test clubs | AUTH-CT094 | rehearsal 19/19, local verify 14/14 | **GO + approve gate** | no |
| B4 | Build GO and fresh stage_attest | Paul, Main, Aux | builds need a current stage record (within 24 h, no staging-db run in between) | GO → stage_attest → Aux builds | checklist A | **yes** | **yes (the build)** |
| B5 | Play closed-testing track, countries India + Lebanon, review | Paul | Google review before testers can install | Play Console steps (checklist B) | checklist B | **yes** | no |
| B6 | 14 days × ≥12 testers opted in | testers | Google's rule for new personal accounts before production access | keep 15 opted in | Play help 14151465 | monitor | no |
| B7 | iOS TestFlight internal | Paul, Aux | independent of Android | after B4, EAS submit, internal group | checklist E | **yes** | same build run |
| B8 | Apple token revocation configured | Paul (credentials), Main (check) | App Store 5.1.1(v) expects revocation | add four server settings, verify | section 2 | **yes** | no (server) |
| B9 | Store forms corrections | Aux | Google Other info; deletion retention | update §5b | section 3 | fill in Console | no |
| B10 | Production launch | all | section 4 | separate plan | section 4 | yes | yes |

**Independent paths:** B3 (test data) does not wait for B1–B2. B7 (iOS internal TestFlight) does not wait for the
Android 14-day test. B8 can be prepared any time before iOS review. Only B4 must follow B1–B2 (the app's release
gate) and B3 (the stage record must be taken after the last staging-db run).

**Shortest safe path to the first store builds:**
1. Paul: legal decisions (B1) and "GO AUTH-CT094" (B3).
2. Main: publish legal pages after "GO AUTH-LEGAL-WEB" (B2); ct-094 setup and verify.
3. Paul: build GO → Main stage_attest → Aux builds Android + iOS (B4).
4. Paul: Play closed-testing track and review (B5); TestFlight internal (B7).
