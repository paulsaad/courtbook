# 0.9.0 club release roadmap (B13, 8 Dec)

**Precondition:** 0.8.0 stable on staging and accepted by Paul. Nothing below enters 0.8.0.

**Classes:**
- **E**: launch-essential for the first real club;
- **C**: commercially important;
- **F**: future enhancement.

| Stage | Content | Class | Depends on | Decisions needed | Exit test |
|---|---|---|---|---|---|
| **S1. Club operations and reception** | global Find (R1); live desk hint (R2); check-in (R4); per-weekday hours; recurring blocks and holiday closures (R6, R7); day-grid keyboard (R8) | R1, R2, weekday hours: **E**; R4, R6, R7: **C**; R8: **F** | 0.8.0 live | weekday hours model; check-in wanted? (interview Q13–17) | desk regression suites unchanged; new suites per item; one evening on staging with two desks |
| **S2. Staff roles and permissions** | C0–C4 (`06-ROLES.md`): ranks, `club_can`, courts and prices by RPC, invitations, removal, access log, transfer, admin recovery | C0–C2: **E** (before a second staff member at a real club); C3: **C** | S1 (desk RPCs settled) | O-R1–O-R4; D1–D6 (recommended answers in ARCHITECTURE) | prototype tests ported (130 + 23 races + controls) + cross-club additions |
| **S3. Financial recording and reporting** | reception ledger, drawer, daily close (`05-LEDGER.md`) | **E only if RM0 = yes**; otherwise **F** | S2 (attribution by rank) | RM0–RM10 | prototype F-tests + T1–T4 + conservation over 20 seeds |
| **S4. Owner dashboard and analytics** | dashboard (prototype), reports (CSV/PDF), metrics (`07-ANALYTICS.md`) | today and daily close: **C**; trends and heat map: **F** | S3 for money panels; S2 for owner rank | which panels for managers (O-R2) | figures reconcile with the ledger (C3) and the bookings; "not available" vs 0 tests; DST |
| **S5. Native club mode** | memberships, mode switch, Today, Find, walk-in, move, cancel, block, check-in, drawer (`08-NATIVE-CONTRACT.md`) | receptionist screens: **C**; owner screens: **F** | S1–S2 (S3 for money) | one app with modes (confirmed direction); store review text for staff features | Aux's journeys against the same functions; no business logic in the app |
| **S6. Real-world club acceptance** | the first pilot club onboarded (`10-ONBOARDING.md`), one week of real operation | **E** | S1, S2 (+ S3 if RM0 = yes) | go/no-go after week 1 | exit criteria in `10-ONBOARDING.md` §8 |

**Critical path for the first real club:**

S1 (Find, live hint, weekday hours) → S2 (C0–C2) → [S3 if RM0 = yes] → S6.

S4 and S5 follow and are not required for the first club.

**Not in the first club release unless the interview asks for it:**
- online court payments;
- memberships or packages;
- coach scheduling for clubs;
- loyalty;
- marketing messages;
- multi-currency (US dollars and Lebanese lira);
- per-court facilities.

## Remaining product decisions (Paul)

1. **RM0:** does the pilot club record money in MatchSlot? (interview Q11)
2. **RM1–RM10**, if RM0 = yes.
3. **O-R1–O-R4** (roles).
4. **D1–D6** (ARCHITECTURE; recommendations given).
5. Weekday hours and holiday model.
6. **Onboarding:** admin-created and admin-published for the pilot (proposed), with self-service later.
7. **Club mode in the app:** player mode by default after a restart (proposed).
8. **Analytics:** suppress repeat-booker share under 20 bookings (proposed).
