# Native club mode: authoritative contract proposal for Aux (B8, 8 Dec)

**Direction:** one MatchSlot app with a player mode and a club mode, not a second app.

**Rule:** the app never re-implements booking, money or permission logic.
- Every decision is a database function, the same one the website calls.
- The app renders the answer and maps refusal codes to text.
- Shared pure logic (durations, money formatting, payment-page rule) lives in `shared/`, checked byte-for-byte by `check:shared`.

Status: **proposal**. Nothing is built for the app. It depends on the roles migrations C0–C2 (`06-ROLES.md`).

## 1. Mode and club selection

| Need | Interface | Exists? |
|---|---|---|
| Discover my clubs and my rank in each | `my_club_memberships()` → `[{club_id, slug, name, rank: owner\|manager\|receptionist, since}]` | **New** (the website reads `club_staff` directly, `src/app/staff/page.tsx`; the app must not) |
| Select a club | client state only; every call carries `p_club`, and the server re-checks the rank each time | pattern exists (every desk RPC takes `p_club`) |
| Switch player ↔ club mode | client only. Club mode is shown only when `my_club_memberships` is non-empty. Player mode stays the default after a restart **[POLICY: proposed]** | — |
| Role-specific navigation | from `rank`: receptionist {Today, Find, Drawer}; manager adds {Settings, Team (receptionists), Today's close}; owner adds {Dashboard, Money, Reports, Team} | — |
| Account switching | on sign-out or account change: clear the club selection, desk caches and guest names (the website does this: `purgeForeign`) | pattern exists on the website |

## 2. Club-mode operations

| Operation | Function (same as website) | Exists | Answer contract |
|---|---|---|---|
| Today / day calendar | `desk_bookings(p_club, p_from, p_to)`, `blocks` read, `club_booking_contacts(p_club, p_bookings)`, `desk_payment_states` | ✓ (0125) | rows; contacts only for this club's bookings |
| Free now | `club_courts_free_now` | ✓ | |
| Week, all courts | `desk_occupancy(p_club, p_from, p_to, p_courts)` | ✓ (no names, by design) | |
| Find a booking, any day | `desk_find_bookings(p_club, p_query, p_from, p_to)` | **New** (`03-RECEPTION-CALENDAR.md` R1) | ≤ 20 rows |
| Walk-in | `staff_book_req(… p_request)`; lost answer: `desk_request_outcome` / `desk_walk_in_landed`; withdraw: `desk_withdraw_request` | ✓ (0128) | `slot_taken`, `outside_opening_hours`, `bad_duration`, … (codes as on the website) |
| Recent guests | `club_recent_guests` | ✓ | name and phone only, never an account |
| Move | `quote_move` → `move_booking_priced` (agreed price) | ✓ | `not_confirmed` for a held booking |
| Cancel / no-show | `club_cancel_booking`, `mark_no_show` | ✓ | |
| Block / close | `staff_block` | ✓ | |
| Check in | `mark_arrived` | **New** (R4) | |
| Desk money, drawer | `record_reception_payment`, `void_…`, drawer open/close | **Prototype** (RM0) | |
| Dashboard, reports | `club_dashboard(p_club, p_from, p_to)`, `club_daily_report` | **New** / prototype (`financeReport.ts` logic) | integer cents; booked / played / received / refunded / settled separate |
| Staff and permissions | `club_staff_list`, invitations (C2) | partly ✓, C2 new | |

**Error codes.** One list, shared with the website, kept in `shared/clubErrors.ts`, so both show the same words.

## 3. Real-time updates (see `09-SYNC.md`)

- Realtime messages are a hint to re-read, never data used for a decision.
- The app subscribes to a club-scoped channel (`club:<id>:desk`). It carries only "something changed in this period" (no names, no phones), and is authorised by the same rank check.
- On a hint, re-read the visible period. With no hint for 60 s while visible, re-read. On reconnect, re-read. A write is never retried blindly: it is settled by its request id.

## 4. What the app must not do

- Compute availability, prices, refunds or balances itself.
- Cache another club's or another account's desk data after a switch.
- Offer club mode from a stale membership: membership is re-read at mode entry and on every refusal `not_staff`.
