# Club owner on the phone: mobile vs website (Aux, 14 Dec night; revision 3, 15 Dec)

**Revision 3 (15 Dec, WS7):** agreed final matrix with Main's #481 (`4e2ebc6d`).
- The website gained staff notes, shortening, the end-of-day staff close (read only) and the player's side of desk proposals.
- These were tested across platforms with Main's own code: `e2e/club090/cross-platform.mjs`, 20/20.
- Website-only gap left: staff *propose* / withdraw a new time (the website's desk moves directly). Not needed on the phone side.
- Receptionist: single closures and reopening (rank 1); weekly closures stay manager and up (rank 2).
- Reopening never frees a booking, never removes another closure and never changes money: reopen 36/36, XP17.
- No phone capability changed in this revision.

**Revision 2 (Paul's decisions of 14 Dec):** reopening a court (G1) goes into the next candidate; receptionists may close and reopen courts within their club (F1, resolved by aligning the phone with the website and the database). Weekly closures stay manager and up, as `staff_block_series` requires. Branch `aux/090-final-prep`. Evidence: `reopen-adversarial.mjs` **33 of 33** (3 caught by its control), owner journey **34 of 34**, club journeys **210**, revocation **11**, money adversarial **9 of 9**, all with 0144 applied last as in the release order.

The comparison was made against the actual code, not earlier reports:
- **Mobile:** `mobile/app/desk/**`, with every server call in `mobile/lib/desk/source.ts`.
- **Website:** `src/app/staff/[slug]/**` on #467, unchanged in #472 for staff pages.

It was tested on the local database with Main's 0.9.0 drafts (schema `ae0d9b04`), in two ways:
- the existing club journeys (210, P12);
- the new owner journey `mobile/e2e/club090/owner-remote.mjs` (A, B, D: **33 of 33**).

The revocation journey (E) gives 11 of 11.

**Legend:**
1. full on mobile
2. partial
3. website only
4. missing on both
5. restricted on purpose by an agreed decision

## Answer

**Yes.** A club owner can run the day from the phone without a computer. That covers:
- the calendar;
- walk-ins;
- finding, moving, shortening and cancelling bookings;
- arrivals and no-shows;
- payments and corrections;
- the drawer and daily closing;
- closing courts and **reopening them** (added tonight on `aux/090-overnight`; P12 lacks it);
- hours, special dates and recurring closures;
- staff;
- several clubs.

Setup still needs the website: prices, club details, photos and logo, and coaches. So does cancelling a booking after check-in (Paul's decision E3).

## Matrix

| Capability | Class | Mobile route / call | Notes |
|---|---|---|---|
| **Overview** | | | |
| Club dashboard | 1 | `desk/(ws)/overview` · `club_overview` | money part is manager and up (O1/O2) |
| Current availability, occupied and closed courts | 1 | overview "Courts now" · `club_courts_free_now`; calendar | |
| Upcoming arrivals / today's bookings | 1 | overview "Arriving in the next hour"; calendar; list view | |
| Financial overview | 1 | overview money (manager+), `desk/money` (`club_money_day`) | |
| Daily closing status | 1 | `desk/staff-close` · `club_staff_close`, `club_staff_close_check` | |
| **Calendar and bookings** | | | |
| Full calendar, dates, courts | 1 | `desk/(ws)/calendar` (grid / courts / list, 7 days back, 60 ahead, sport and court filters) | |
| Walk-in reservation | 1 | `desk/walk-in` · `staff_book_req` (+ `desk_request_outcome`, `desk_withdraw_request`) | |
| Search bookings | 1 | `desk/(ws)/find` · `club_find_bookings`; customers `club_customers` | B1 |
| Reservation details | 1 | `desk/booking/[id]` (contacts, notes, ledger, attendance, history) | B2, B3 |
| Move / shorten | 1 | `move_booking_priced` (after `quote_move`), `shorten_booking`, reschedule proposals | B4–B6 |
| Cancel | 1 | `club_cancel_booking` | B8–B10 |
| Cancel **after check-in** | 5 / 2 | not offered (`lib/desk/cancelRule.ts`) | E3 (12 Dec): website only, `club_cancel_after_arrival` (manager+). The backend exists. Smallest change if wanted: one reason sheet on the booking screen |
| Arrivals, late arrival, no-show, undo | 1 | `mark_arrived`, `register_late_arrival`, `mark_no_show`, `undo_*` | |
| Bookings affected by changed hours | 1 | `desk/hours` dry run lists them (`club_bookings_outside_hours_list`) | |
| **Courts** | | | |
| Close a court for a period | 1 | `desk/close` · `staff_block` (reception, managers, owners: rank 1, as the database) | A2, A3, P2–P4 |
| Closure over a booking | 1 | refused by the database | A5 |
| **Reopen a closed court** | **1** | calendar: tap a closure (reception, managers, owners) · delete one `blocks` row | G1 corrected (`148be7d9`), widened to reception and hardened (`c47bc0e6`): an account that can no longer see the closure (removed from staff, another club, a player) is told "not allowed", never "already reopened". The call is the website's own (DayCalendar "Remove block"); no new contract. A8–A13, P2–P12, R1–R13 |
| Recurring closures | 1 | `desk/hours` · `staff_block_series`, `staff_end_block_series` (managers, owners: rank 2 in the database) | R9; one weekly date can be reopened singly by any staff (R10), as on the website |
| Opening hours, special dates | 1 | `desk/hours` · `club_set_hours` (dry run, then acknowledged count) | |
| Review prices | 1 | read-only in `desk/settings`; every booking quotes from the server | |
| Change prices | 5 | website `/staff/[slug]/settings` · `set_club_base_prices` | D6: edits stay on the website |
| Several courts | 1 | | |
| **Money** | | | |
| Record payments | 1 | booking screen · `record_reception_payment` | lost answer proved safe (P-series) |
| Payment history | 1 | `club_booking_ledger`, `club_money_day` | |
| Correct / void a payment | 1 | `void_reception_payment` | |
| Outstanding balances | 2 | per booking and per day (`club_money_day`) | The website's club-wide `club_balances` list is not on the phone. Later |
| Own drawer: open, close | 1 | `open_cash_session`, `close_cash_session` | |
| Close **another person's** drawer, open drawers list | 3 | website `club_open_drawers`, `owner_close_cash_session` | Later (small: two existing calls) |
| Owner entries (refund handed back, waiver, adjustment) | 3 | website `owner_money_entry` | Later |
| Reports, history | 1 | `desk/reports` · `club_usage_report`, `club_period_report`, `club_period_totals` | manager window 93 days (D-M1) |
| **Administration** | | | |
| Staff, roles, removal | 1 | `desk/team` · invitations, `club_set_role`, `club_remove_member` | revocation E: 11/11 |
| Coaches (approve a coach at the club) | 3 | website `club_coach_requests`, `decide_coach_club` | Later |
| Club settings, contact, venue | 5 | website | D6 |
| Logos and photos | 3 | website upload route | Native upload is out of scope (photos paused) |
| Several clubs, switching | 1 | `desk/index` picker · `my_clubs` | D1–D6 |

## Gaps

| # | Gap | Backend exists | Operational limit | Security | Correction | Pilot |
|---|---|---|---|---|---|---|
| G1 | Reopen a closed court | yes: blocks delete, RLS `is_staff_of` | **yes**: an owner who closed a court remotely could not reopen it | none new: same call as the website, offered to fewer people (managers, owners); a refused delete is read back as "forbidden" | **done** on `aux/090-overnight` (calendar tap → confirm → remove → re-read), with 6 unit tests and A8–A13 | **essential**; proposed for the next candidate after review |
| G2 | Cancel after check-in | yes: `club_cancel_after_arrival` | rare: the guest is at the club | reason code, manager+ | a reason sheet on the booking screen | later (E3 placed it on the website) |
| G3 | Owner closes a drawer left open | yes | end of day only | owner only | an open-drawers list on the money screen | later |
| G4 | Club-wide balances, owner money entries | yes | occasional | owner | a money screen section | later |
| G5 | Prices, settings, coaches, logo | yes (website) | setup, not daily | — | — | website by decision (D6) |

## F1 resolved (Paul, 14 Dec)

| Where | Close one court / reopen | Weekly closures |
|---|---|---|
| Database | any staff of the club (`staff_block` `is_staff_of`; `blocks: staff delete`) | rank 2 (`staff_block_series`, `staff_end_block_series`) |
| Website | every staff member | manager and up |
| Phone (`aux/090-final-prep`) | **reception, manager, owner** (`lib/desk/access.ts` `close_court: 1`) | manager and up (`settings_edit`) |

No backend change was needed or made. The server stays authoritative; the phone only stops hiding what the database allows.

## Small-phone usability (WS5)

Reviewed on the 414 × 896 renders and at large text: every essential daily operation is reachable in at most three taps from the workspace overview. One weakness found and recorded, not changed: a closure is reopened by tapping the closed stretch in the calendar grid. A one-slot (30-minute) closure is a 40 × 120 pt target (44 pt rows less 4 pt margins; columns at least 128 pt), slightly under Apple's 44 pt guidance and above WCAG 2.5.8's 24 px; a two-hour closure is 172 pt tall. Booking cells have the same geometry. It is usable but not discoverable: the first-day guide (`docs/pilot/CLUB-OWNER-GUIDE-090.md`) says where it is. A "Closures" list on the close screen would be the smallest improvement; it is not needed for the pilot.
