# MatchSlot 0.9.0 (Track B): native club workspace (Aux, 9–10 Dec)

**Status:** branch `club/090-native` (draft PR #401). Not part of 0.8.0 or candidate 8. Nothing is merged, built, deployed or activated.

**Contract.** The app now calls Main's authoritative 0.9.0 contract, `docs/club/090/CONTRACTS.md` on `club/090-portal` (#397, drafts 0140–0142 at `35a83fb3`), and the 0.8.0 desk functions the website calls. The names and answers I had proposed on 9 Dec (`my_club_memberships`, `desk_find_bookings`, `club_dashboard`, the 5-argument payment, an aggregated `club_money_day`) are **withdrawn**: each had an equivalent in Main's contract. No new backend function is requested except one (§4).

## 1. Screens and what each runs on

| Area | Screen | Functions | State |
|---|---|---|---|
| Entry, club choice | `app/desk/index.tsx` | `my_clubs` | Real (drafts). `[]` for a player and for an admin |
| Overview | `(ws)/overview.tsx` | `club_overview` (counts, occupancy, open now, money by role); `club_courts_free_now`, `desk_bookings` | Real. Money only when the server sends it (`not_permitted` for reception) |
| Calendar | `(ws)/calendar.tsx` | `desk_bookings`, `blocks` | Real (unchanged) |
| New booking | `walk-in.tsx` | `booking_quote`, `club_recent_guests`, `staff_book_req`, `desk_request_outcome`, `desk_withdraw_request` | Real (unchanged) |
| Booking detail | `booking/[id].tsx` | `club_booking_contacts`, `desk_payment_states`, `quote_move` → `move_booking_priced`, `club_cancel_booking`, `mark_no_show` | Real; "Record a payment" opens Money on the booking's club day |
| Find | `(ws)/find.tsx` | `desk_bookings` + `club_booking_contacts` (next 7 days, the website's matcher); `club_customers` | Real |
| Money | `money.tsx` | `club_money_day` (rows per booking), `my_cash_session`, `open_cash_session`, `close_cash_session`, `record_reception_payment` (4 arguments), `club_period_report` (one club day, manager+) | Real (drafts). Safety: §2 |
| Reports | `reports.tsx` | `club_usage_report`; `club_period_report` (per day) | Real (drafts), manager and up |
| Team | `team.tsx` | `club_staff_list` + `club_staff`, `club_invitations_list`, `create_club_invitation`, `confirm_club_invitation`, `revoke_club_invitation`, `club_set_role`, `club_remove_member` | Real (drafts) |
| Join a team | `join.tsx` | `accept_club_invitation` | Real (drafts). Paste the link; access only after the club confirms |
| Close a court, settings | `close.tsx`, `settings.tsx` | `staff_block`; `clubs`, `courts` | Unchanged |

What each role is **offered** (`lib/desk/access.ts`) is the website's `can()` table: reception 1 (desk, payments), manager 2 (+ money totals, reports, closures, settings, team), owner 3. The server decides again on every call; a manager's money window is the server's setting (D-M1), and the app asks only for what that window allows.

## 2. Money: a lost answer can never become a second payment (review BLOCKER, fixed)

**Was:** `money.tsx` kept the request id in a React ref. If the payment committed and the answer was lost, closing the screen or restarting the app lost the id; the next attempt made a new id and the database recorded the money twice. The integration journey reproduces it: **P4-CONTROL** records the same payment twice with the old behaviour.

**Now** (`lib/desk/payments.ts`, Main's app rules 1–4):
1. The request id is made **once, when the payment sheet opens**.
2. Before the first send it is written to **secure storage** with its booking, amount and method, scoped to **account + club** (no name, phone or other personal data).
3. A lost or unreadable answer leaves it **pending**. The booking is then **locked**: no other payment (other amount or method) can start until the pending one is checked. "Check it" re-sends **the same id and the same details**; the database answers "already recorded" (replayed) or records it now — once.
4. It is cleared only on a decision the app can read: recorded, or a refusal the database checks **after** looking the id up (`more_than_owed`, `paid_online`, `no_open_session`, `bad_amount`, `bad_method`). `forbidden` / `not_found` prove nothing after an earlier attempt, so they keep it pending.
5. A further (partial) payment is a new request with a new id.
6. Another account on the phone never sees or resends it; the same account gets it back after signing in again. It has no expiry, because the database's idempotency has none.
7. Every figure afterwards is re-read from `club_money_day`; nothing is computed on the phone.

**Answer parsing (SHOULD-FIX, fixed):** `record_reception_payment` is `RETURNS TABLE`, so PostgREST answers an **array of one row**. The app accepts the array (and the contract sample's object), checks `entry_id`, `outstanding_cents`, `replayed`, and treats anything else as uncertain. Proved against the real API (P9).

**Report columns:** Money and Reports show Main's R3 columns separately (earned, cash, card, online, still owed, reserved for later, waived, refunds, adjustments). **The app never adds rows together.** The website's reports page sums the per-day rows into a total footer; the native app does not, and shows each day as it came (request to Main, §4).

## 3. Evidence

| Check | Result |
|---|---|
| `e2e/club090/run.sh` — the app's own `serverSource` and `payments.ts` against Main's drafts 0140–0142 (`35a83fb3`) + fixture on the local disposable API, real JWT sign-ins (owner, manager, reception, player, admin) | **61/61** (incl. P4-CONTROL) |
| `__tests__/deskPayments.test.ts` | 26/26: lost after commit, lost before arrival, app killed (stored id reused by a new sheet), navigation away, changed details blocked, partial payments, simultaneous taps, account switch, access lost, write-before-send, stored fields, answer shapes |
| `__tests__/desk.test.ts`, `deskAccess.test.tsx` | 49/49: role table, `my_clubs` mapping, exact call arguments for every 0.9.0 function, version-1 answers only, sample server rules; payment pending outlives sign-out for its own account only |
| Full mobile jest on the branch | 2725 pass; 2 fail = `privacyManifest` (the older base artifact on this branch; passes on the integration tree) |
| Rendered (web export, sample club, A17 412×915 and iPhone 11 414×896) | 30 screens × 2 sizes, 0 page errors; 9 deep links (incl. `/desk/team`) land on the entry; `screens/` |

The 61 journeys: memberships per role (owner of two clubs, manager also owner elsewhere, admin `[]`); overview money by role; usage (`range_too_long` at 94 days); period (owner 7 days, manager refused 7 days, allowed 2); customers; money rows; drawer open/twice/close with note rule and server difference; payments P0–P12 (no drawer, committed-then-lost, blocked change, restart replay, lost-before, partial then `more_than_owed`, 8 simultaneous sends = 1 row, another account's resend `request_conflict`, array answer, another club's booking `forbidden`, role removed after a lost answer stays pending and replays once restored, re-read after paying); team T1–T12 (invite, single use, masked contact, confirm, role change, manager limits, remove, revoke).

**Also found:** the B9 sign-out test in `deskAccess.test.tsx` passed without proving anything — secure storage is a no-op under jest, so "walk-ins forgotten" was checked on an empty store. It now uses an in-memory store, and passes.

## 4. Requests to Main
- **Period totals.** One server total per period for `club_period_report` (a total row, or `club_period_totals(p_club, p_from, p_to)`), so the app can show period money without adding rows. Until then the app shows per-day rows only.
- **Invitation link in the app (later).** The link format `/club-invite#<token>` is kept; opening it straight into the app needs associated-domain / app-link configuration (not changed here). Until then the invitee pastes the link on Join.

## 5. Decisions (still pending Paul; unchanged by this work)
The reviewer's product decisions and Main's D-M1 (manager money window), D-R1 (role rules), D-A1 (admin change path), RM6/RM7 (what a cancellation or no-show owes) stay open. The app reads each from the server, so none needs an app change.

## 6. Remaining club work
Public club page improvements; notifications and realtime races with the desk; push-disabled behaviour; accessibility pass on the new screens (TalkBack, VoiceOver); performance on a long day list; Arabic and right-to-left; physical-device pass.
