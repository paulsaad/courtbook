# 0.9.0 qualification map: booking safety (WS6) and club workspace (WS7) → evidence (Aux, 12 Dec)

Each row names the suites that prove the requirement, and the device rows that complete it. Results of the run on p8:
`CANDIDATE-090-P8.md`.

**Layers:**
- **DB**: Main's and Aux's database suites (club090 matrix, core `run.sh`), with planted-defect controls proving each check can fail;
- **APP**: jest;
- **J**: journeys on a real local database (player `e2e/journeys`, club `e2e/club090`);
- **DEV**: physical-device rows (`DEVICE-ACCEPTANCE-090.md`, the 0.8.0 register).

## WS6: booking safety and recovery (player)

| Requirement | DB | APP | J | DEV |
|---|---|---|---|---|
| Double tap books once | core `run.sh` (reserve idempotency, one token per attempt), `payment_idem` | `reserve`, `reserveButton` | booking-edges | 0.8.0 1.2 **PASS** |
| Two people, one slot | exclusion constraint; core races; `contention` (N = 2/5/10, invariants after every round), `matrix_races` | — | booking-edges | 0.8.0 2.1–2.2 **PASS** |
| Expired quote / changed price | core (0129/0130 price acceptance), `adversarial_inputs` (client prices refused) | `priceAcceptance`, `bookingPriceChanged`, `noZeroPrice` | availability | 1.5 **BLOCKED** on 0.8.0 (staff sign-in); 0.9.0 F-rows |
| Lost server answer | core reserve replay with the same token | `reserve` (one token across retries), `recoveryFailClosed`, `unverifiedRecovery` | booking-lifecycle | 8.1–8.2 **INCONCLUSIVE**; needs a forced lost answer |
| App killed during a reservation | core (held reservation expiry) | `pendingReservation` (durable record, recovery on next launch) | booking-lifecycle | O-rows; C8 8.x |
| Pending reservation recovered | — | `pendingReservation`, `reservation` | booking-lifecycle | O-rows |
| Cancellation and released time | core cancel suites; `aux_cancel_adversarial` X4/X5; `cancel_cause` | `cancel`, `cancelUntilStart`, `cancellationText` | bookings | 0.8.0 4.1/4.2 **PASS** |
| Stale responses | keyed queries | `dateRollover` R8 (old day's late answer), `lateWriteAfterSwitch`, courts keyed by date | — | D1–D4 |
| Account switching | RLS; `db_enforcement` (127 functions × 3 outsiders) | `accountIsolation`, `deskIsolation`, `lateWriteAfterSwitch` | — | 0.8.0 3.x **PASS** |
| Offline recovery | — | `offlineInitialLoad`, `offlineFirstLoadBooking`, `OfflineBanner`; map H5/H6 | messaging-offline | 0.8.0 8.3 **PASS**; O-rows |

## WS7: club workspace (every role)

Roles: owner, manager, receptionist (cashier), coach, removed or demoted staff, a player, an outsider.

| Workflow | DB (incl. races and controls) | J (club) | DEV |
|---|---|---|---|
| Calendar, walk-ins | `desk`, `reception`, `matrix_races`, `contention`; `decisions` D1 | club journeys (calendar, walk-in) | B-rows |
| Arrivals and late arrival | `late_arrival`, `reception` (X5b check-in vs cancel), `decisions` E3 | club journeys | B-rows |
| Cash drawer (open, close, reconcile) | `reconcile`, `money_races`, `decisions` (`nodrawerlock` control), `staff_close` | club journeys | F-rows |
| Payment history and voids | `money_examples` (hand-worked figures), `desk_history`, `money_visibility`, `money_window_time` (93 club days) | club journeys | F-rows |
| Refunds | `decisions` E2 (owner only), `aux_cancel_adversarial` X7 (`norefundreplay`, `norefundsum` controls), `conservation` (ledger conservation, many seeds, both refund rules) | — | F-rows |
| Reports | `finance_report` (figures worked by hand), `finance_examples` | club journeys | F-rows |
| Customer records | `customers`, `customers_equivalence` (faster path = reviewed answers), `privacy`, `privacy_races`, `portal` (P2: search stores nothing) | — | S-rows |
| Opening hours and closures | `desk`, `hours_races`, `overview_hours`, `staff_close` | club journeys | B-rows |
| Staff and permission changes | `team`, `perm_races`, `access_matrix`, `db_enforcement`, `gate_audit`, `aux_cancel_adversarial` X6 (manager removed mid-request) | club journeys | S-rows |
| Setup and first owner | `setup_boundaries`, `setup_races`, `setup_stress`, `first_owner`, `onboarding` | — | — |
| Interruption | `migration_interrupt` (each migration applied one by one, interrupted and resumed), client-side request ids on every write (replay = the first answer) | — | O-rows |
| Concurrency | `contention`, `matrix_races`, `money_races`, `hours_races`, `perm_races`, `setup_races`, `privacy_races` | — | — |
| Unauthorized access | `access_matrix`, `db_enforcement` (anon, player, another club's staff), `audit`, `gate_audit` | `deskAccess` (APP) | S-rows |
| Late responses | request numbering on the website (`useAccessGuard`); the app's desk queries keyed by club and day | `deskIsolation`, `dateRolloverDesk` | — |

**Planted-defect controls:** Main's `controls/run.sh` (each control proves it applied, then the named checks fail), plus
the six controls of `aux_cancel_adversarial`. Results in the p8 report.
