# First real club: owner checklist, existing bookings, dependencies (13 Dec, Main)

**No real club account is created and no fixture is loaded by this document.** Paul's own admin procedure, click by
click, is `docs/club/090/ONBOARDING-FIRST-LEBANESE-CLUB.md`. This page is the **club owner's** side, plus what is still
undecided.

## 1. Checklist for the club owner (plain language, one page)

**Before the setup meeting:**
- [ ] A signed pilot letter with MatchSlot (who you are, which club, dates).
- [ ] Your e-mail and the e-mails of your managers and receptionists. Each person makes a MatchSlot account with that
      e-mail (free; 18+).
- [ ] Club details: name, address, map link, phone, opening hours, closed days in the next month.
- [ ] Your courts: name, sport, surface; booking lengths you allow (60, 90 or 120 min).
- [ ] Prices: by court, weekday and time of day.
- [ ] Your cancellation rule (e.g. free until 6 hours before).
- [ ] Your logo and 3–6 photos of the courts (phone photos are fine).
- [ ] Your **paper book or WhatsApp list of bookings already made** for the coming weeks.

**At the setup meeting (with MatchSlot, about 1 hour):**
1. MatchSlot creates the club, still **hidden from players**, and makes you its owner.
2. Together: courts, hours, prices, cancellation rule, logo and photos.
3. You invite your managers and receptionists. Managers set prices and staff; receptionists run the desk.
4. **Your existing bookings are entered** (section 2) while the club is still hidden.
5. A test day: a receptionist books a walk-in, records a payment, opens and closes the cash drawer.
6. MatchSlot approves the club and publishes it. From then on players can book.

**Every day (receptionist):**
- Open the drawer in the morning (starting cash).
- Enter phone and walk-in bookings at once.
- Mark arrivals and no-shows.
- Record each payment (cash or card) on the booking.
- Close the drawer at night (count, difference shown).

**Every week (owner or manager):** check the money report and the drawers; correct prices or hours.

**If something goes wrong:**
- Two bookings for the same court and time **cannot exist**: the system refuses the second.
- If a screen shows an error, write down the time and what you did, and call MatchSlot support.

## 2. Entering existing bookings without double booking

The database refuses any overlap on the same court (exclusion constraint). The risk is not two overlapping bookings,
but **a player booking online a slot that the paper book already promised**. Procedure:
1. The club stays **unpublished** until step 4. Players cannot see it, so they cannot book it (0148 publication guard).
2. A receptionist enters every booking from the paper book for the booking window (e.g. the next 14 days) as walk-ins:
   name, phone, court, time. Regular weekly customers: one booking per week in the window (there is no recurring
   booking feature; a manager can block a series of times as a reservation with `block_series`, but a block is not a
   customer booking).
3. Reconcile: print or show the desk's day view for each day, and the owner ticks it against the paper book. Any
   refusal ("slot taken") means a double booking **already existed on paper**: the owner resolves it with the customers.
4. Publish. From now on the desk enters phone bookings at once; the paper book stops.
5. Bookings beyond the window: entered as the window moves (weekly), until the window covers them.

## 3. Operational dependencies and open decisions

| Item | Status | Owner |
|---|---|---|
| Production at 0.9.0 (48 steps) and the production website | not started | Paul authorizes, Main runs (`PRODUCTION-PATH-FINAL-13DEC.md`) |
| Fresh verified live backup | missing | Paul |
| Legal pages final (operator, address, walk-in notice L-2) | draft | Paul, counsel |
| Support e-mail answered; escalation phone | to confirm | Paul |
| Staff training (1 hour, desk guide) | guide exists (`club incident guide`, desk guide drafts) | Paul with the club |
| Pilot price for the club (MatchSlot fee) | **undecided** | Paul |
| Online payments | off (pay at the club) | — |
| Coach listing at the club | depends on C-1/C-3 decision (coach audit) | Paul |
| Club offboarding (leave the pilot) | `CLUB-DEPARTURE-PROPOSAL.md`: close club (manager), data kept per retention; export of their bookings and money reports via CSV | decision on retention period pending |
| Customer records of walk-ins | 0.9.0 customers page; removal on request (0146) | privacy text L-2 |
