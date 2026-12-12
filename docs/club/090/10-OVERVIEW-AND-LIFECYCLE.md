# MatchSlot 0.9.0 club workspace: overview calculations, reception calendar, booking lifecycle (Main, 10 Dec night)

DRAFT. Nothing here is applied anywhere. Sources: drafts 0140–0143 on `club/090-portal`. Every rule below is the
database's: the website and the app only show it. Rules that Paul has not approved are listed as proposals at the end
and are **not implemented**.

## 1. Overview: what each figure means and where it comes from (`club_overview`, `club_usage_report`)

Definitions used below:
- **Day** = the club's local date (`clubs.timezone`, Asia/Beirut).
- **Open hours** = that day's intervals (`club_open_hours`): the date's own hours if it has any (none = closed), else
  the weekday's schedule, else the club's single pair.
- **The day** = 00:00 to 24:00 local (`club_day_range`).

| Figure | Exactly | Source |
|---|---|---|
| `courts_active` | active courts of the club | `courts.active` |
| `closed_now` | active courts under a block at this moment | `blocks.period @> now()` |
| `occupied_now` | active courts, not closed, with a confirmed booking at this moment | `bookings` (confirmed) |
| `free_now` | `courts_active − closed_now − occupied_now` | derived |
| `is_open_now` | the day is today and now is inside one of today's open hours (false all day on a closed date) | `club_open_hours` |
| `hours_today` | the day's open hours in order, `[{open, close}]` (`24:00` for midnight); `[]` on a closed date. Added in WS10 (additive); `open_time`/`close_time` stay the club's single pair for older clients | `club_open_hours` |
| `today.confirmed` | bookings of **the day** that are confirmed or no-show, including bookings kept outside newly changed hours | `bookings.start_at` in the day |
| `today.walk_ins` / `today.app` | the same, by source (`staff` / `app`) | `bookings.source` |
| `today.being_paid` | bookings of the day still pending (an online payment in progress) | `bookings.status = 'pending'` |
| `today.cancelled`, `today.no_shows`, `today.still_to_come` | by status; still to come = confirmed and starting after now | `bookings` |
| `closures_today` | blocks of the club's courts that overlap today's open hours | `blocks` |
| `upcoming_7d` | confirmed bookings starting in the next 7 × 24 h | `bookings` |
| `occupancy_today.available_min` | Σ over active courts of (open-hours minutes − blocked minutes inside them) | `club_court_days` |
| `occupancy_today.booked_min` | Σ minutes of confirmed or no-show bookings inside the open hours | `club_court_days` |
| `occupancy_today.ratio` | `booked_min / available_min`, 4 decimals; `null` when nothing was available (a closed day) | derived |
| `recent[≤12]` | bookings made or cancelled in the last 48 h, newest first | `bookings.created_at` / `cancelled_at` |
| `money` (manager+) | cash and card = the day's ledger payments minus voids, by method; refunded = refund entries; outstanding today = still owed on bookings of the day that have ended | `club_ledger`, `booking_money` |

The usage report uses the same `club_court_days` rows: days, courts, sports, and hours (each clock hour of the open
hours; an hour with no open minutes is not listed).

**Finding O1 (fixed in this change).** Before the fix the reports read only the club's single open/close pair, so:
- a closed holiday counted as a full open day (6,600 available minutes at Cedars, occupancy 0.49 instead of none);
- the gap of a split day counted as available (6,720 instead of 5,460 minutes);
- the 14:00 hour of a 07–13 / 16–23 day showed 420 available minutes.

`overview_hours.sh` covers this: 9 of 9 checks, 4 FAILED before the fix. Booking counts now read the whole day, so
bookings kept outside new hours (D-H2) are never dropped from them (O3).

## 2. Reception calendar: what exists, and where it is proved

| Capability | Status | Proved by |
|---|---|---|
| Day view, all courts; week view; list; "now" | website (`/staff/[slug]`, `view=grid|week|list|now`); native day view (#401) | browser journeys, `DayCalendar.*.test.tsx`, Aux journeys 93/93 |
| Opening hours: weekly schedule, several intervals a day, date closures and special days, closed periods shaded | 0143 + `/staff/[slug]/hours`; the calendar reads `club_hours_on` | `desk.sh` 29, `hours_races.sh` 13, `overview_hours.sh` 9 |
| Grid sizes (the club's slot length; durations that are multiples of it) | 0.8.0 `slot_minutes`, `assert_valid_court_slot` | 0.8.0 suites |
| Walk-ins (name, optional phone) with a request id (lost answer safe) | 0128 `staff_book_req`, `desk_request_outcome` | walk-in request tests; `perm_races.sh` |
| Phone reservations | as walk-ins (`source = staff`), name and phone kept | same |
| Customer details (club's own customers only; phones visible to every desk role: D-P1) | `club_customers`, `club_booking_contacts` | `access_matrix.sh` 450 |
| Amendments (move court/time, the price follows the move, stale screens refused) | 0099 `move_booking_priced` | `booking_races` S5, S10, S11; `hours_races.sh` (moves) |
| Cancellations by the club (owed back per the cut-off: RM6) | `club_cancel_booking` | `cancel_cause.sh` 14 |
| Closures (single blocks; recurring series, all or nothing) | `staff_block`, 0143 `staff_block_series` | `desk.sh`, `hours_races.sh` |
| Holds vs confirmed (an online payment in progress shows "being paid", never as free) | 0.8.0 statuses | 0.8.0 suites |
| Check-in, no-show, undo (24 h: D-N1) | 0143 | `desk.sh`, `perm_races.sh` |
| Live updates (the desk re-reads only when something changed) | 0143 `desk_day_version` | Aux journeys K-series |
| Phone, tablet, desktop layouts | website responsive; native club workspace | screenshots (portal.sh) |

## 3. Booking lifecycle at the desk

```
reserved (app: confirmed, or pending while paying) / walk-in or phone (confirmed, source staff)
   → moved (court/time; price follows; stale screen refused)
   → arrived (on the day; undo)              → played (ended, confirmed)
   → no-show (on/after the day; undo ≤ 24 h) → owes the court price (RM7)
   → cancelled by the player / by the club   → owes per the cut-off (RM6), the desk may waive (owner)
money at any point: payments (cash/card, idempotent), voids (own, 24 h, open drawer), refunds and adjustments (owner)
every change: the booking's own row + club_access_log / club_ledger (append-only) — history and audit
```

Guests are walk-ins or phone bookings with a name (no account).

## 4. Proposals (NOT implemented: each needs Paul's decision)

| # | Proposal | Why | Smallest safe form |
|---|---|---|---|
| P-L1 | **Reschedule proposal**: the desk proposes a new time; the player accepts in the app, or the booking stays as it is | Clubs move players by phone today; a proposal leaves a record and needs no call | a `booking_proposals` row (booking, new court/time, price, expires); acceptance runs the same move as `move_booking_priced`, under the same locks; never moves without the player's tap |
| P-L2 | **Partial cancellation** (shorten a 2-hour booking to 1 hour) | Groups leave early | a move to the shorter period (already priced by `quote_move`); needs RM6's rule for the cancelled part |
| P-L3 | **Staff notes on a booking** (free text, desk-only, audited) | "Paid half by phone" and similar | a `booking_notes` table (append-only, author, time), never shown to the player; rank ≥ receptionist |
| P-L4 | **Per-staff daily close report** | The owner sees who took what | the ledger already records `recorded_by` and each drawer's person: `finance_examples.sh` prints it; a page is a UI decision |
