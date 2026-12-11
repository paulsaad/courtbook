# 0.9.0 club platform: integrated architecture and proposed release order (WS4 + WS27, 11 Dec)

**Status:** development only. Nothing here is applied, deployed or authorized. The drafts stay in `supabase/drafts`, never in `supabase/migrations`.

**Integrated tree:** `club/090-integrated`.
- It is #397 plus every approved feature draft, plus 0150 and 0144.
- Each feature remains on its own reviewed branch (#413–#418, #422, #417).
- Conflicts in the merge were only additions to shared lists (the draft list and the native contract), resolved by keeping both sides.

## 1. One backend for the website and the app
There is one implementation of each operation, in the database. The website (`src/app/staff/[slug]/…`) and the app (`mobile/app/desk/…`, Aux) call the **same** functions with the same arguments and error codes.

The authoritative list is `docs/club/090/08-NATIVE-CONTRACT.md`. It is generated from the integrated database: 71 operations, 72 signatures, `native_contract.py check` PASS. Aux's native journeys run against this tree: **137/137**.

| Area | Draft | Database functions (client-callable) | Website | App |
|---|---|---|---|---|
| Roles, team, ownership | 0140, 0150 | `my_clubs`, `club_staff_list`, `club_set_role`, `club_remove_member`, invitations (create / accept / confirm / revoke / list), ownership transfer (request / accept / approve / cancel), `club_access_log_list`, `admin_set_club_owner` (admin), `club_ownership_preflight` / `club_owner_assignment_report` (admin) | `/staff`, `/staff/[slug]/team` | `desk/team`, `desk/join` |
| Desk money | 0141 | `open_cash_session`, `close_cash_session`, `my_cash_session`, `record_reception_payment` (6 arguments, ledger revision), `void_reception_payment`, `owner_money_entry`, `club_money_day`, `club_period_report`, `club_period_totals` | `/money`, `/reports` | `desk/money`, `desk/close`, `desk/reports` |
| Portal reads | 0142 | `club_overview`, `club_usage_report`, `club_customers`, `club_find_bookings`, `club_setup_preview` | `/overview`, `/customers`, `/bookings`, `/setup` | `desk/(ws)/overview`, `desk/(ws)/find` |
| Hours, closures, check-in | 0143 | `club_hours_on`, `club_hours_week` (public), `club_set_hours`, `club_date_exceptions`, `club_bookings_outside_hours_list`, `staff_block_series`, `staff_end_block_series`, `mark_arrived`, `undo_arrived`, `mark_no_show`, `undo_no_show`, `desk_marks`, `desk_day_version` | `/hours`, calendar | `desk/hours`, `desk/(ws)/calendar` |
| Private notes | 0145 | `add_booking_note`, `booking_notes_list`, `withdraw_booking_note` (`purge_booking_notes`: server only) | booking detail | `desk/booking/[id]` |
| Late arrival | 0146 | `register_late_arrival` | booking detail | `desk/booking/[id]` |
| Per-staff close | 0147 | `club_staff_close`, `club_staff_close_check` | `/money` | `desk/close` |
| Shortening | 0148 | `shorten_booking` (with `quote_move` for the price) | booking detail | `desk/booking/[id]` |
| Rescheduling | 0149 | desk: `propose_reschedule`, `withdraw_reschedule`, `desk_reschedule_proposals`; player: `my_reschedule_proposals`, `accept_reschedule`, `decline_reschedule` (`expire_reschedule_proposals`: server only) | booking detail | `desk/booking/[id]`; player booking screen |
| Helper hardening | 0144 | revokes EXECUTE on 12 internal helpers | — | — |

**Duplicate logic found.**
- `booking_money_figures` is defined identically in 0146 and 0148. Each draft must also work alone, so both keep it for now. When the drafts are promoted, it should be defined once, in the money migration (0141).
- 0143 replaces 0142's `club_open_hours` on purpose: the reports follow the weekly schedule. Documented in 0143.

## 2. Authorization (unchanged rules, one place)
- Ranks: owner ⊇ manager ⊇ receptionist (`docs/club/ROLES-AND-EMERGENCY-9DEC.md`, `PERMISSIONS.md`).
- 36 existing staff functions are rank-gated by 0140. New functions call `require_club_rank` / `club_rank_at_least` / `club_can`.
- Every gate is in the database, never only in a hidden button: access_matrix 450 checks, plus `gate_audit.sh`.
- `gate_audit.sh` (new) fails if any function or policy still carries the pre-0.9.0 staff gate, or if any of the 36 lacks a rank gate. Its control re-applies 0105 and is caught.

## 3. Financial invariants (0141 and the features that touch money)
- **Money is only what the ledger says.** It is not derived from a booking's status. The ledger is append-only (`club_ledger_immutable`).
- Every reception payment carries **what the screen showed**: amount owed and ledger revision. A stale screen is refused.
- Neither shortening (0148) nor late arrival (0146) moves money. Late arrival is refused (`money_would_change`) if any money figure would differ.
- Shortening never refunds automatically: collected money above the new price refuses the change (D-SH1).
- Rescheduling never raises what a player owes without that player's acceptance: price changes fail the acceptance (D-RS3).
- Conservation campaign (C1–C12) with deterministic parts D, D2 and D3. Every planted money defect is caught on every applicable run.

## 4. Proposed release order (for when 0.9.0 is approved; nothing authorized)

| Step | What | Requires before | Website at this stage | 0.8.0 app (installed) | 0.9.0 app |
|---|---|---|---|---|---|
| 0 | 0.8.0 accepted on staging (runbook: S1, fixtures, sign-off); #393 and #419 merged | Paul | 0.8.0 | works | not installed |
| 1 | Backup kept, verified with #411's checks; read-only preflight; record of who owns each club (§5) | Paul's go | 0.8.0 | works | — |
| 2 | **0140–0143 together** (roles, money, reads, desk) in one approved window | step 1 | 0.8.0 website keeps working; its payments page becomes owner-only (no owners yet) | **works** (mobile stage-compat at 0150: all 0) | — |
| 3 | **First owners** (0150 functions; one call per club with a reason), then the assignment report | step 2 | — | — | — |
| 4 | **0145–0149** (notes, late arrival, staff close, shortening, rescheduling), one at a time or together, then **0151** (customer workspace) | step 2 | 0.8.0 website unaffected (stage-compat at every intermediate stage: all 0) | works | — |
| 5 | **0144** (revoke helper EXECUTE) **last**, after its inventory is regenerated over everything applied | steps 2–4 | unaffected | works | — |
| 6 | Record the stage (`deployed-stages.txt`) and, with #412, the stage attestation | step 5 | — | — | — |
| 7 | Deploy the 0.9.0 website | step 6 (website stage-compat against the recorded stage: all 0) | 0.9.0 | works | — |
| 8 | Build the 0.9.0 app (EAS) | step 6 + Aux's checks | 0.9.0 | — | installed |

**Why this order:**
- The 0.9.0 website calls 40 functions that exist only from step 2 on, so it deploys after the database.
- 0144 revokes helpers by name, so it must come after every function exists.
- The 0.8.0 app and website keep working at every step. WS35 (11 Dec) checked every intermediate stage, not only the full one, with `STAGE_PLAN=supabase/tests/club090/stage_plan.txt`:

  | Stage | Drafts on 0135 | 0.8.0 website `56e79127` | 0.8.0 app `b4a7498d` | 0.9.0 website `69b575b2` | 0.9.0 app `6b260374` (Aux's mapping) |
  |---|---|---|---|---|---|
  | s2 | 0140–0143 | 0 / 0 / 0 | 0 / 0 / 0 | 1 missing (0151), 1 refused (0151 signature) | 14 missing (0145–0149) |
  | s3 | + 0150 | 0 / 0 / 0 | 0 / 0 / 0 | same as s2 | not run |
  | s4a | + 0145 | 0 / 0 / 0 | 0 / 0 / 0 | not run | not run |
  | s4c | + 0146, 0147 | 0 / 0 / 0 | 0 / 0 / 0 | not run | not run |
  | s4e | + 0148, 0149 | 0 / 0 / 0 | 0 / 0 / 0 | same as s2 | 0 / 0 / 0 |
  | s5 | + 0151 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
  | s6 | + 0144 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |

  Each cell gives missing / regression / refused. Consequences:
  - the 0.9.0 website deploys only at s5 or later;
  - the 0.9.0 app builds only at s4e or later;
  - 0144 at s6 breaks neither (0144's inventory still has to be regenerated over everything applied, #417).

**Old clients.** 0.7.x apps already answer `update_required` after S1. Nothing in 0.9.0 reopens a legacy path: 0136 and the 0.9.0 drafts redefine none of the doors' gates, and the S1 rehearsal's writer inventory is unchanged.

**M1 (player data restriction) stays in force throughout.** No draft changes a player-workflow read.

**Backfills and settings.**
- 0140 turns `staff` members into `manager`. No other data is rewritten.
- 0141's ledger starts empty. Earlier online payments stay in `payments` and are read from there.
- 0143's weekly schedule is opt-in per club. With none, the club's single opening pair applies, as today.
- Settings introduced (all in `app_settings`): `club090.admin_club_changes` (D-A1), `club090.manager_money_days` (D-M1), `club090.no_show_undo_hours` (D-N1), `club090.shorten_overpaid` (D-SH1), `club090.cash_refund_source` (RM11).

**Recovery.**
- **Forward fixes only.** There is no down-migration for 0140–0150, and none is proposed. Undoing roles would hand owner-only money back to every member, and undoing the ledger would discard financial history.
- A defective function is replaced by a corrected one in a new migration. `gate_audit.sh` and access_matrix then run against the result.
- Reopening legacy access is never a recovery step.

**Interrupted application.**
- Each draft applies in one transaction (`psql -1`): an interruption leaves the previous stage, verified by `staging_meta.applied`. Re-applying is not a recovery step.
- Several drafts are not designed to be applied twice. 0140's rank rewrite is one-shot: re-applying the folder over it put back the 0.8.0 functions, a fault caught on 11 Dec in `run.sh` 106a.
- The staging workflow applies only migrations missing from `staging_meta.applied`. It never re-applies one.

## 5. Open product decisions collected here (details in DECISIONS.md and FIRST-OWNER-ONBOARDING.md)
D-R1, D-A1, D-P1, D-M1, D-H1–H3, D-N1, D-C1, D-SH1–SH3, D-RS1–RS4, OD-1–OD-3 (first owners). None blocks development; all block activation.
