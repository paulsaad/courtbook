# Club roles matrix and emergency administrator intervention (WS28), 9 Dec

Status: design only. **Not in 0.8.0 core.** The role prototype is on `proto/club-roles`
(`docs/club/ARCHITECTURE.md` §2–§6, `supabase/prototypes/club_roles/`). Nothing here is applied anywhere.

## Matrix (owner ⊇ manager ⊇ receptionist; a MatchSlot admin is not a rank)

| Capability | Owner | Manager | Receptionist | MatchSlot admin |
|---|---|---|---|---|
| Calendar, walk-ins, moves, cancellations, blocks, no-shows, guest contact | ✔ | ✔ | ✔ | Emergency only (below) |
| Payment status and amounts on the desk | ✔ | ✔ | ✔ | Logged read (`m1_admin_support`) |
| Reception payment recording (if RM0 = yes) | ✔ | ✔ | ✔ | — |
| Close the club for a period | ✔ | ✔ | — | Emergency only |
| Courts, prices, hours, rules, club information, photos, coaches | ✔ | ✔ | — | Emergency only |
| Day report (today, yesterday) | ✔ | ✔ | — | Logged read |
| Financial reports, payouts, CSV | ✔ | — | — | Logged read |
| Refund settlement, waive, void others' entries | ✔ | — | — | — |
| Invite and remove receptionists | ✔ | ✔ | — | ✔ (logged) |
| Invite and remove managers; change roles | ✔ | — | — | ✔ (logged) |
| Ownership transfer, co-owner | Request | — | — | Approve |
| Create, publish or unpublish a club; service fee; payment mode; verification; first owner | — | — | — | ✔ |
| Another player's booking in a **player** workflow | ✗ | ✗ | ✗ | ✗ (M1; WS22 sweep) |

## Today vs the design

**Today (through 0135):**
- `is_staff_of(club) = is_admin() OR membership`. So an admin passes every staff gate **silently**.
- Recorded (`admin_support_access`, 0125; m1.sh E23–E26): the admin's desk reads, the admin booking summary, and
  cancellations through `club_cancel_booking`.
- Not recorded as admin interventions: other admin desk **changes**, such as a block, a walk-in, a move, a closure or a
  price edit.

**Design (prototype):**
- Every mutation goes through `club_can(club, rank)`.
- An admin passes and the use is logged (`admin_access`).
- Reads stay logged only where `m1_admin_support` already logs them (decision D4: accepted gap).

## Emergency administrator intervention

**When.** A club cannot act for itself and players are affected now. Examples:
- the club's only staff account is locked out;
- a court must be closed at once and nobody at the club can do it;
- a wrong price published on a busy evening.

**Rule set (proposal; decision E for Paul):**

| # | Rule | Why |
|---|---|---|
| E1 | Admin intervention is a distinct path, `admin_intervene(club, action, reason)`, not the silent `is_staff_of` pass. The silent pass is removed from mutations when the roles migration lands | Every emergency act is visible as one |
| E2 | A reason is required: a fixed code (`staff_unavailable`, `safety_closure`, `pricing_error`, `player_harm`, `legal_request`) plus a free note | Accountability without guessing |
| E3 | Time-boxed: the intervention opens a window (default 2 h) for that club only. Each act inside it is logged with the window's id | Bounded, reviewable |
| E4 | Allowed acts in a window: close or block courts, cancel bookings as **club-caused** (the 0105 refund rule applies), correct a price for **new** bookings, and invite or replace a staff member | Existing bookings are never repriced (0130 Q17/Q18) |
| E5 | Never in a window: refunds settled by hand, ledger voids, payment mode, payout changes, reading another player's private data outside the desk view | Money and privacy stay on their own reviewed paths |
| E6 | The club's owners are told at once (notice), with the reason code, the acts and the time. They see the log in the club's access log | The club is never surprised |
| E7 | The log is append-only and readable by owners and admins only. It holds who, when, which club, the reason and the acts, never contents (like 0125's record) | Same shape as the support audit |
| E8 | If the log cannot be written, the act fails (as 0125 E26) | Never an unrecorded intervention |
| E9 | Two-person rule for `legal_request` (a second admin confirms) | The one case that can override the club's wishes |

**Tests to write with the migration (prototype fixtures exist for the rank checks):**
- an admin mutation without a window is refused;
- a window for club A does not open club B;
- an expired window refuses;
- each act writes exactly one log row;
- a failed log write fails the act;
- the owner notice is sent once per window;
- E5 acts are refused inside a window;
- the M1 sweep (`supabase/tests/m1/m1_sweep.sh`) still passes with an open window;
- two admins opening windows at the same moment for one club produce one window.

**Release.** This belongs with the roles migration (C0–C4 in `ARCHITECTURE.md`), before the first real club is given
staff accounts beyond the pilot owner. Until then:
- admin desk changes are rare;
- Paul records each one by hand (`m1_admin_support` already records the reads).
