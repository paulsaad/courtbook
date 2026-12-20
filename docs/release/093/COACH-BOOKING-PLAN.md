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
| Limits | at most 3 pending requests per player overall (Paul, 20 Dec); rate limit as chat (`slow_down`) |
| RPCs | `coach_free_times(coach, from, days)` (server-computed, same as the profile's 7-day list, extended to 14); `request_lesson(...)`; `withdraw_lesson_request(id)`; `decide_lesson_request(id, accept, reason, rev)` with a row lock on the coach and the exclusion re-check; `my_lesson_requests()` for both sides |
| Expiry | the existing tick (as hold expiry) closes pending requests at 24 h or start time (Paul, 20 Dec; §7) |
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
3. Decline and withdraw each tell the other side; an unanswered request expires after 24 h, or at the start time if that is sooner.

## 7. Decisions (Paul, 20 Dec): PROVISIONAL, for development on the isolated branch; final product approval before integration
| # | Decision | Effect on §3–§6 |
|---|---|---|
| 1 | Request-based booking with coach acceptance | as §2 |
| 2 | A request expires **24 h** after it is sent or at the requested start, **whichever is first** | replaces the 48 h above; `expires_at = least(created_at + 24 h, starts_at)` stored on the row |
| 3 | At most **3 pending requests per player across all coaches** | the "1 per coach per day" limit is dropped |
| 4 | **No group lessons** in the first implementation | `request_lesson` refuses a group offering (`group_not_requestable`) |
| 5 | Acceptance **atomically prevents overlapping confirmed lessons** | the lessons exclusion `lessons_no_overlap` (0159) is the guard; see §8 |
| 6 | Players can **withdraw** pending requests | `withdraw_lesson_request` |
| 7 | **No online payment** | the lesson's participant row is created unpaid (`paid_usd 0`), as a coach-made lesson; nothing in the app charges |
Still open: order relative to other public-launch items (LAUNCH-094 §1).

## 8. Server contract v2 for Main (matches the app branch `aux/096-coach-requests` `ff15f2f5`)
Proposal only; the migration, names and tests are Main's. The app depends only on the function names, arguments,
result columns and refusal codes below (mobile-stage-compat checks the names once the stage exists).

**Table** `lesson_requests` (RLS on; no direct grants; read only through `my_lesson_requests`):
`id uuid pk, coach_id → coaches (cascade), player_id → profiles (cascade), offering_id → coach_offerings,
starts_at timestamptz, minutes int, place_club_id → clubs null, note text ≤ 300, token uuid,
status ∈ {pending, accepted, declined, withdrawn, expired}, decline_reason text ≤ 120, lesson_id → lessons null,
rev int, created_at, expires_at = least(created_at + 24 h, starts_at), decided_at`.
- `unique (player_id, token)`: the same token is the same request (a retry after a lost answer).
- partial unique `(player_id, coach_id, starts_at) where status = 'pending'`: `request_duplicate`.
- The pending limit is counted under a per-player advisory lock (`pg_advisory_xact_lock(hashtext('lr:' || player))`), so
  two concurrent sends cannot both be the 3rd.

**Functions** (security definer, `search_path = public`, granted to `authenticated` only):
| Function | Result | Refusal codes (raised as the message) |
|---|---|---|
| `my_lesson_requests()` | rows: `id, role ('player'/'coach'), coach_id, coach_name, player_name, sport, minutes, price_usd, starts_at, place, note, status, decline_reason, lesson_id, rev, expires_at`; a pending row past `expires_at` is returned as `expired` | — |
| `request_lesson(p_coach, p_offering, p_start, p_place_club, p_note, p_token)` | request id (same id for the same token) | `coach_not_listed`, `own_coach`, `group_not_requestable`, `request_in_past`, `coach_time_taken` (outside the coach's free windows, or overlaps a scheduled lesson), `request_limit` (3 pending), `request_duplicate`, `bad_note`, `blocked`, `age_not_confirmed`, `rules_not_accepted`, `account_suspended`, `slow_down` |
| `withdraw_lesson_request(p_request)` | — | `not_found` (not the player's), `request_not_pending`, `request_expired` |
| `decide_lesson_request(p_request, p_accept, p_reason, p_rev)` | lesson id on accept, null on decline | `not_a_coach`, `not_found`, `stale_request` (rev), `request_not_pending`, `request_expired`, `lesson_overlap` |

**Accept, atomically** (one transaction, `decide_lesson_request`):
1. lock the request row `for update`; check coach, `rev`, `status = 'pending'`, `now() < expires_at`;
2. find or create the player's `coach_clients` row (`unique (coach_id, profile_id)`: `insert … on conflict do nothing`, then select);
3. insert the lesson (`kind 'individual'`, `capacity 1`, `source 'player'`, `status 'scheduled'`) and its participant
   (`price_usd` = the offering's price, `paid_usd 0`); `exclusion_violation` → `lesson_overlap`, and the whole
   transaction (request unchanged, still pending) rolls back;
4. set the request `accepted`, `lesson_id`, `decided_at`, `rev + 1`; notify the player.

Because the overlap is refused by the existing exclusion constraint at insert, two accepts for overlapping times (two
devices, or two players' requests for the same hour) cannot both succeed, whatever the timing; no app check is relied on.

**Expiry:** the existing tick sets `expired` where `status = 'pending' and expires_at <= now()`; until then reads and
decisions treat such a row as expired (so the tick's timing never matters).

**Tests Main's stage needs** (concurrency in SQL, as the booking suite): two accepts of overlapping requests in two
sessions → exactly one lesson; accept vs withdraw, accept vs expiry at the boundary; 4th concurrent send → one
`request_limit`; same token twice → one row; group offering refused; RLS: only the two parties see a request.
