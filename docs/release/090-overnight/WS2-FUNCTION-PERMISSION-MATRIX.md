# WS2: club-management functionality and permission matrix (0.9.0, schema ae0d9b04), 16 Dec

**Where the evidence comes from.** Local, disposable databases and local builds only:
- **[P]** browser journeys `portal.mjs` (club090, run in `run_all.sh`);
- **[N]** `club_nav.mjs`;
- **[E]** `escalation_ws3.sql`;
- **[R]** `adversarial_rpc_ws3`, every callable function as six identities;
- **[T]** `adversarial_tables_ws3`;
- **[S]** sustained rounds;
- **[Z]** `tz_ws6`;
- **[M]** `map_ws7`;
- **[DB]** the existing club090 database suites named in the row.

Every operation goes through the same RPC from the website and the app (Aux's C1 for the app).

**Key:**
- ✔ allowed;
- — refused, or not offered;
- R refused with the role's message;
- N not found;
- (r) read only.

"Outsider" means another club's owner, or a player.

| Operation | Owner | Manager | Reception | Platform admin (not a member) | Outsider | DB effect, audit and money checked by |
|---|---|---|---|---|---|---|
| Overview (today, courts now, money card) | ✔ | ✔ | ✔ without money figures [P R1] | N on the website (D-A1); the RPC answers (r), **not recorded: A-1** | N / refused [N, R] | `club_overview` [R]; day = Beirut date [Z1] |
| Calendar: day/week, walk-in, move, cancel, block | ✔ | ✔ | ✔ | (r), recorded (`desk_bookings` → admin_support_access) | refused | staff_calendar, walkin_ids journeys; [S] I1, I9; [DB] desk.sh |
| Bookings list, find, every date | ✔ | ✔ | ✔ | N (website); `club_find_bookings` recorded | refused | [P F1–F9]; [DB] customers.sh, desk_history.sh |
| Arrival, no-show, undo | ✔ | ✔ | ✔ | — | refused | [P A1–A3]; [DB] late_arrival.sh |
| Club cancellation (with cause) and player cancel races | ✔ | ✔ | ✔ | — | refused | [S chaos] 300+ races, none half-done; [DB] cancel_cause.sh |
| Shorten, reschedule proposals | ✔ | ✔ | ✔ | — | refused | [DB] shorten.sh, reschedule.sh |
| Court closures (blocks, weekly series) | ✔ | ✔ | ✔ desk closures / — series (rank 2) | — | refused | [P H7]; [S chaos] I9 (no booking ever overlaps a closure); [T] direct INSERT refused for all |
| Desk payment (cash/card), stale-screen guard, replay | ✔ | ✔ | ✔ | — (OD-3) | refused | [P M1–M5]; [S] I2–I4, I10 duplicates, I12 killed-and-retried; [DB] money_races.sh, payment_idem.sh |
| Void (own entry, window) | ✔ | ✔ | ✔ own | — | refused | [P M6]; [S] I14 |
| Waiver, adjustment, refund (corrections) | ✔ | — | — | — | refused | [P M8]; [E13] the manager who owns another club is refused; [S] I13 |
| Cash drawer open, close, staff close of day | ✔ | ✔ | ✔ own | — | refused | [P M7]; [S] I5; independent V3/V4 |
| Reports and CSV | ✔ | ✔ 93 days (D-M1) | R | N (website); CSV refused [P C0] | refused | [P C1–C3]; [S] I6; independent V12 (report = raw ledger per Beirut day) |
| Online payments page | ✔ | R (since #500) | R | ✔ platform money (OD-3) | refused | [N] |
| Court creation and configuration, prices | ✔ | ✔ | — | before approval only (D-A1b) | refused | [P O3]; [T] courts/price_rules by rank |
| Opening hours and exceptions | ✔ | ✔ | R | — | refused | [P H1–H6]; [DB] hours_races |
| Map point (lat/lng) | ✔ | ✔ | — | — on an approved club | refused | [M] 21/21 |
| Club settings (identity, contact, venue) | ✔ | ✔ | R (since #500) | before approval only | refused | [R] set_club_venue/contact; [N] |
| Invitations | ✔ manager, reception | ✔ reception | — | onboarding only | refused | [P T1–T6]; [E1–E5] |
| Role change | ✔ (never to or from owner) | — | — | onboarding only | refused | [E6–E8], logged before/after [E8c] |
| Removal | ✔ | ✔ reception only | leave only | — | refused | [E9–E11]; last owner refused at commit [E10] |
| Revocation during a session | the next call is refused | | | | | [E11c–e]; [DB] session_revocation.sh, revocation_api |
| Suspended account | refused | refused | refused | | | [E12] |
| Publication, payment mode, service fee | — | — | — | ✔ (function with reason and log; **direct table write without reason or log: A-2**) | — | [T] |

**Not covered tonight by a browser journey** (covered by database suites and the app's C1 instead):
- shorten and reschedule, the staff close-of-day screen, and owner refunds.

They are listed for R4 of the acceptance redesign (WS11).
