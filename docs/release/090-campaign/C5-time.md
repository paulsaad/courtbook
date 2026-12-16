# Campaign C5 — Lebanon dates, midnight, daylight saving, phones abroad (16 Dec)

**What it is:** `mobile/__tests__/localdbTime.test.ts`. It compares the app's own date helpers with PostgreSQL, which is the server's truth:
- from `shared/time.ts`: `dayBounds`, `nextDayStart`, `bookingDate`, `clubLocalToUtc`, `shiftDate`, `weekStart` and `todayIn`;
- from the desk: `atMinute`, `minuteOf` and `addDays`;
- from games: `localDate`.

**Period:** 2026–2028, which contains six Beirut clock changes. All six happen at local midnight.

**Phone time zones:** the comparison is re-run under 12 of them: Beirut, Stockholm, London, Santiago, Havana, New York, Pago Pago (UTC−11), Kiritimati (UTC+14), Lord Howe (30-minute DST), Tehran, Kolkata and UTC. Santiago and Havana also change their clocks at midnight. Results are in `C5-time-results.json`.

**What matches, under every phone time zone (0 mismatches):**
- **Day bounds:** 1,096 days. These equal the server's `club_day_range`. Spring days are 23 h long and autumn days 25 h.
- **Beirut date of an instant:** 105,217 instants, one every 15 minutes.
- **Calendar arithmetic:** ±1, +7 and −30 days, and the Monday of the week.
- **"Today in Beirut":** 2,192 day edges, with the clock frozen 1 ms before and exactly at each edge.
- **Local time to instant:** 52,608 date and time pairs, except the 6–12 ambiguous ones below.
- **`nextDayStart`:** never lands inside the previous day, and never skips a day.
- **Club hours on transition days:** always 07:00–23:00 on the wall clock.

**Nonexistent times.** On the three spring nights, 00:00 and 00:30 do not exist. They are listed, not compared. The app and the server map them to different instants, but no club opens before 07:00, so nothing is affected today.

**F-C5-1 (server and desk disagree on one night a year; next on 30 Oct 2027; decision needed).**
- *The night:* when the clocks go back at midnight, 23:00–23:59 happens twice.
- *Server:* takes the **second** 23:00 as Cedars' closing time. `club_open_range` then gives 24 Oct 2026 **17 hours** (04:00Z–21:00Z), so the server would accept a booking in the first 23:00–24:00 hour.
- *Desk:* `atMinute` takes the **first** 23:00, the same on every phone, so its calendar ends one real hour earlier.
- *Decision:* which 23:00 is "closing"? The natural reading is the first, when staff leave. That would be a server change for Main.
- *Not urgent:* the booking window is 14 days and the next such night is October 2027.

**F-C5-2 (shared helper depends on the phone's time zone on that same night; for Main, since `shared/` must equal the website's `src/lib`).**
- *What happens:* for 23:00 and 23:30 on the autumn night, `clubLocalToUtc` gives the server's answer on phones east of UTC, but the *first* occurrence on phones west of UTC (Santiago, Havana, New York, Pago Pago).
- *Where the app uses it:* only when posting a game at 23:00 or 23:30 on that night. The website uses it in its grids.
- *Fix (proposed, not made):* resolve ambiguous and nonexistent times from Intl offsets (device-independent) with PostgreSQL's rule: ambiguous takes the offset after the change, nonexistent takes the offset before it.
- *Why not now:* no OTA change, because it is shared code with the website and not urgent.

**Unchanged tonight:** no app code changed for C5.
