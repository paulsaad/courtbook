# Accessibility and responsive layout (campaign WS11)

**The journey.** `supabase/tests/web_e2e/a11y_responsive.mjs` is one of the browser journeys, run in CI. It opens 15 main pages in Chrome, against the real website and database, at three widths: phone 390, tablet 820, desktop 1280. The pages:

| Who | Pages |
|---|---|
| Public | home, Courts, a club, club info, sign-in, privacy |
| Player | My MatchSlot, a booking, Find a game, profile, notifications |
| Desk | calendar, payments |
| Admin | clubs, a club |

For every page and width it checks:
- **axe-core** (WCAG 2.0/2.1, A and AA rules): no critical or serious violation;
- nothing wider than the screen;
- every button and link has a name;
- a screenshot (`A11Y_SHOTS`).

## Result

- **Before the fixes:** 24 serious violations (page × width) across 4 rules.
- **After:** **0 violations of any impact. 135/135.**
- **All browser journeys pass.** The controls (`WITH_CONTROL=1`) are still caught.

## What was fixed

| Rule (WCAG) | Where | Fix |
|---|---|---|
| Colour contrast, 1.4.3 | "Fictional demo club" badges: Courts, home, club header. Sand #8a6a1f on sand-soft is 4.4:1, below 4.5:1 for small text | New token `--color-sand-deep` #74571a (5.6:1), used for small text on sand-soft. Sand on white (5.05:1) is unchanged |
| ARIA allowed attributes, 4.1.2 | The "Find • Book • Play" slogan: `aria-label` on a plain span | The words are read from visually hidden text |
| Scrollable region focusable, 2.1.1 | Admin payments tables that scroll sideways on a phone | `tabIndex=0`, `role="region"` and a name, so the keyboard can scroll them |
| Label in name, 2.5.3 | Account menu: name "Account", visible "RP" | Name "Account, RP" |
| Label in name, 2.5.3 | Club settings day buttons: name "Monday", visible "Mo" | Name "Mo, Monday"; peaks "Mo, peak 1 on Monday" |
| Label in name, 2.5.3 | Desk calendar booking: name "who, court, time, …"; visible "who / time · desk" | **The desk's screen-reader label now follows what is on screen:** "who, time, desk booking, phone, court". Blocks: "reason, time, court, blocked". The desktop line shows "· desk booking" / "· app booking" in full. A space between name and time on screen |

**Tests updated** to the new labels:
- `DayCalendar.test.tsx`, `MapLinkNote.test.tsx`, `ClubSettingsSafety.test.tsx`, `desktopShell.test.tsx`, `visualDesignV1.test.tsx`;
- the `staff_calendar` journey.

vitest: 2,161 passed.

## Screenshots (`docs/a11y/screens/`, from the passing run)

| Page | Widths |
|---|---|
| home, Courts, a club, a booking | phone |
| desk calendar | phone, tablet, desktop |
| Courts, admin club | desktop |

All 45 (15 pages × 3 widths) are written by every run.

## Performance

Measured on the synthetic datasets in other workstreams:

| Workstream | Measurement |
|---|---|
| WS2, #339 `web-results.md` | The Courts list at 10, 50, 100 and 500 clubs, in Chrome. At 500 clubs the page HTML goes from 4,888 KB to 165 KB, and the database answer from 19 MB to 32 KB |
| WS5, #340 | The `stress` preset: 500 clubs, about 47,000 bookings, generated in about 3.5 minutes |
| WS9, #341 | Dumping and restoring the busy dataset: 0.2 s and 1.7 s |

## Not covered

- Screen-reader testing with a real screen reader (VoiceOver, TalkBack). axe finds about a third to a half of real problems. A short manual pass on a phone is worth doing before the pilot.
- The native app (Aux's).
