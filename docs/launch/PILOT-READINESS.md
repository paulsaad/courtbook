# Pilot readiness: onboarding, training, support, incidents, critical path (7 Dec)

**Scope.** The first pilot, as Paul directed: **free**, with courts paid at the club's desk and **no online money**. One club in North Lebanon to start.

**Status.** Prepared and rehearsed locally. No club, provider or player has been contacted.

## 1. Pilot onboarding package

| Item | Where | Status |
|---|---|---|
| What to collect from the club; the order of work in the admin page | `docs/onboarding/CLUB-ONBOARDING.md` (#343) | ready; rehearsed end to end (11/11) |
| Data templates (club, courts, prices, staff) | `docs/onboarding/templates/` (#343) | ready |
| Desk staff guide | `docs/onboarding/STAFF-GUIDE.md` (#343) | ready |
| Walk-in safety (no double booking after a lost connection) | #325 | **required before the pilot** (Paul: mandatory pilot safety correction). Implemented and tested; needs approval and release |

## 2. Staff training (one 30-minute session at the club, on their own phones and desk computer)

**Before the session:**
- every desk person has signed in to MatchSlot once;
- MatchSlot has added them as desk staff;
- the club is published.

| Min | Topic | They do it themselves |
|---|---|---|
| 0–5 | What MatchSlot is for the club. Players book; the club gets paid at the desk as today | — |
| 5–12 | The day calendar: days, courts, "On court now", "Next three hours", app and desk bookings | open today and tomorrow |
| 12–18 | A walk-in: tap the time, name, length, **wait for "Saved."** | book one test walk-in |
| 18–22 | Move and cancel; club cancellation versus player cancellation | move the test booking, then cancel it |
| 22–25 | Block a court (maintenance); close all courts | block 30 minutes, then remove the block |
| 25–28 | When the connection drops: never re-enter; look first. With #325: **Check / Book it now** | Paul switches Wi-Fi off during one booking |
| 28–30 | Who to call, and what to send (§3) | save the support number |

**Pass mark.** Each desk person completes the tasks without help. If someone cannot, MatchSlot visits again in the first week.

## 3. Support procedures (pilot)

- **Channels:**
  - one WhatsApp number answered by Paul;
  - e-mail to the support address on the site (`/support`).
- **Hours:** the club's opening hours during the first two weeks, then 09:00–21:00.

| Kind | Example | First answer | What we do |
|---|---|---|---|
| Cannot book / looks wrong | "the time is free but it says taken" | 30 min in hours | Ask for the club, court, time and a screenshot. Check the calendar as admin. Explain or escalate as an incident |
| Account | cannot sign in; wrong phone | same day | Never change an account on someone else's say-so. The person signs in and changes it, or confirms from their registered e-mail |
| Desk | a booking entered twice; a booking missing | 30 min | Check both bookings and the request log (#325). Cancel the duplicate with the desk, never silently |
| Delete my account | — | 24 h | Point to `/delete-account`. The account closes at once, and the data step follows (health check "deletions") |
| Complaint about a player or a club | — | same day | Record it; Paul decides |

**Rules for whoever answers:**
- never ask for or accept passwords or codes;
- never promise money back during the free pilot (there is none to give back);
- write each case in the support log (date, who, what, outcome).

## 4. Incident procedures

**Severity.**

| Level | Meaning | Examples | Response |
|---|---|---|---|
| S1 | Bookings wrong or lost; personal data exposed | double booking; a player sees another's booking; site down at opening time | Paul is called at once. Stop the cause (see below). Tell the club within 30 minutes |
| S2 | A function broken, with a workaround | notices not arriving; the desk is slow | same day |
| S3 | Cosmetic | — | next release |

**Steps for S1 and S2:**
1. **See.** The health check (`supabase/tools/health/health.sh`, #341): read-only. Running it against production is Paul's decision each time; locally and on staging it can run any time. The checks: double booking, bookings over blocks, missed confirmations, the notice queue, deletions, finance.
2. **Contain.**
   - Hide the club from players (Admin → the club → **Hide from players**).
   - The desk keeps working.
   - If the website is at fault, Vercel's previous deployment (instant rollback). Paul's action.
3. **Fix.** In a draft PR with a test that reproduces the problem. Never directly on production.
4. **Tell.**
   - The club: what happened, what was done, what they need to do.
   - Affected players: by the club, or by MatchSlot from the booking contact.
5. **Write up within 48 hours:**
   - timeline;
   - cause;
   - why the tests missed it;
   - the new test.

**Rollback notes.**
- Migrations have their own undo files where one exists (`supabase/rollback/`).
- 0126 is forward-only (`0126_forward_fix.md`).
- No database restore without Paul. The procedure is rehearsed only locally (#341); a real drill needs a throwaway project.

## 5. Critical path to the free pilot

1. **Paul's decisions:**
   - the walk-in safety correction (#325) for release;
   - the 0.8.0 release (candidate 2, #326; grace removal P-316; cutoff rule P-323);
   - which club, and when.
2. **Release 0.8.0** and #325: Paul approves each stage (staging, then production).
3. **On staging:**
   - the health check, read-only, approved by Paul;
   - the onboarding rehearsal repeated on staging with a test club.
4. **Onboard the pilot club** (`CLUB-ONBOARDING.md`), then the training session (§2).
5. **Two weeks of daily follow-up:**
   - the health check;
   - the support log;
   - one call with the club each week.

**Not on the critical path for the free pilot:** Whish, the online fee, push notifications, player photos, club roles and reception money (designs are ready for review: #321, #335).

## 6. Next milestone

**M-Pilot-1, "one real club takes real bookings for two weeks with no S1 incident".**

**Entry criteria:**
- 0.8.0 and #325 released;
- the club published, with its staff trained;
- a support number in place;
- the daily health check agreed.

**Exit criteria:**
- two weeks;
- no S1 incident;
- the health check never failing;
- the club wants to continue.

Then online fees (the Whish path, `PAYMENT-DEPENDENCIES.md`) and a second club.
