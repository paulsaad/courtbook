# Club management: website vs mobile app (WS26, Main, 14 Dec)

**For review after Aux finishes his current assignment. Nothing in Aux's branches was changed.**

## What this compares, and how

- **Website:** `prep/090-final-4` `b23ca75e` (staff workspace `/staff/[slug]/…`, `ClubSettings`, `/api/club-media`).
- **App:** Aux's latest candidate `cand/090-app-p12` `65d06c92` (code `fa0759b7`), read with `git show` only: `mobile/app/desk/**` and `mobile/lib/**`.
- **Method:** every database function each side actually calls (`rpc("…")`), every direct table write, and each screen's own wording. This was checked in the code itself, not in earlier reports.
- **Backend:** schema `ae0d9b0491245be5e59a8613edd449c6` is the same for both sides. Every function below exists there, with its role checks in the database.

**Key:** **Full** = same operations as the website · **Partial** = some are missing · **Missing** = none on mobile · **Mobile only** = the app has it, the website does not.

## 1. Function-by-function

| Area | Website | App (p12) | Mobile status | What is missing on mobile |
|---|---|---|---|---|
| Club overview / statistics | `/overview`: `club_overview`, `club_courts_free_now`, recent activity, money today | `desk/(ws)/overview`: `club_overview`, `club_courts_free_now`, money and reports links (usage in `desk/reports`, readiness in set-up) | **Full** | — |
| Booking calendar (day, courts, week, list) | `DayCalendar`: `desk_bookings`, `desk_marks`, `desk_day_version`, week and list views, print | `desk/(ws)/calendar`: `desk_bookings`, `desk_marks`, `desk_day_version` | **Full** for daily use | Print the day (website only; it needs a printer) |
| Create a reservation (walk-in / phone) | `staff_book_req` | `desk/walk-in`: `staff_book_req` (request id, lost-answer safe) | **Full** | — |
| Modify a reservation (move, change court) | `quote_move`, `move_booking_priced` | `quote_move`, `move_booking_priced` | **Full** | — |
| Shorten a booking | **not on the website** | `shorten_booking` | **Mobile only** | (website gap, §3) |
| Propose a new time to the player | **not on the website** | `propose_reschedule`, `withdraw_reschedule`, `desk_reschedule_proposals` | **Mobile only** | (website gap, §3) |
| Cancel a reservation | `club_cancel_booking` (club-caused or not), `club_cancel_after_arrival` | `club_cancel_booking` | **Partial** | Cancel **after** the player arrived (`club_cancel_after_arrival`, with its reason codes) |
| Booking notes (staff-only) | **not on the website** | `add_booking_note`, `booking_notes_list`, `withdraw_booking_note` | **Mobile only** | (website gap, §3) |
| Block courts (maintenance, private use) | `staff_block`, `staff_block_series`, `staff_end_block_series` | the same three | **Full** | — |
| Opening hours and exceptional closures | `/hours`: `club_set_hours`, `club_hours_week`, `club_date_exceptions`, outside-hours list | `desk/hours`: the same functions | **Full** | — |
| Court pricing | `ClubSettings`: `set_club_base_prices`, `price_rules` insert/update/delete (RLS, rank ≥ manager) | read only; screen says *"Courts and prices: on the website for now"* | **Missing** | Edit base prices and price rules |
| Courts (add, rename, deactivate, order) | `ClubSettings`: `courts` insert/update (RLS, rank ≥ manager) | read only | **Missing** | Court management |
| Reception: arrivals, no-shows, late arrival | `mark_arrived`, `undo_arrived`, `mark_no_show`, `undo_no_show` | the same, plus `register_late_arrival`, `club_booking_attendance` | **Full** (+ late arrival on mobile only) | — |
| Customers | `/customers`: `club_customers`, `club_customer_bookings`, `club_remove_guest_details` | `desk/(ws)/find`: `club_customers`, `club_customer_bookings`, `club_recent_guests` | **Partial** | Remove a guest's details (privacy erasure, `club_remove_guest_details`) |
| Booking search | `club_find_bookings` | `club_find_bookings` | **Full** | — |
| Record payment / void | `record_reception_payment`, `void_reception_payment`, `club_booking_ledger` | the same | **Full** | — |
| Owner money entries (waive, adjust, refund handed back) | `owner_money_entry` | none | **Missing** | All owner entries |
| Cash drawer: open / close own | `open_cash_session`, `close_cash_session`, `my_cash_session` | `desk/close`: the same | **Full** | — |
| Drawers left open by others; owner closes them | `club_open_drawers`, `owner_close_cash_session` | none | **Missing** | See and close another member's drawer |
| End-of-day staff close (0147) | **not on the website** | `desk/staff-close`: `club_staff_close`, `club_staff_close_check` | **Mobile only** | (website gap, §3) |
| Reports | `/reports`: `club_period_report`, `club_period_totals`, `club_usage_report`, **CSV download** | `desk/reports`: the same three reads | **Partial** | CSV export (a file download; arguably a computer task) |
| Staff management and roles | `/team`: invitations (create, revoke, confirm), `club_set_role`, `club_remove_member`, `club_staff_list` | `desk/team` + `desk/join`: the same functions | **Full** | — |
| Coach management (accept or decline coach requests) | `ClubSettings` / settings page: `club_coach_requests`, `decide_coach_club` | none | **Missing** | Coach requests |
| Club settings: name, contact, venue, address, payment mode | `update_club_settings`, `set_club_contact`, `set_club_venue`, `set_club_payment_mode` | read only (`desk/settings`) | **Missing** | Settings editing |
| Photos and logo | `/api/club-media` (upload, remove, reorder, captions) | display only | **Missing** | Upload and manage; also a backend limitation (§2) |
| Several clubs | `ClubSwitcher` (logos), `my_clubs` | `desk/index`: `my_clubs` picker | **Full** | — |
| Onboarding / readiness | `/setup`: `club_onboarding_status`, readiness | `club_onboarding_status`, `club_readiness` | **Full** (read) | — |

## 2. Backend limitations

1. **Photos and logos.**
   - `/api/club-media` accepts only the website's session cookie (`createClient()` from `@/lib/supabase/server`). An app request with a Bearer access token is not accepted.
   - The image work (resizing, WebP, provenance) runs only in that route, with the service role.
   - **For mobile parity:** the route must accept a Bearer token the same way `/api/player-photo` does (`photoCaller`: cookie for the website, Bearer for the app). This is a website API change and needs its own review.
   - Not needed while the pilot is managed from a computer.
2. **Everything else: no backend limitation.**
   - Courts, prices, settings, coach requests, owner money entries, open drawers and guest-detail removal are ordinary database functions, or tables under row-level security.
   - The app's signed-in session can already call them, and the same role rules apply in the database (rank ≥ manager for courts and prices, owner for owner money entries).
   - Mobile parity there is **app work only**: no migration and no change to the authorization model.

## 3. The other direction: website gaps (0.9.0 features the app has)

0.9.0 drafts **0145** (booking notes), **0147** (staff close), **0148** (shorten) and **0149** (reschedule proposals), plus late arrival and attendance (**0146**), were built for the app's reception and are not on the website. A manager on a computer cannot:
- shorten a booking;
- propose a new time;
- write a staff note;
- do the end-of-day staff close.

This is in line with the 0.9.0 plan (the app is the reception tool), but it should be a conscious decision.

## 4. Assessment and recommendation

**What a club owner can do from the app today, without a computer:**
- run the day: calendar, walk-ins, move, cancel, closures, hours and exceptions;
- reception: arrivals, no-shows, late arrival;
- find customers and bookings;
- take and void payments; open and close their own drawer;
- see reports;
- manage staff;
- switch clubs.

**What still needs the website:**
- courts and prices;
- club settings;
- photos and logo;
- coach requests;
- owner money entries (waive, adjust, refund handed back);
- closing another member's drawer;
- removing a guest's details;
- cancelling after arrival;
- CSV export.

**Proposed order for near-complete parity** (after 0.9.0 is frozen; each is app work on existing, already-qualified functions unless marked):

1. Owner money entries, and seeing and closing open drawers. This is daily money control: the owner needs it away from the desk.
2. Cancel after arrival (with reason codes) and remove a guest's details (privacy requests).
3. Coach requests.
4. Courts and prices (editing). This carries the most risk: a wrong price reaches players at once, so it needs the same confirmation screens as the website.
5. Club settings.
6. Photos and logo. This needs the Bearer change to `/api/club-media` (website API, reviewed separately).
7. CSV export can stay on the website.

**Not proposed for 0.9.0.** Paul's freeze target and "avoid nonessential development" stand. This report is input for the next planning round with Aux. Authorization and role boundaries stay exactly as they are; every mobile addition calls the same database functions under the same rank checks.
