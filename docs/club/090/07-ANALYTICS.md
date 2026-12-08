# Club analytics: metric definitions, data sources, query design (B7, 8 Dec)

**Principles:**
- Only data MatchSlot already holds for running bookings. No tracking, no page views, no device data, no new personal data.
- Analytics are computed per club, from `bookings`, `courts`, `blocks`, club hours and `price_rules`.

**Unavailable ≠ zero.** Every metric returns `null` with a reason when its denominator is missing or zero:
- the court was closed;
- the club was not yet on MatchSlot;
- no desk money is recorded (RM0).

The screen then shows "not available", never 0.

## Definitions (club-local days and hours, `clubs.timezone`)

| Metric | Definition | Numerator | Denominator | Unavailable when |
|---|---|---|---|---|
| Open court-hours | Σ over active courts of open time in the period, minus blocked time (blocks and closures) | — | — | the court was inactive or the club closed all day |
| **Occupancy** | played court-hours ÷ open court-hours | Σ duration of bookings with status `confirmed`/`completed` whose time has passed (no-shows **excluded**: the court was not used) | open court-hours | open court-hours = 0 |
| **Booked occupancy** | booked court-hours ÷ open court-hours | Σ duration of bookings not cancelled (includes no-shows and future) | same | same |
| Occupancy by day / hour / court / sport | the same, grouped by local date, local hour (a 90-min booking from 17:30 counts 30 min in 17 and 60 in 18), court, or the court's sport | | | |
| **Booking demand** | bookings created per local day, by lead time (same day, 1–2 days, 3–7, 8+) | `bookings.created_at` | — | — |
| **Cancellation rate** | cancelled ÷ bookings that reached their start or were cancelled, by who cancelled (player, club) and by notice (before / inside the cutoff) | status `cancelled` | all bookings starting in the period | no bookings |
| **No-show rate** | `no_show` ÷ bookings that reached their start time and were not cancelled | | | no such bookings |
| **Average realized court revenue per played hour** | Σ agreed price of played bookings ÷ played hours | price at booking or after an agreed move (0130/0127 snapshot) | played hours | played hours = 0 |
| Peak / off-peak utilisation | occupancy in the hours the club marks as peak (the price-rule bands with the highest price) vs the rest | | | no price bands |
| Repeat bookers (privacy-preserving) | share of this club's bookings in the period made by accounts or desk guests with ≥ 1 earlier booking **at this club** in the previous 90 days; counts only, never a list of people | | | < 20 bookings in the period (suppressed to avoid identifying people) |

**Revenue vs money.** "Realized revenue" is earned on the day played at the agreed price. Money received is the ledger's (`05-LEDGER.md`) and is never inferred from bookings.

## Query design

- One SQL function per screen, staff-scoped with `club_can(club, 'reports')`. It reads with `security definer` and returns aggregates only.
- **Open time** from `generate_series` over local days × active courts × the club's hours, minus `blocks` (`tstzrange` intersection). The same range types as the exclusion constraint; no row per slot is stored.
- **Bookings** filtered on `club_id` and `tstzrange(start_at, end_at) && period`, using the existing GiST index on court × time.
- **Hour split** with `generate_series(date_trunc('hour', start), end, '1 hour')` per booking, clipped to the booking: exact minutes per hour.
- **Cost**: a month for a 6-court club is about 6 × 30 × 16 = 2,880 open court-hours and a few thousand bookings, so computed on request in milliseconds. A daily materialised summary (`club_day_stats`) is needed only past about 100 clubs × 12 months of history. It is refreshed by the existing maintenance schedule.
- **Time zone**: every grouping uses `(start_at at time zone club.timezone)`. Tests at both DST changes and at local midnight, as in the ledger (F16).

## Synthetic example (6 courts, 07:00–23:00, one week; illustrative numbers)

| Court | Open h | Blocked h | Played h | No-show h | Occupancy | Revenue | Per played hour |
|---|---|---|---|---|---|---|---|
| Padel 1 | 112 | 6 | 77 | 2 | 72.6% | $3,080.00 | $40.00 |
| Padel 3 | 112 | 32 (repairs) | 49 | 0 | 61.3% | $1,960.00 | $40.00 |
| Squash | 112 | 0 | 30 | 0 | 26.8% | $900.00 | $30.00 |
| Tennis 2 (inactive this week) | — | — | — | — | **not available** (inactive) | — | — |

Padel 1's occupancy = 77 ÷ (112 − 6) = 72.6%. The no-show hours are excluded from played hours and reported separately.

## Not proposed

- per-player behaviour profiles;
- marketing segments;
- device or location analytics;
- cross-club comparisons shown to clubs (other clubs' data is never exposed).
