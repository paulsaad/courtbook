# Professional reception calendar: audit and proposed improvements (B3, 8 Dec)

The audit covers the existing calendar, `/staff/[slug]` → `src/app/staff/[slug]/DayCalendar.tsx`, on `int/080-q`, read in
the code and its tests. Its booking safety comes from the database, not the screen:
- the exclusion constraint on court × time;
- `staff_book_req` with a request id (0128);
- `move_booking_priced` with a quote;
- block/booking cross-checks.

**No second booking engine.** Every improvement below calls the existing functions, or one new *read* function.

## 1. What it does today (evidence: code and tests)

| Topic | State | Evidence |
|---|---|---|
| Today view | "Now" view: courts free now and until when, what starts later; the day grid; a list | `NowPanel`, `StaffView = "now" \| "grid" \| "week" \| "list"` |
| Week view | One court × 7 days on phones; an all-courts week (occupancy only, no names) on desktop | `WeekGrid`, `AllCourtsWeek`, `desk_occupancy` (0125) |
| Multiple courts / sports | Sport filter and court filter; court names stay visible (sticky) while scrolling sideways | `sport` param, I-2 tests |
| Availability | Free, booked, held (online payment in progress), blocked; past slots greyed | `DayCalendar.test.tsx` |
| Walk-in | Tap a free slot → sheet: name (recent-guest suggestions, keyboard ↑/↓/Enter), optional phone, length → Save. A lost answer is settled by request id, never booked twice | `DayCalendar.walkInRequest.test.tsx`, `DayCalendar.lostAnswer.test.tsx`, `desk__walkin_requests.sh` |
| Existing reservations | Booking sheet: name, phone (staff only), time, court, payment state; move, cancel, no-show | `BookingSheet` |
| Customer search | Name (2+ letters) or phone (3+ digits), **within the day on screen** | `findBooking.ts` |
| Moves | Court and time, with the price difference shown and agreed; a move over another booking is refused and the sheet stays open | `DayCalendar.moveConflict.test.tsx`, `staff_moves__run.sh` |
| Cancellation | Club cancellation with refund settlement; a cancelled list for the day | `DayCalendar.cancelled.test.tsx`, `m83__cancel.sh` |
| Temporary blocks / closures | A block of any whole number of slots; "close" a time range across courts with a reason | `blocks.sh`, `AddSheet` (`asBlock`), `CloseSheet` |
| Staff-created vs player reservations | Shown by type (`bookingType`) | — |
| Concurrent player reservations | A player's booking made while the desk is open appears at the next refresh. A desk save over it is refused by the database (`slot_taken`) and the desk sees why | `staff_day__realistic_day.sh`, races |
| Payment status | Paid online / pending / at the desk, per booking | `paymentsByBooking`, `desk_payment_states` |
| Responsive layout | Bottom sheet on phones, side panel on desktop; 360 px checks | `settings360.test.tsx` |
| Keyboard | Week grid arrows; suggestions ↑/↓/Enter/Esc; Enter never submits a half-filled form (`noEnterSubmit`) | `useWeekKeys`, I-2b tests |
| Freshness | Every 60 s while visible, and on return to the tab | lines 280–305 |

## 2. Unnecessary steps and gaps (largest first)

| # | Finding | Why it matters at 18:00 | Proposal | Evidence for the proposal |
|---|---|---|---|---|
| R1 | **Search finds only today's bookings.** "I booked for Thursday, can I move it?" means paging day by day | the most frequent phone call | A global "Find" bar: one new read function `desk_find_bookings(p_club, p_query, p_from, p_to)`: this club only, staff only, name or phone, ±30 days, at most 20 rows, no player data beyond what `club_booking_contacts` already gives the desk | `findBooking.ts` comment: "matches the bookings of the day that are already on screen" |
| R2 | **Up to 60 s stale.** A player's booking appears late; the desk offers a court that is gone and is refused | causes a refusal in front of the customer | Supabase Realtime on this club's `desk_occupancy` changes as a *hint* that triggers an immediate re-read (B9). The 60 s poll stays as the fallback. Correctness is unchanged | `setInterval(tick, 60_000)` |
| R3 | **No "to collect" view.** The desk cannot see at a glance who still owes for today | money is missed at the end of a busy evening | A right-now panel: free now, arriving next, to collect, needs attention (prototype). "To collect" needs the ledger (`05-LEDGER.md`); until then it shows only "pay at club" bookings | `prototypes/reception-day-desktop.png` |
| R4 | **No check-in state.** No-show is the only attendance action | the desk cannot tell "arrived" from "not yet" at 17:05 | `mark_arrived` (one column, staff only); no-show stays as is | — |
| R5 | **The week with names is per court only.** The all-courts week shows occupancy only (privacy choice) | planning the academy's week | Keep. Add "jump to day" from any all-courts cell (it already links, `cellHref`) | `AllCourtsWeek` doc comment |
| R6 | **No recurring blocks** (weekly academy, league nights) | re-entered every week | A recurring block definition that **materialises** ordinary blocks for N weeks through `staff_block`, so the database checks each one | `blocks.sh` 108 |
| R7 | **Closing the whole club for a holiday** is a range per day | holidays are frequent | `CloseSheet` across days, materialised as blocks; refuses over bookings and lists them | `reject_block_over_booking` |
| R8 | **Keyboard shortcuts on the day grid** | desktop desk speed | `N` new walk-in at the focused slot, `/` find, arrows between slots | the week grid already has `useWeekKeys` |

## 3. Regression tests to keep and add

**Keep (must stay green, unchanged):**
- all `DayCalendar*.test.tsx`;
- `desk__walkin_requests.sh`;
- `staff_moves__*`;
- `blocks.sh`;
- `staff_day__realistic_day.sh`;
- the booking races.

**Add with each change:**
- **R1:**
  - the query is club-scoped: staff at A searching for a B customer get 0 rows;
  - a non-staff caller is refused;
  - at most 20 rows;
  - phone digits match with spaces or `+`;
  - a cancelled booking is labelled cancelled.
- **R2:**
  - a booking made by a player during an open desk session appears within 3 s with Realtime on, and within 60 s with it off;
  - a desk save racing the player is refused `slot_taken` in both cases.
- **R4:**
  - `mark_arrived` only by staff of that club, only for today, idempotent;
  - a no-show after arrival is refused.
- **R6/R7:**
  - a materialised series that hits a booking stops at that booking and names it;
  - nothing is half-created.

## 4. Order

1. R1 and R2 first: largest effect, read-only, no money.
2. R3 after the ledger decision (RM0).
3. R4, R6 and R7 are small migrations, each on its own.
4. R8 is website-only.
