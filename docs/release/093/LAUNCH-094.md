# After the closed test: public-launch mobile backlog and production-access evidence (Aux, 20 Dec 2026)

WP-A28, A29 and the coaching gap of A18. Planning only: nothing here is authorized, and a closed-test pass does not
authorize a public launch.

## 1. Public-launch mobile backlog
| # | Item | Why | Owner | Depends on |
|---|---|---|---|---|
| P1 | **Production candidate**: the live app (`app.matchslot.mobile`, profile `production`/`pilot`, live database) built from `main`, never from `release/closedtest`; the closed-test build is never promoted | identity is shared; backend differs | Aux + Main | P2–P6 |
| P2 | Production database at the release stage (today 0093; staging 0162): Main's production migration plan, backups, deletion worker, runbook | the app's calls must exist (stage-compat on live) | Main | Paul GOs |
| P3 | Production authentication: live Supabase Redirect URLs (`matchslot://auth-callback`), Google OAuth consent screen out of "Testing" (verification if scopes require), Apple client IDs, Apple revocation **production** values | sign-in and deletion on live | Paul + Main | — |
| P4 | Push for production: decision, Firebase/APNs live configuration, `approvedFeatureApps.push` incl. live, server sender on live | off for the closed test | Paul decides; Main + Aux | P2 |
| P5 | Production crash diagnostics: decide `LIVE_CRASH_REPORTING=on` or stay off; privacy text matches | off by default | Paul | legal |
| P6 | Legal pages final (they are the same URLs), support address, retention periods (D4), counsel's applicable-law answer | store and law | Paul + Main + counsel | — |
| P7 | Store production listing: screenshots (STORE-093 §6a), Data safety/App Privacy re-checked against the production build | review | Paul + Aux | P1 |
| P8 | OTA for production channels already exists (live/pilot); keep channel isolation; first production update only after the production build is installed | hotfixes | Aux | P1 |
| P9 | Closed-test findings fixed (defect register + D1–D7, REVIEW-094) and re-verified | quality | Aux + Main | test |
| P10 | Coaching booking model (§2) and any other spec gap Paul confirms for launch | scope | Paul decides | — |
| P11 | Test data never in production: ct-094/demo-093 runners refuse the live project (`ct-094.sh` checks the staging marker and project); production is seeded only with real clubs; tester accounts exist only on staging, which is wiped before launch (Main's plan) | data hygiene | Main | — |

## 2. Coaching: gap against the approved scope
**Spec v0.1** lists "book a coach" for players (roles table; phase 4 test: "Paul books a session; coach sees it").
**Today:** coach-managed lessons (the coach records lessons for clients linked by invitation code); players see them in
My lessons with a lesson chat; there is **no player-initiated booking**. The 17 Dec coaching plan left the booking
model open. Not added to the frozen candidate.

**Recorded as missing functionality (Paul, 20 Dec).** Full implementation plan: `COACH-BOOKING-PLAN.md`. Summary:
- Player taps a free hour on a coach profile (from the coach's weekly hours minus lessons and exceptions) → a **lesson
  request** (not a lesson): sport, offering, time, place (the coach's club or "to agree"), note.
- The coach accepts (it becomes a lesson with that player as client, same tables, exclusion on the coach's time) or
  declines with a reason; requests expire after 48 h or at the start time.
- No payment in the app (pay the coach directly, as today); a court is not booked automatically (the coach links a
  court booking as today).
- Server (Main): `lesson_requests` table, `request_lesson`, `decide_lesson_request` (row lock on the coach, exclusion
  re-check), notices for both sides, RLS, deletion/report coverage. App (Aux): request sheet on the coach profile,
  "Requests" list in the workspace Today tab, player status in My lessons.
- Rough size: Main ≈ 2–3 days, Aux ≈ 3 days, plus a native-free OTA on the same runtime. Decision needed: request
  model (above) vs instant booking of open hours.

## 3. Production-access application (Google Play) — evidence to collect now
Google asks (Dashboard → Apply for production; read 20 Dec): about the closed test (how easy recruitment was, whether
testers used all features and usage matched expected production behaviour, a summary of feedback and how it was
collected); about the app (audience, value, estimated first-year installs); about production readiness (changes made
because of the test, how readiness was judged). Google may require more testing.

**Collected during the test (no fabricated content):**
| Evidence | Source | Who |
|---|---|---|
| Opted-in count, weekly screenshot | Play Console → Closed testing → Testers | Paul |
| Recruitment | 99tests engagement (dates, number recruited, replacements) | Paul |
| Feature usage | the 14-day programme per tester group; server counts (bookings, games, messages, photos by test accounts) from Main's read-only check | Main |
| Feedback | GitHub issues `ct:feedback` (counts by severity/area), 99tests reports | Main |
| Changes made | issues closed `ct:fixed` with the update or build named | Aux + Main |
| Readiness | crash-free rate in Sentry `closedtest`, open S1/S2 = 0, device coverage list | Aux |

**Template (answers written only after the 14 days, from the table above):**
1. Recruitment: "<n> testers via 99tests in India and Lebanon, recruited <dates>; <k> replaced."
2. Usage: "<x>/<n> testers completed the booking, game, chat, coach and photo scenarios; usage matched production
   behaviour except: <items not available in the test: payments, push, contacting coaches>."
3. Feedback: "<n> reports (<s1> blocker, <s2> major …), collected in-app and through 99tests' form."
4. Changes: list of fixes with dates.
5. Readiness: "no open blocker or major issue; crash-free sessions <p>%; tested on <models>."

**Earliest legitimate application:** day 15 after ≥ 12 testers had been opted in continuously for 14 days, with the
evidence above complete. Not before.
