# WS5 — The repeated hour on the night Beirut's clocks go back (16 Dec, round 2)

## Correction to round 1
In round 1 (F-C5-1) I wrote that "the server would accept bookings in the extra hour that the desk does not show". I based that on `club_open_range` alone, and **for Cedars as configured it is wrong**. Tested on a real database today:
- **The rules:** the server's opening range does run to the second 23:00. But Cedars' price rules end at 23:00, so nothing in the repeated hour can be quoted (`no_price_rule`), and walk-ins are refused (`no_price_rule` / `outside_opening_hours`).
- **Player slots:** they end at the first 23:00.
- **Conclusion:** at Cedars today, the desk does show every interval a customer can book. That protection is incidental, because it comes from the price rules, not from a rule about the clock change.

## The real defect: F-R2-DST-1 (medium; mobile desk, and the website likely too)
**Which clubs:** any club open **past 23:59**, such as 24:00, which is common for padel, with a price rule into the late evening.

**What the server allows on that night:** **both** 23:00–24:00 hours are bookable, quoted and confirmed (the test sets the closing time and adds a 23:00–24:00 price rule in a scratch copy only).

**What the desk does:**
- It positions bookings by wall-clock minute (`courtDay` → `minutesInZone`).
- The two hours fall on the same minutes 1380–1440, so one booking is drawn on top of the other and is effectively hidden.
- A 22:30–(second) 23:00 booking, 90 real minutes, is drawn as 30.

This was proven with the app's real `serverSource.day` → `courtDay` on server data (`localdbDstRepeatedHour.test.ts`). The result is identical with the phone set to New York, so it does not depend on the device's time zone.

**Not affected:**
- Cancellation deadlines are worked out from instants (`start_at - make_interval(hours)`), so they are correct.
- `club_money_day` lists both bookings, with the right price and the right amount owed.
- The day's `available_min` is 1080, which is the real 18 hours.

**F-R2-DST-2 (low, server report):** `club_usage_report` hour buckets put one repeated hour under "22" and the other under "23". The two bookings show as 60 booked minutes by the hour, but 120 for the day.

**Transition dates (from zdump with the system tzdata, and Node ICU 78.3 with tz 2026e):**
- The clocks go back at 21:00Z, when 23:59:59 EEST becomes 23:00 EET, on Saturday 24 Oct 2026, 30 Oct 2027 and 28 Oct 2028.
- The spring change is at 22:00Z on 28 Mar 2026, 27 Mar 2027 and 25 Mar 2028, when 00:00–00:59 local time does not exist.
- No current club opens before 07:00, so the spring change affects nothing today.

## Options for the closing time at 23:00 on the autumn night (Paul decides; I chose nothing)
| | A: close at the FIRST 23:00 | B: close at the SECOND 23:00 |
|---|---|---|
| Meaning | The club closes when the clock first reads 23:00, when staff leave | The club stays open through the repeated hour |
| Hours that day | 16 | 17 |
| Server change | `club_open_range` / `club_day_range` / the slot generators resolve the closing wall time to its **first** instant (Main) | none |
| Mobile desk | already ends at the first 23:00 | must draw a 25-hour day (elapsed-time grid, wall labels 23:00, 23:30, 23:00, 23:30) |
| Website calendar | check needed (Main) | the same change as mobile |
| Customers | never see "23:00" twice | see two "23:00" slots, which can confuse |
| Tests | `POLICY A` expectations (one `test.failing` until the server is changed) | `POLICY B` expectations (two `test.failing` until the desk is changed) |

**Independent of the choice:** for clubs open past 23:59, the repeated hour lies inside opening hours under either option, so the desk must draw it correctly. That is F-R2-DST-1, and the test labelled "REQUIRED under either policy" covers it. Your direction ("the calendar must represent every interval the server permits") points to fixing the desk in both cases.

## Shared helper (F-C5-2)
- **Proposal:** `mobile/__tests__/fixtures/proposed/clubLocalToUtc.ts`. It uses PostgreSQL's rule, with offsets from Intl, so it does not depend on the device.
- **Test:** `localdbProposedTime.test.ts` checked it against PostgreSQL on 52,608 date and time pairs (every 30 minutes of 2026–2028, plus 24:00), under six phone time zones (Beirut, New York, Santiago, Kiritimati, UTC, London).
- **Results:**

  | | Mismatches |
  |---|---|
  | Proposed helper | **0** |
  | Current helper, with the phone in Beirut, Kiritimati, UTC or London | 6 (the nonexistent spring 00:00 and 00:30) |
  | Current helper, with the phone in New York or Santiago | 12 (those 6, plus the repeated autumn hour) |

- **Next step:** it goes to Main, because `mobile/shared` must equal `src/lib`.

## Not changed overnight
There is no app change and no server change: both depend on your decision, and Main owns the server and shared code. The repeated-hour defect cannot occur before 30 Oct 2027, and only at a club open past 23:59.
