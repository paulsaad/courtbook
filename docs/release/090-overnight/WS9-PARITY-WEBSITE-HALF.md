# WS9: website and mobile parity, the website's half (16 Dec)

**Joint work.** The mobile half is Aux's `docs/release/090-round2/WS4-parity.md` (branch `aux/090-round2`). Main's answers were posted to Aux on #486 (comment 7756495942). This file records the comparison and its verdicts.

| Area | Website | Mobile (Aux C1/C2/C5, WS4/WS5) | Verdict |
|---|---|---|---|
| Who sees the club workspace | members via `my_clubs`; the platform admin gets the 0.8.0 desk frame (Calendar, Payments, Settings) | members only via `my_clubs` (`ClubEntry`); none for the admin | **Same rule.** The website admin frame is D-A1. #500 fixed the website bar listing member-only sections. |
| Section rights | `can()`: overview/calendar/bookings/customers/money = 1; reports/team/setup = 2; online payments = 3 | `offers(rank, …)`, the same ranks (C1: no screen below the server's rank) | **Same.** |
| Booking, cancel, move, shorten, reschedule | server functions only | the same functions | **Same** (one implementation). |
| Money (owed, paid, drawer, report) | server (`booking_money`, `club_money_day`, `club_period_*`); `money()` formats cents | the same functions | **Same.** |
| Business date | `todayIn(club.timezone)`, `dayBounds`; server `now()` | Asia/Beirut formatting; Aux's check: 0 mismatches for 2026–2028 under 12 device time zones | **Same.** Main's `tz_ws6`: 110/110 at 10 instants. The payments month on the website used UTC (fixed, optional commit 981c2542). |
| DST repeated 23:00 (F-C5-1 / F-R2-DST-1) | `DayCalendar` draws by wall minute, so the two 23:00 hours share rows | the same | **Same defect on both.** Only for clubs open past midnight with a late price; next occurrence 30 Oct 2027. Paul decides A (server closes at the first 23:00) or B (the desk draws a 25-hour day). |
| `clubLocalToUtc` depends on the device time zone (F-C5-2) | `src/lib/time.ts`; the website runs it on the server (UTC) and in the browser (the user's zone) | `mobile/shared` copy | **Same code, same exposure** (the fall-back night only). Aux's device-independent version is proposed as optional for the next release; the two copies must change together. |
| Duplicate reservation token in flight (F-C3-1) | the website never sends one token twice at once (one request per submission; double taps guarded) | the same | **Server behaviour, both clients safe.** Main's chaos profile confirms: never two bookings; sometimes `slot_taken` instead of the replay. Optional: an advisory lock on the token. |
| Links between app and site | `websiteFor` targets `setup`/`settings`/`team`/`money`: all open for managers and owners; a receptionist now gets the role message (#500 + overnight) | links shown to managers and owners only | **Consistent.** |
| Map | courts page "Near me": distance only, no map; clubs without a point have no distance | Map mode (#502 draws Lebanon by default) | **No website defect.** The demo club needs a point (WS7 proposal). |
| Error wording when a read fails | `loaded()`: the error page, never "empty"; workspace pages show "Couldn't load …" | F-C6-1 fixed in #502 ("You're offline", "Couldn't open …", Try again) | **Aligned in intent;** the exact wording differs by platform. |
| Status labels (arrived, no-show, cancelled, being paid) | `DayCalendar` / `ReceptionPanels` | the desk's own components | Compared in Aux's WS4; no rule difference reported. |

**Release blockers from parity:** none found. The two shared items (the DST repeated hour, and the device-zone dependence) need Paul's decision and affect a night 10 months away.
