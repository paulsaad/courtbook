# 0.9.0 migration sequence through draft 0153 (campaign III, WS24). Nothing here is applied or authorized.

**What stays as it is:**
- The drafts stay in `supabase/drafts`; moving them into `supabase/migrations` is a separate, unauthorized step.
- Every stage is applied one draft per transaction (`psql -1`). An interruption leaves the previous stage, verified by `staging_meta.applied`.
- Re-applying a stage is not a recovery step.

**Two kinds of compatibility:**
- **Build-time compatibility:** what a client's code calls, checked against a database at a stage by the stage-compat checkers. It decides whether a build may be *made*.
- **Deployment-time compatibility:** what the database actually at the recorded stage can answer the moment the client is *in use*.

A website or app may be built against a later stage only if it is deployed after that stage is applied and recorded. The evidence below is build-time, computed on local databases at each stage. Deployment-time compatibility is checked again against the recorded stage before any deploy.

## Stages

| Stage | Drafts added (on 0135) | Depends on | New objects | Replaced functions (listed in `draft_definitions.sh`) | Permission changes | Backfill | Verification after applying | Recovery |
|---|---|---|---|---|---|---|---|---|
| s2 | 0140, 0141, 0142, 0143 (one approved window) | 0.8.0 at 0135 + S1 | tables `club_access_log`, `club_invitations`, `club_ownership_transfers`, `cash_sessions`, `club_ledger`, `club_weekly_hours`, `club_date_hours`, `block_series`; columns on bookings; 83 functions | `assert_club_editor`, `assert_club_editor_as`, `assert_valid_block`, `assert_valid_court_slot`, `bookings_validate_slot`, `mark_no_show`; 36 gated functions rewritten by `rank_map` | money writes members-only (`require_club_member_rank`); ledger and drawers definer-only | 0140: `staff` becomes `manager` (no owner chosen) | `access_matrix`, `gate_audit`, `draft_definitions`, conservation; stage record | forward fix only (no reopening of legacy doors) |
| s3 | 0150 | s2 | `admin_set_club_owner`, `club_ownership_preflight`, `club_owner_assignment_report` | `admin_set_club_owner` (0140's) | MatchSlot-only functions | none; then **first owners, one per club, with reasons (Paul)** | `first_owner.sh`; assignment report | functions only: re-apply 0140's definition |
| s4a | 0145 | s2 | `booking_notes` | — | definer-only | — | `booking_notes.sh` | drop the new functions |
| s4c | 0146, 0147 | s2 | `booking_desk_events`; staff-close reads | — | definer-only | — | `late_arrival.sh`, `staff_close.sh` | drop the new functions |
| s4e | 0148, 0149 | s2 | `booking_changes`, `booking_proposals` | — | definer-only | 0148: one data statement (no rows changed in fixtures) | `shorten.sh`, `reschedule.sh` | drop the new functions; proposals expire |
| s5 | 0151 | s2 | `phone_digits`, `phone_query`, `phone_digits_match`, `phone_matches`, `club_customer_bookings` | `club_customers`, `club_find_bookings` (0142's) | authenticated EXECUTE on the new reads | — | `customers.sh` (shared phone vectors) | re-apply 0142's two definitions |
| s6 | 0152 | s4c (`booking_desk_events`) | `club_booking_ledger`, `club_booking_attendance`, `staff_display_name` | — | authenticated EXECUTE on the two reads | — | `desk_history.sh` | drop the reads |
| s7 | 0153 | s3 (0150) | 6 columns on `clubs`; onboarding functions; triggers `clubs_onboarding_columns_guard`, `bookings_need_approved_club` | `clubs_publish_guard` (0081's) | MatchSlot-only admin functions | **every existing club approved with a recorded reason**; published clubs recorded as published | `onboarding.sh` (E1: courts, prices, bookings, money, staff, photos unchanged) | drop the triggers and re-apply 0081's guard; the columns can stay |
| s8 | 0144 (**last**) | everything above; **inventory regenerated** over s7 | — | — | revokes client EXECUTE from internal helpers | — | stage-compat (all clients) and every club suite with `DRAFT_0144=1` | re-grant the listed helpers |

The detailed list of objects for each draft is in each draft's header.

## Client compatibility at every stage (build-time; stage-compat with `STAGE_PLAN=supabase/tests/club090/stage_plan.txt`)

Each cell is "missing / regression / refused" against reference 0135.

| Stage | 0.8.0 website `56e79127` | 0.8.0 app `b4a7498d` | 0.9.0 website `769ba38e` | 0.9.0 app, Aux `a048fabb` (Aux's mapping) |
|---|---|---|---|---|
| s2 | 0 / 0 / 0 | 0 / 0 / 0 | not run | 17 / 0 / 1 |
| s3 | 0 / 0 / 0 | 0 / 0 / 0 | not run | not run |
| s4a | 0 / 0 / 0 | 0 / 0 / 0 | not run | not run |
| s4c | 0 / 0 / 0 | 0 / 0 / 0 | not run | not run |
| s4e | 0 / 0 / 0 | 0 / 0 / 0 | 9 / 0 / 1 | 3 / 0 / 1 |
| s5 | 0 / 0 / 0 | 0 / 0 / 0 | 8 / 0 / 0 | 2 / 0 / 0 |
| s6 | 0 / 0 / 0 | 0 / 0 / 0 | 7 / 0 / 0 | **0 / 0 / 0** |
| s7 | 0 / 0 / 0 | 0 / 0 / 0 | **0 / 0 / 0** | 0 / 0 / 0 |
| s8 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |

**Earliest stages:**
- **The 0.8.0 website and app work at every stage.** Nothing in 0.9.0 breaks an installed 0.8.0 client.
- **The final 0.9.0 website needs s7** (it calls 0151, 0152 and 0153). Deploy it only after s7 is applied and recorded.
- **Aux's current app (`a048fabb`) needs s6** (it already calls 0151 and 0152). Build it only after s6 is recorded.
- **0144 (s8) breaks no client.** Its inventory must still be regenerated over s7 (#417).

## What must be true before each stage on staging (and again on production)

1. A verified backup (#411's checks) taken just before the stage.
2. A read-only preflight confirming the database identity and that the recorded stage is the one expected.
3. The stage's drafts unchanged since review (fingerprints).
4. Paul's approval for that stage.
5. After applying: the verification column above, then the stage recorded (`deployed-stages.txt` and the attestation, #412).
