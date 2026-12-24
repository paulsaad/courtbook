# Club management parity, app vs website (Aux, WS8, 24 Dec 2026)

Method: every database function the website's club pages call (`src/app/staff/**`, 75), compared with every one the
app's club workspace calls (`mobile/app/desk`, `components/desk`, `lib/desk`, 72). The comparison was made by name and
then checked in the app code, so a different name for the same job is not counted as a gap. **No new API is
proposed:** each gap below uses a function that already exists and that the website already calls. Main to confirm each
row before any app code is written.

## Paul's list, where the app stands
| Area | App today | Gap |
|---|---|---|
| Owner and manager permissions | Team: roles, make manager or reception, remove, invitations (desk/team) | none known |
| Staff access | Join by invitation link (desk/join); reception or manager role | none known |
| Court management | desk/courts | none known |
| Availability and pricing | desk/hours (week, special days, closures), desk/prices | none known |
| Walk-in bookings | desk/walk-in, calendar free cell → prefilled | the website's late-landed check (`desk_walk_in_landed`) after a lost answer; the app re-reads the day instead (G4) |
| Booking cancellations | booking detail: cancel with the club's rule (lib/desk/cancelRule) | cancel after arrival (`club_cancel_after_arrival`, 0142) (G1) |
| Financial corrections | money: record payment, drawer open/close, staff close | owner money entries/corrections (`owner_money_entry`, `owner_close_cash_session`, 0137); refunds due (`refunds_due`) (G2) |
| Cancelled bookings | the day list and Reports count cancelled; no list of them | the list (`desk_cancelled_bookings`, 0125) (G3) |
| Coach approval | desk/coaches (lib/desk/manage.ts) | none known; Main's 0173 `place_unavailable` words added (`32cc9484`) |
| Club setup and previews | Overview "Set up your club" checklist (lib/desk/setup.ts) | the public-page preview (`club_setup_preview`, 0138) (G5) |
| Club closure | close a court (desk/close), closures in hours | closing the club itself (`close_club`) is owner-only on the website. **Proposal: keep it website-only.** It is rare and irreversible (G6, Paul decides) |

## Gaps, smallest first (each uses an existing function; app work only)
| # | Function (website caller) | What the app would add | Size | Notes |
|---|---|---|---|---|
| G3 | `desk_cancelled_bookings` (bookings page) | Find → "Cancelled" list, read-only | S | the same rows as the website |
| G5 | `club_setup_preview` (setup/OwnerPublish) | Overview → "Preview your club page" | S | read-only |
| G1 | `club_cancel_after_arrival` (DayCalendar) | booking detail: "Cancel after arrival" with the reason | M | same money rules as the website; Main to confirm the refusal reasons |
| G4 | `desk_walk_in_landed` (walkInRequest.ts) | walk-in "not confirmed" → asks whether it landed, as the website does | S | removes one double-booking risk after a lost answer (the database still refuses a double booking) |
| G2 | `owner_money_entry`, `owner_close_cash_session`, `club_open_drawers`, `club_balances`, `refunds_due` (money pages) | Money → owner corrections (entry with reason), close another staff member's drawer, refunds due | L | money: needs Main's contract review and Paul's wording first |
| G6 | `close_club` | (proposal: none) | — | Paul decides |
| — | `payments_list`, `payments_summary` (payments page) | online payments list | — | online payments are off (no real payments yet): not needed now |
| — | `desk_occupancy`, `club_common_duration`, `desk_booking`, `staff_book` | — | — | the app has its own reads or calls with the same effect (calendar, durations, booking detail, walk-in); Main to confirm |

## Order proposed
G3 → G5 → G4 → G1 → G2, each on its own branch, after Main's row check. None of it is in builds 6/7 unless Paul asks.
