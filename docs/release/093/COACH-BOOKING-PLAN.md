# Player-initiated coach booking — missing functionality and implementation plan for public launch (Aux, 20 Dec 2026)

**Status: MISSING against the product specification.** Spec v0.1 lists for the Player role "book a coach" and for the
Coach role "accept bookings, see their schedule"; build phase 4's test is "A real coach sets availability; Paul books a
session; coach sees it." The 0.9.0 app has coach-managed lessons only (the coach records lessons for clients linked by
an invitation code; players see them in My lessons and the lesson chat). Not in the frozen closed-test candidate
`614a0665`; recorded in REVIEW-094 (D8) and LAUNCH-094 §2. Nothing below is implemented or authorized.

## 1. What exists to build on (0159/0160, staging 0162)
- Tables: `coach_offerings` (sport, kind private/group, price, length), `coach_qualifications`, `lessons`,
  `lesson_participants`, `coach_clients`, `coach_applications`; weekly hours and day exceptions
  (`set_coach_hours`, `set_coach_day`); lesson chat (0160).
- Rules already enforced: exclusion on a coach's non-cancelled lessons (no double-booked coach), group capacity in the
  same transaction, optional linked court booking under the court's own exclusion constraint, revision numbers on edits,
  notices and push texts per lesson event, deletion/report coverage.
- App: Find a coach, coach profile with "Next 7 days" free times (`coaches/[id].tsx`), My lessons, coach workspace.

## 2. Proposed model: a request the coach confirms (recommended)
Coaches in North Lebanon arrange sessions personally and often play at several clubs; instant booking of open hours
would put lessons in their calendar without agreement on place and court. A **lesson request** keeps the coach in
control and reuses everything above.

1. Player opens a coach → **Request a lesson** → offering (sport, private/group, length, price shown) → a free time from
   the coach's next 14 days (weekly hours minus lessons and days off) → place (one of the coach's clubs, or "to agree")
   → optional note (≤ 300 chars) → Send.
2. Coach sees it in Workspace → Today ("Requests") with Accept / Decline (reason chips) / Message.
3. **Accept** = one transaction: re-check the coach's time (exclusion), create the lesson with the player as client
   (create or link `coach_clients` to the player's account), add the participant at the offering price, mark the
   request accepted, notify the player. A court is not booked automatically; the coach may link one as today.
4. **Decline**, **withdraw** (player) and **expiry** (48 h after sending, or at the requested start) close the request
   and notify the other side.
5. Payment stays outside the app (paid to the coach, recorded by the coach as today). No new money flow.

**Alternative (Paul decides):** instant booking of open hours (no request step). Simpler for players, riskier for
coaches (place, court and double-commitments outside the app). Not recommended for launch.

## 3. Server work (Main owns; proposal for Main's review)
| Item | Detail |
|---|---|
| Table `lesson_requests` | id, coach_id, player_id, offering_id, starts_at, minutes, place_club_id null, place_text null, note, status (pending/accepted/declined/withdrawn/expired), decided_at, decline_reason, lesson_id null, rev, created_at; partial unique: one pending request per (player, coach, starts_at) |
| Limits | at most 3 pending requests per player overall and 1 per coach per day; rate limit as chat (`slow_down`) |
| RPCs | `coach_free_times(coach, from, days)` (server-computed, same as the profile's 7-day list, extended to 14); `request_lesson(...)`; `withdraw_lesson_request(id)`; `decide_lesson_request(id, accept, reason, rev)` with a row lock on the coach and the exclusion re-check; `my_lesson_requests()` for both sides |
| Expiry | the existing tick (as hold expiry) closes pending requests at 48 h or start time |
| Rules | requester must be 18+ and rules-accepted; blocked pairs cannot request; coach must be approved and listed; times within weekly hours (a coach may still accept outside them, as today's "outside your weekly hours" confirmation) |
| Notices / push | request received, accepted, declined, withdrawn, expired; push texts generic ("You have a lesson request") |
| Privacy / deletion / reports | requests deleted or anonymised with the account (as lessons); a request note can be reported |
| Tests | concurrency: two players request the same slot, coach accepts both → second accept refused (exclusion); accept vs withdraw race; expiry vs accept race; RLS: only the two parties read a request |
| Release | one new numbered migration (stage s14), stage-compat proof for installed apps, privacy text update |

Size (rough): Main ≈ 3 days including rehearsals.

## 4. App work (Aux)
| Screen | Change |
|---|---|
| Coach profile | "Request a lesson" button when the coach is listed and you are not the coach; the 7-day list becomes tappable (14 days) |
| Request sheet | offering, time, place, note, review, Send; refusals in words (`slot_taken`, limits, blocked, not 18+) |
| My lessons | a "Requests" section with status (pending/accepted/declined/expired) and Withdraw |
| Coach workspace → Today | "Requests" list, Accept / Decline with reasons; Accept shows the lesson it creates |
| Activity | the five notice kinds route to the request or the lesson |
| Tests | unit + screen tests per state; double-tap safety (one request token, as reservations); offline refusal |
No native change: ships as an OTA on the same runtime once the server stage exists (or in the production build).
Size (rough): Aux ≈ 3 days.

## 5. Website parity (Main)
The same request flow on the coach page and in the coach workspace on the website.

## 6. Acceptance (Paul, on the phone — the spec's phase 4 test)
1. A test coach sets hours; Paul (player account) requests a slot → the coach sees it under Requests.
2. The coach accepts → Paul sees the lesson in My lessons; the coach's calendar shows it; a second request for the same
   time is refused.
3. Decline and withdraw each tell the other side; an unanswered request expires after 48 h.

## 7. Decisions needed from Paul (before work starts)
1. Request model (recommended) or instant booking.
2. Expiry time (48 h proposed) and limits (3 pending / 1 per coach per day).
3. Whether a group lesson can be requested by a single player (proposed: private only at launch).
4. Order relative to other public-launch items (LAUNCH-094 §1).
