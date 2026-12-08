# Club roles and permissions: object-level matrix, verification map, sequence (B6, 8 Dec)

**Builds on:**
- `docs/club/ARCHITECTURE.md`: the design, decisions D1–D6, invitations §E, transfer §F, audit §G;
- the prototype `supabase/prototypes/club_roles`: `test.sql` 130/130, races 23/23, 5 controls caught on 7 Dec.

**Not a migration.** Nothing here changes 0.8.0. Unresolved policies are marked **[OPEN]** and are not finalised here.

## 1. Object-level matrix (R = read, W = write through a database function, — = refused)

Scope: one club. All access is per club. The MatchSlot admin column means support access, which is logged.

| Object (table / function) | Receptionist | Manager | Owner | Admin | Notes |
|---|---|---|---|---|---|
| `clubs` public profile, info, facilities, photos | R | R W | R W | R W logged | publish/unpublish, verification: admin only |
| `clubs` payment mode, service fee | R | R | R | W | **[OPEN] owner may request; admin applies** |
| `courts` | R | R W (via RPC, D6) | R W | W logged | deactivation refused while booked (`courts_keep_booked_active`) |
| `price_rules`, base prices | R | R W | R W | W logged | completeness enforced (`club_prices_stay_complete`) |
| opening hours, booking rules | R | R W | R W | W logged | cutoff change by managers only after #323 (D2) |
| cancellation cutoff | R | W after #323 | W | W logged | |
| `bookings` of the club (desk read: `desk_bookings`) | R | R | R | R logged | never the table (M1, 0126) |
| guest contact (`club_booking_contacts`) | R | R | R | R logged | only this club's bookings, only when needed |
| walk-in, move, cancel, no-show, block | W | W | W | W logged | database checks every one |
| close for a period | — | W (D1) | W | W logged | refuses over bookings |
| `club_staff`: receptionists | — | W (invite, remove) | W | W logged | managers never touch managers or owners |
| `club_staff`: managers, role changes | — | — | W | W logged | |
| ownership transfer | accept if named | accept if named | request, cancel | approve or refuse, with a reason | two-step (§F) |
| reception money: record payment | W | W | W | — | **[OPEN] RM0: only if the club records money in MatchSlot** |
| reception money: void own entry within 24 h | W | W | W | — | with a reason |
| reception money: correct others, waive, refund handed back | — | **[OPEN]** | W | — | RM5, RM8 |
| drawer open/close | W | W | W | — | difference needs a note |
| daily report | — | today and yesterday **[OPEN]** | any period | R logged | |
| financial summary, payments list, payouts | — | — | R | R | |
| `club_access_log` | — | — | R (by name) | R | append-only; UPDATE and DELETE refused for every role |

## 2. Required verifications: where each is already proven, and what is still to add

| Requirement | Proven by (prototype test ids) | To add in the migration's own suite |
|---|---|---|
| No cross-club exposure | X1–X7 (book, prices, summary, cancel, staff, invite, court edit at B refused) | desk read, guest contacts, ledger, report, drawer, access log of B: each refused, **0 rows**, not an error that reveals existence |
| A receptionist cannot grant themselves authority | R7, R8, R9, R18 (no invite, no role change, no removal, no direct `club_staff` write) | self-accept of an invitation to a higher role refused; a forged `request.jwt.claims` role refused |
| Managers cannot silently gain owner money rights | M5–M8, M14 (no summary, refund gate, refunds, payments list, payouts); M9–M13 (no manager appointment, owner removal, transfer) | a manager approving their own waiver, or voiding an owner entry: refused |
| Staff removal takes effect | V1–V4 (the next call is refused, same sign-in); V5–V7 (demotion takes effect at once) | removal during an open drawer: the drawer is closable only by the owner afterwards |
| Former owners keep nothing | T10, T17b, T17c (money view lost at once; the old owner cannot act) | a former owner's open invitations are closed (D5, T17b) |
| Multiple memberships stay isolated | I23 (receptionist at A, manager at B); MC1–MC4 | switching club in one session never carries the previous club's rights (the RPC takes `p_club` and re-checks) |
| Financial actions restricted | R10, R11, R15; prototype F6, F7, F9b, F13, F14 (`reception_money`) | waiver by a manager **[OPEN]** |
| Audit history cannot be altered by staff | L3, L4 (no insert, rolled-back changes leave no row); UPDATE and DELETE refused for every role (A3, A4) | ledger rows: no UPDATE or DELETE for any role (prototype F6d "nothing erased") |

## 3. Implementation sequence and migration dependencies

| Step | Migration (proposed) | Depends on | Notes |
|---|---|---|---|
| C0 | helpers `club_can(club, action)`; ranks on `club_staff` (`owner`, `manager`, `receptionist`); first owner per club (admin, with a reason) | 0.8.0 live (0126 M1 restrict) | expand only: every current staff member becomes `receptionist`, existing function checks unchanged |
| C1 | courts and prices through RPCs (D6); every desk RPC calls `club_can` | C0 | removes the direct table writes; RLS kept as the second layer |
| C2 | invitations + confirmation (§E); removal; `club_access_log` | C0 | website screens: Team |
| C3 | ownership transfer and admin recovery (§F) | C2 | |
| C4 | restrict: drop `is_staff_of` from every policy and function (Z1, Z2) | C1–C3, the website switched | forward only, like 0126 |
| L1 | reception money (`05-LEDGER.md`) | C1, and Paul's RM0 | |

**Negative tests run with each step:**
- the prototype's 130 tests, ported per step;
- the cross-club additions above;
- the 23 races;
- the controls: a planted `is_staff_of` fallback and a missing `club_can` must FAIL.

## 4. Open product policies (not decided here)

- **[OPEN] O-R1:** may a manager waive a no-show, or only the owner?
- **[OPEN] O-R2:** may a manager see the money dashboard, or today's close only?
- **[OPEN] O-R3:** can a club have two owners (partners)? The design says one, transferable.
- **[OPEN] O-R4:** how long a removed member's actions stay attributed by name in the log. The design: ids kept, names joined at read time.
