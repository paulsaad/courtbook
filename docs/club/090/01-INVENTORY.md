# 0.9.0 club functionality inventory (B1, 8 Dec)

Audited against the 0.8.0 integration (`int/080-q` @ `1995f5ef`, the code actually headed for staging) and the two
separate club branches:
- `proto/club-roles` (roles prototype, `docs/club/ARCHITECTURE.md`);
- `club/reception-reporting`, #366 (reception money prototype, finance report logic).

**Classification:**
- **C**: complete and tested;
- **I**: implemented but incomplete;
- **P**: prototype (isolated, not a migration);
- **D**: designed only;
- **M**: missing.

"Tests" names the suite that runs in `run_all_local.sh` (174 suites, green on 8 Dec), or a website test file.

| # | Area | Class | What exists (files, routes, database) | Tests | Gap for a professional club product |
|---|---|---|---|---|---|
| 1 | Club registration and onboarding | **I** | An admin creates a club: `src/app/admin/NewClubForm.tsx` → `/admin/clubs`. Readiness checklist `club_readiness` / `club_readiness_rows` (0081) in `ClubReadiness.tsx`. Publication guard `clubs_publish_guard` | `m8__onboarding.sh`, `club_setup__club_setup.sh`, `ClubReadiness.test.tsx` | No self-service sign-up and no owner invitation flow (designed in ARCHITECTURE §5). The owner cannot see "what is missing before players can book" as a guided flow, only as a checklist |
| 2 | Public club profile | **C** | `/club/[slug]` (booking), `/club/[slug]/info`, `/coaches`, `/matches`; description, arrival notes, 7 facility flags (0056, 0062), gallery `club_media` (`ClubPhotos.tsx`, `/api/club-media`) | web e2e, `club_setup`, availability suites | Opening hours by weekday are not shown (not modelled, see 6) |
| 3 | Club information and facilities | **C** | `ClubSettings.tsx` "Contact", "Location" (`ClubVenue.tsx`, `set_club_venue`), facilities (0056 `facilities_confirmed_at`) | `ClubSettingsSafety.test.tsx`, `club_setup` | Facilities are 7 fixed flags (no free list, no per-court facilities) |
| 4 | Court configuration | **C** | `ClubSettings` "Courts": insert and update `courts` (name, sport, surface, sort, active); `courts_keep_booked_active`, `lock_courts` | `races__court_deactivation_race.sh` | Direct table writes, not a function: audit and role checks are by row-level security only (ARCHITECTURE §D) |
| 5 | Sports configuration | **C** | `sports` reference table, admin `/admin/sports`; `club_sports` | `sports` suites | — |
| 6 | Opening hours | **I** | `clubs.open_time` / `close_time` (one pair for every day), slot length, minimum and maximum booking; `update_club_settings` | `staff_ops`, availability | **No per-weekday hours, no seasonal hours, no holiday calendar.** Closures are done as blocks (12) |
| 7 | Pricing | **C** | `price_rules` (weekday mask × time band × court), `set_club_base_prices` (quick set-up), `price_rules_no_overlap`, `club_prices_stay_complete`; quotes `quote_price(s)`, price acceptance 0130 | `price__price.sh` (+ controls, undo), `finance` | No member or peak/off-peak labels, no promotional prices (product decision) |
| 8 | Court availability | **C** | `club_slots`, `club_day_slots`, `club_courts_free_now`, `desk_occupancy` (0125), availability API 0129 | `availability__*` (4 suites, 500-club perf) | — |
| 9 | Reception calendar | **C** (core) / **I** (professional) | `/staff/[slug]` `DayCalendar.tsx` (2,150 lines): views Now / Day grid / Week / List; sport and court filters; Now panel (free now, later); auto-refresh every 60 s and on return to the tab; print day; keyboard in the week grid; remembered view per browser | `DayCalendar*.test.tsx` (5 files, ~2,800 lines), `staff_day__realistic_day.sh` (41) | Not live (polling only); no all-courts week with names; search is today only (10); no check-in state; no shift handover; see `03-RECEPTION-CALENDAR.md` |
| 10 | Booking search | **I** | `findBooking.ts` `matchBookings`: name (2+ letters) or phone (3+ digits) within **the day on screen** | `findBooking.test.ts` | **"When is Ali's booking?" across days is missing** (needs a server function; no client-side widening) |
| 11 | Walk-in booking | **C** | `AddSheet` (name with recent-guest suggestions `club_recent_guests`, phone, length) → `staff_book_req` with a request id (0128; lost answers settled by `desk_request_outcome` / `desk_walk_in_landed`) | `desk__walkin_requests.sh`, `DayCalendar.walkInRequest.test.tsx`, `DayCalendar.lostAnswer.test.tsx` | Price shown at the desk only in the settings; no "collect $X" prompt (ledger, 17) |
| 12 | Court blocking and closures | **C** | `staff_block` (any whole number of slots, independent of booking length rules); `CloseSheet` closes a time range with a reason; `reject_block_over_booking`, `reject_booking_over_block`, `assert_valid_block` | `blocks.sh`, `live_blocks.sh`, availability 108a–n | No recurring blocks (weekly academy); no "close the whole club" for a holiday in one step |
| 13 | Booking moves | **C** | `BookingSheet` → `quote_move` + `move_booking_priced` (price difference agreed on screen), `move_price_plan`; staff move checks what the desk saw (F1) | `staff_moves__*` (3 suites), `DayCalendar.moveConflict.test.tsx` | A held (pending online) booking cannot be moved: correct (`not_confirmed`) |
| 14 | Booking cancellations | **C** | `club_cancel_booking`, `settle_payment_on_cancel`, cancelled list `desk_cancelled_bookings`; no-show `mark_no_show` | `m83__cancel.sh`, `DayCalendar.cancelled.test.tsx`, races | No reason codes, no player notice text choice |
| 15 | Staff management | **I** | `ClubSettings` "Staff (admin)": `add_club_staff`, `remove_club_staff`, `club_staff_list`. `club_staff.role` is `staff` or `manager`, but **no rights differ by role today**; adding staff is admin-only | `staff_list`, `staff_ops` | Owner/manager/receptionist rights: **P** on `proto/club-roles` (`test.sql` 130/130, races 23/23); invitations and ownership transfer **D** (ARCHITECTURE §5, §F) |
| 16 | Financial recording (reception money) | **P** | `club/reception-reporting` (#366): `supabase/prototypes/reception_money` append-only `club_ledger` (payment, void, waiver, adjustment, refund), drawer sessions, daily report; conservation checker (600 random operations, C1–C7) | its `test.sh` (F0–F18c), `conc.sh`, `conservation.sh` | Not a migration. Subject to Paul's RM0 ("will the club record payments in MatchSlot?") |
| 17 | Payment status at the desk | **C** | `paymentsByBooking`, `desk_payment_states` (pay at club / paid online / pending) | `staffPayments.test.ts` | Shows the online state only; desk money needs 16 |
| 18 | Owner dashboard | **D** / **P** | `/staff/[slug]/payments` `PaymentsDashboard.tsx`: online payments per month, refunds due, balances (online money only). Finance logic `src/lib/club/financeReport.ts` (22 tests, #366) and a static prototype | `financeReport.test.ts` | No operational dashboard (today, occupancy, revenue by court). Prototype in `prototypes/owner-dashboard.html` |
| 19 | Reports | **I** | Monthly online payments (18), CSV logic in `financeReport.ts`, printable day (`PrintDay`) | as above | No daily close or periodic report from desk money (needs 16) |
| 20 | Analytics | **M** | No occupancy, demand or cancellation metrics. The data exists (`bookings` status and times, `courts`, `blocks`, `price_rules`) | — | See `07-ANALYTICS.md` |
| 21 | Audit history | **I** | Payments: `payment_attempts`, `fee_charges`, reconciliation; admin actions: `moderation_log`, `notice_admin_actions`; `bookings.cancelled_at`; the walk-in request table records who booked | — | **No staff action log for moves, cancellations, blocks, price or court edits** (designed: ARCHITECTURE §G) |
| 22 | Mobile usability (website, staff) | **I** | The calendar is responsive (bottom sheet on phones, side panel on desktop; sticky court names; 44 px targets; 360 px checks) | `settings360.test.tsx`, a11y suites | Week view shows one court at a time on a phone; no native club mode (B8) |
| 23 | Native club mode | **M** | The app is player-only. Staff and admins are deliberately kept to player workflows (M1, 0125/0126) | M1 suites | See `08-NATIVE-CONTRACT.md` |

**Do not rebuild.** Rows 2–5, 7, 8, 11–14 are complete, with tests that guard booking safety. 0.9.0 builds around them.
Rows 9 and 10 are extended, not replaced.
