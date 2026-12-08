# MatchSlot 0.9.0: professional club management, preparation (Main, 8 Dec)

**Separate from 0.8.0.**
- Branch `club/090-prep` is based on `club/reception-reporting` (#366), which also carries the roles prototype.
- No migration, deployment or merge.
- Nothing here changes the 0.8.0 candidate.

| # | Document | Brief item |
|---|---|---|
| 01 | `01-INVENTORY.md`: 23 areas classified (complete / incomplete / prototype / designed / missing) with files, routes, functions, tests | B1 |
| 02 | `02-SPEC.md`: three roles, daily tasks, interfaces, confirmations, recovery, permissions summary, visual and usability standards | B2, B11 |
| 03 | `03-RECEPTION-CALENDAR.md`: audit of the existing calendar, eight improvements R1–R8 with tests | B3 |
| 04 | `prototypes/owner-dashboard.html` + `-desktop/-tablet/-mobile.png`; finance logic `src/lib/club/financeReport.ts` (22 tests, #366) | B4 |
| 05 | `05-LEDGER.md`: append-only ledger prototype, coverage of every requested case, four tests to add | B5 |
| 06 | `06-ROLES.md`: object-level matrix, verification map to prototype test ids, sequence C0–C4, open policies | B6 |
| 07 | `07-ANALYTICS.md`: metric definitions, "not available" vs zero, query design, synthetic example | B7 |
| 08 | `08-NATIVE-CONTRACT.md`: one app with club mode, existing vs new interfaces | B8 |
| 09 | `09-SYNC.md`: database-authoritative sync, desk hint channel, test plan | B9 |
| 10 | `10-ONBOARDING.md`: flow and first-pilot-club checklist | B10 |
| 11 | `11-INTERVIEW.md`: 20 questions for owner and receptionist | B12 |
| 12 | `12-ROADMAP.md`: stages S1–S6, classes, dependencies, decisions | B13 |

**Prototype screens** (synthetic data, approved logo file used as is):
- `prototypes/reception-day-{desktop,tablet,mobile}.png`;
- `prototypes/owner-dashboard-{desktop,tablet,mobile}.png`.
