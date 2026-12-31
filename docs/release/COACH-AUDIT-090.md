# Coaching today: complete audit (13 Dec, Main; mobile columns to be confirmed by Aux)

Model in force since Paul's decision of 9 Nov (migration 0020): **coach discovery, not coach booking**:
1. A coach creates a profile.
2. The coach asks to be listed at clubs; the club's manager approves.
3. The coach publishes weekly availability per club.
4. Players find coaches and contact them on WhatsApp.

No coach reservations and no coaching payments (spec v0.1's coach booking and credits are **superseded**; not to be
reintroduced without approval).

## 1. The journeys, traced in code

### Coach (website only)

The app has no coach screens: the only writes are in `src/app/coach/CoachDashboard.tsx`, and `mobile/` contains no write
to `coaches`, `coach_clubs` or `availability_*`.

| Step | How | Status |
|---|---|---|
| Become a coach | Profile → "Coach" → `/coach`: insert into `coaches` (own row; refused while closure is requested and before age is confirmed: triggers `coaches_deletion_guard`, `coaches_age_check`) | implemented, staging |
| Profile: sports, levels, price, bio, WhatsApp | update own `coaches` row; sports checked against the catalogue (`sport_choice_guard`) | implemented |
| Pause | `coaches.active = false` (own) | implemented |
| Ask to be listed at clubs; withdraw | insert `coach_clubs` (status `pending`, own); delete own when pending, declined or removed | implemented |
| Several clubs | one `coach_clubs` row per club, availability per club | implemented |
| Weekly availability per club; exceptions (closed day, closed range, extra opening) | insert/delete own `availability_rules` (with `club_id`) and `availability_exceptions` | implemented |
| Removed by a club | manager's `decide_coach_club(…, false)` → `removed`; the coach may delete the row and ask again | implemented |

### Player

| Step | How | Status |
|---|---|---|
| From Home | website `HomeClient` link "Coaches" → `/coaches`; app Home row "Find a coach" → `/coaches` | implemented |
| From a club page | website `/club/<slug>/coaches` (`coaches_at_club`); app club screen | implemented |
| Directory (all clubs, by area) | `coaches_directory(governorate, district)`: only active coaches, approved at an **active and visible** club | implemented |
| Profile | `coach_card`: clubs listed only where visible to the viewer | implemented |
| Availability at a club | `coach_availability(coach, club, from, days ≤ 30)`: weekly minus closed exceptions plus extra openings, club local time | implemented |
| Contact | WhatsApp link built from `coaches.whatsapp` (website: coach page; app: `whatsappLink`) | implemented |
| No WhatsApp number | the coach page shows no contact button (to confirm visually in acceptance) | implemented, to accept |
| Signed out | every coach read requires sign-in (`auth.uid() is not null`; website redirects `/coaches` to `/login?next=/coaches`) | by design |

### Club

| Step | How | Status |
|---|---|---|
| Requests | `club_coach_requests(club)`: manager and up (0.8.0: staff; 0.9.0: rank 2) | implemented |
| Approve, decline, remove | `decide_coach_club` (0.9.0: `club_can(club, 2)`, so the closure/suspension bar applies) | implemented |
| Display | approved coaches on the club page | implemented |

## 2. Security review

| # | Question | Finding | Severity |
|---|---|---|---|
| — | Unapproved coaches | Not listed by any function. A pending/declined coach is readable only by themselves, admins and the club's managers | ok |
| — | Hidden clubs (unpublished, demo hidden, retired fixture) in listings | `coaches_directory`, `coach_card`, `coaches_at_club` all check club visibility | ok |
| **C-1** | **Suspended or closing coach** | **Still listed.** No coach read checks `account_suspensions` or `deletion_requested`. A closing coach disappears only when the data deletion step deletes the `coaches` row (`delete_account_data` (e)). A suspended coach stays listed, WhatsApp number included, for the whole suspension | **medium** (moderation: the admin's main tool does not hide the coach) |
| **C-2** | Direct table read | The `coaches` read policy lists any active coach approved at **any** club, visible or not. A signed-in user can read such a coach's row (including WhatsApp) with a direct table query, even when the only approving club is unpublished or a retired fixture. `coach_clubs` approved rows likewise show club ids | low (the coach chose to publish the number; only the hidden-club case is wrong) |
| **C-3** | Admin block | An admin "blocks" by setting `coaches.active = false`, but the coach's own update policy lets them set it back. **There is no admin block that holds** | **medium** |
| — | Unauthorized association changes | Only the coach creates `pending` requests and withdraws their own; only a manager decides (0.9.0 rank gate, barred while suspended or closing) | ok |
| — | Contact-data exposure | WhatsApp is published by the coach's choice to signed-in users only (column not granted to `anon`) | ok by design |
| — | Direct RPC | Every coach function is refused to `anon`; `decide_coach_club` uses `club_can` | ok |

**Proposed correction (not in 0.9.0's security set unless Paul approves; prepared as a separate small change):**
1. One helper `coach_listable(profile)` = active, not suspended, closure not requested, not admin-blocked. It is used
   by `coaches_at_club`, `coach_card`, `coaches_directory`, `coach_listed_at` and the `coaches` read policy (C-1).
2. The read policy also requires an approving club that is visible (C-2).
3. A column `coaches.blocked_at`, writable only by admins (trigger). While set, the coach cannot set `active` back (C-3).

Size: one draft file, about 60 lines and a test (estimate: half a day with tests). It changes the reviewed backend, so
it needs Paul's decision: (a) add to 0.9.0 before the freeze, or (b) pilot with coaches, an admin removal procedure
instead (ask each club manager to remove the coach), and fix in 0.9.1.

## 3. What is operational, implemented, missing

| | |
|---|---|
| **Operational** (deployed and accepted on a phone) | nothing in coaching has been accepted end to end on a device |
| **Implemented and on staging** | everything in §1 (database 0020–0023, 0116; website; app read-only screens) |
| **Missing** | coach editing in the app (website only today: acceptable if coaches are onboarded on the website); C-1 and C-3; a coach-facing "who viewed / contacted me" (not required) |
| **Production** | live is at 0093: coaching tables exist (0020–0023 are older), but the 0.8.0+ screens and the 0.9.0 rank gates are not there |

## 4. Acceptance scenario (synthetic only; no real accounts; needs a staging session)

Accounts: coach K (two clubs), coach L (no WhatsApp), player P, manager M1 of club A, manager M2 of club B, admin.
1. K signs in on the website → Profile → Coach → fills sports (padel), levels, price, bio, WhatsApp → saves.
   Expected: profile saved; K not yet listed anywhere.
2. K asks to be listed at A and B. M1 sees the request (club settings → Coaches) and approves. M2 declines.
   Expected: K appears on A's club page and in the directory under A only. Not under B.
3. K sets Mon 18–21 at A and an exception (next Monday closed). P opens K's profile → A.
   Expected: Monday shown closed, other Mondays 18–21, club local time.
4. P taps WhatsApp. Expected: WhatsApp opens with K's number (the app prefills a line naming the club; the website's text is to be checked in this step).
5. L (no WhatsApp) approved at A. Expected: L's page has no contact button and no broken link.
6. Signed out: open `/coaches`. Expected: the sign-in page; after sign-in, back to the directory.
7. Club A unpublished (admin). Expected: K's profile no longer lists A; the directory shows nothing for A.
8. M1 removes K. Expected: K gone from A at once (website and app after refresh). K can ask again.
9. (After C-1 if approved) admin suspends K. Expected: K disappears from every listing; lifting the suspension restores K.
10. (After C-3 if approved) admin blocks K; K tries to re-activate. Expected: refused.
11. On Android and iPhone: steps 2–5 and 8 seen in the app (Aux).

Pilot inclusion: **recommended only with C-1 and C-3 fixed**, or with the documented manual removal procedure if Paul
prefers not to change the backend before the freeze.
