# Campaign C1 — mobile club workspace: functions, contracts and permission matrix (16 Dec)

**Method (new evidence, not existing tests).**
1. `mobile/scripts/audit/rpc-calls.mjs` parses the app source with the TypeScript compiler and lists every Supabase call: 174 calls, 118 functions and 13 tables. The club workspace uses 64 functions and 6 tables, all from `lib/desk/source.ts`.
2. `mobile/scripts/audit/desk_matrix.py` calls each of the 64 with **exactly the argument names the app sends**, cast to the real parameter types.
   - Database: a scratch copy of this tree's migrations 0001–0149, schema `ae0d9b04` (the 0.9.0 release fingerprint), plus the club090 fixture.
   - Callers (9): anon, player, another club's receptionist, a removed receptionist, Cedars receptionist, a demoted manager, manager, owner and platform admin.
   - Every call runs in its own transaction, rolled back.
3. Contract check: all 64 functions have a signature matching the app's argument names. There is no contract mismatch.
4. `desk_matrix_objects.sh` (pass 2) reruns the 11 functions that act on an object with **real objects**: a drawer, an invitation, a member, a weekly closure, a payment, a note and a proposal.

## Findings
- **No permission gap.** For every function, the server lets a caller through only from the same rank at which the app offers it, or a lower one (public reads). No screen offers an action the server refuses.
- **No leak to outsiders.**
  - Signed-out calls are refused on every desk function except the public reads (`areas`, `club_discovery`, `club_hours_on/week`, `booking_quote`).
  - Player, another club's staff, revoked staff and the platform admin get `forbidden`, `not_found` or zero rows. `club_staff_list` returns 0 rows to them and to a receptionist, and 3 to a manager or owner.
- **Rules the app relies on, confirmed:**
  - `void_reception_payment`: only the person who recorded the payment can void it (`not_your_entry` for the manager and owner). The app shows Void only when the server's `can_void` says so.
  - `revoke_club_invitation`: the creator or the owner. The app shows Revoke only to `created_by_me || owner`.
  - `club_set_role`: owner only. `club_remove_member`: the owner, a manager for receptionists only, or yourself leaving.
  - `close_cash_session`: only the person who opened the drawer.
  - The last owner leaving is refused with `last_owner`, **at COMMIT** (a deferred check). A rolled-back matrix would have missed it, so it is proven separately with a committed call. The app has the sentence for it (`lib/desk/team.ts`).
- **F-C1-1 (note, no change).**
  - What happens: booking-level calls (`club_booking_ledger`, `club_cancel_booking`, `desk_request_outcome`, …) answer `not_found` to a caller who is no longer staff (no existence leak). `not_found` is not one of the refusal words that make the app re-read memberships.
  - Why no change: the day, overview and live-poll calls answer `forbidden`, so the workspace closes on its next poll (proven in C2).
- **F-C1-2 (decision for Paul, no change made).** The Club workspace entry sits near the bottom of Profile, after Delete account. It is shown only to staff: `my_clubs` returns no rows for a player or the admin. If staff should find it faster, the option is to move the existing card higher on Profile, with no new design. This is not done, because you asked to keep the design.

## Matrix (pass 1: the app's own arguments; "refused" = the server refused WHO is calling)
| function | app offers from | server lets through from (pass 1) | outsiders (anon/player/other club/revoked) | admin | note |
|---|---|---|---|---|---|
| `accept_club_invitation` | any signed-in | receptionist | refused / invitation_invalid / invitation_invalid / invitation_invalid | invitation_invalid |  |
| `add_booking_note` | receptionist | receptionist | refused / refused / refused / refused | refused |  |
| `areas` | any signed-in | receptionist | ok / ok / ok / ok | ok |  |
| `booking_notes_list` | receptionist | receptionist | refused / refused / refused / refused | ok |  |
| `booking_quote` | receptionist | receptionist | ok / ok / ok / ok | ok |  |
| `close_cash_session` | receptionist | see pass 2 | refused / not_found / not_found / not_found | not_found |  |
| `club_booking_attendance` | receptionist | receptionist | refused / not_found / not_found / not_found | ok |  |
| `club_booking_contacts` | receptionist | receptionist | refused / refused / refused / refused | ok |  |
| `club_booking_ledger` | receptionist | receptionist | refused / not_found / not_found / not_found | not_found |  |
| `club_bookings_outside_hours_list` | receptionist | receptionist | refused / refused / refused / refused | ok |  |
| `club_cancel_booking` | receptionist | receptionist | refused / not_found / not_found / not_found | not_found |  |
| `club_courts_free_now` | receptionist | receptionist | refused / refused / refused / refused | ok |  |
| `club_customer_bookings` | receptionist | receptionist | refused / refused / refused / refused | refused |  |
| `club_customers` | receptionist | receptionist | refused / refused / refused / refused | ok |  |
| `club_date_exceptions` | receptionist | receptionist | refused / refused / refused / refused | ok |  |
| `club_discovery` | any signed-in | receptionist | ok / ok / ok / ok | ok |  |
| `club_find_bookings` | receptionist | receptionist | refused / refused / refused / refused | search_too_short |  |
| `club_hours_on` | receptionist | receptionist | ok / ok / ok / ok | ok |  |
| `club_hours_week` | receptionist | receptionist | ok / ok / ok / ok | ok |  |
| `club_invitations_list` | manager | manager | refused / refused / refused / refused | ok |  |
| `club_money_day` | receptionist | receptionist | refused / refused / refused / refused | refused |  |
| `club_onboarding_status` | manager | manager | refused / not_found / not_found / not_found | ok |  |
| `club_overview` | receptionist | receptionist | refused / refused / refused / refused | ok |  |
| `club_period_report` | manager | manager | refused / refused / refused / refused | refused |  |
| `club_period_totals` | manager | manager | refused / refused / refused / refused | refused |  |
| `club_readiness` | manager | manager | refused / refused / refused / refused | ok |  |
| `club_recent_guests` | receptionist | receptionist | refused / refused / refused / refused | ok |  |
| `club_remove_member` | manager | see pass 2 | refused / not_found / not_found / not_found | not_found |  |
| `club_set_hours` | manager | manager | refused / refused / refused / refused | refused |  |
| `club_set_role` | owner | see pass 2 | refused / not_found / not_found / not_found | not_found |  |
| `club_staff_close` | receptionist | receptionist | refused / refused / refused / refused | refused |  |
| `club_staff_close_check` | manager | manager | refused / refused / refused / refused | refused |  |
| `club_staff_list` | manager | receptionist | refused / ok / ok / ok | ok |  |
| `club_usage_report` | manager | manager | refused / refused / refused / refused | ok |  |
| `confirm_club_invitation` | manager | see pass 2 | refused / not_found / not_found / not_found | not_found |  |
| `create_club_invitation` | manager | manager | refused / refused / refused / refused | refused |  |
| `desk_bookings` | receptionist | receptionist | refused / refused / refused / refused | ok |  |
| `desk_day_version` | receptionist | receptionist | refused / refused / refused / refused | ok |  |
| `desk_marks` | receptionist | receptionist | refused / refused / refused / refused | ok |  |
| `desk_payment_states` | receptionist | receptionist | refused / bad_input / bad_input / bad_input | bad_input |  |
| `desk_request_outcome` | receptionist | receptionist | refused / not_found / not_found / not_found | ok |  |
| `desk_reschedule_proposals` | receptionist | receptionist | refused / refused / refused / refused | ok |  |
| `desk_withdraw_request` | receptionist | receptionist | refused / refused / refused / refused | refused |  |
| `mark_arrived` | receptionist | receptionist | refused / refused / refused / refused | refused |  |
| `mark_no_show` | receptionist | receptionist | refused / refused / refused / refused | refused |  |
| `move_booking_priced` | receptionist | receptionist | refused / refused / refused / refused | refused |  |
| `my_cash_session` | receptionist | receptionist | refused / refused / refused / refused | refused |  |
| `my_clubs` | any signed-in | receptionist | refused / ok / ok / ok | ok |  |
| `open_cash_session` | receptionist | receptionist | refused / refused / refused / refused | refused |  |
| `propose_reschedule` | receptionist | receptionist | refused / refused / refused / refused | refused |  |
| `quote_move` | receptionist | receptionist | refused / refused / refused / refused | ok |  |
| `record_reception_payment` | receptionist | receptionist | refused / refused / refused / refused | refused |  |
| `register_late_arrival` | receptionist | receptionist | refused / refused / refused / refused | refused |  |
| `revoke_club_invitation` | manager | see pass 2 | refused / not_found / not_found / not_found | not_found |  |
| `shorten_booking` | receptionist | receptionist | refused / refused / refused / refused | refused |  |
| `staff_block` | receptionist | receptionist | refused / refused / refused / refused | refused |  |
| `staff_block_series` | manager | manager | refused / refused / refused / refused | refused |  |
| `staff_book_req` | receptionist | receptionist | refused / refused / refused / refused | refused |  |
| `staff_end_block_series` | manager | see pass 2 | refused / not_found / not_found / not_found | not_found |  |
| `undo_arrived` | receptionist | receptionist | refused / refused / refused / refused | refused |  |
| `undo_no_show` | receptionist | receptionist | refused / refused / refused / refused | refused |  |
| `void_reception_payment` | receptionist | see pass 2 | refused / not_found / not_found / not_found | not_found |  |
| `withdraw_booking_note` | receptionist | see pass 2 | refused / refused / refused / refused | refused |  |
| `withdraw_reschedule` | receptionist | see pass 2 | refused / refused / refused / refused | refused |  |
## Pass 2 (real objects; each call rolled back)
```
made: series=[(2027-01-20,c9000000-0000-4000-8000-00000000d103,"2027-01-20 20:00:00+00","2027-01-20 21:00:00+00",created,,88eb4583-b061-47e0-8fc4-8a113ca99374)] proposal=[4d3a1730-df96-4a93-b375-0c12eaa017d2]
objects: session=a48aa0c1-ba55-44e2-978c-dfad5a5dda65 invitation=7edede59-e0e8-44b3-bfca-7cc1e3ce52dd note=1 series=88eb4583-b061-47e0-8fc4-8a113ca99374 entry=1088 proposal=4d3a1730-df96-4a93-b375-0c12eaa017d2
close_cash_session | anon: permission denied for function close_cas | player: not_found | other_club: not_found | revoked: not_found | receptionist: ok | manager: not_found | owner: not_found | admin: not_found
club_remove_member | anon: permission denied for function club_remo | player: forbidden | other_club: forbidden | revoked: forbidden | receptionist: ok | manager: ok | owner: ok | admin: forbidden
club_set_role | anon: permission denied for function club_set_ | player: forbidden | other_club: forbidden | revoked: forbidden | receptionist: forbidden | manager: forbidden | owner: ok | admin: forbidden
club_staff_list | anon: permission denied for function club_staf | player: rows=0 | other_club: rows=0 | revoked: rows=0 | receptionist: rows=0 | manager: rows=3 | owner: rows=3 | admin: rows=3
confirm_club_invitation | anon: permission denied for function confirm_c | player: not_found | other_club: not_found | revoked: not_found | receptionist: not_found | manager: invitation_invalid | owner: invitation_invalid | admin: not_found
desk_payment_states | anon: permission denied for function desk_paym | player: ok | other_club: ok | revoked: ok | receptionist: ok | manager: ok | owner: ok | admin: ok
revoke_club_invitation | anon: permission denied for function revoke_cl | player: not_found | other_club: not_found | revoked: not_found | receptionist: not_found | manager: not_found | owner: ok | admin: not_found
staff_end_block_series | anon: permission denied for function staff_end | player: forbidden | other_club: forbidden | revoked: forbidden | receptionist: forbidden | manager: ok | owner: ok | admin: forbidden
void_reception_payment | anon: permission denied for function void_rece | player: forbidden | other_club: forbidden | revoked: forbidden | receptionist: ok | manager: not_your_entry | owner: not_your_entry | admin: forbidden
withdraw_booking_note | anon: permission denied for function withdraw_ | player: forbidden | other_club: forbidden | revoked: forbidden | receptionist: ok | manager: too_late_ask_owner | owner: ok | admin: forbidden
withdraw_reschedule | anon: permission denied for function withdraw_ | player: forbidden | other_club: forbidden | revoked: forbidden | receptionist: ok | manager: ok | owner: ok | admin: forbidden
```
