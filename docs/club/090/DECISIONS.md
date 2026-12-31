# MatchSlot 0.9.0 — club workspace: decisions for Paul

**11 Dec: D-R1, D-A1, D-P1, D-M1 (and OD-2) are decided by Paul** — see `PILOT-DECISIONS-090.md` ("Decided by Paul,
11 Dec"); D-A1 and D-M1 as recommended (read-only; 93 days), not as in the earlier draft values below. The drafts carry
the decided values. None of this reaches staging or live until a migration is authorized.

| # | Question | Recommended | If you choose otherwise |
|---|---|---|---|
| D-R1 (**decided 11 Dec**) | Three club roles: owner, manager, receptionist (PERMISSIONS.md)? | Yes, as in the table | Two roles (owner, staff) = today's 0.8.0 behaviour; drop 0140 |
| RM0 | Does the pilot club record desk payments in MatchSlot at all? | Yes, optional: the club can keep using its own till; nothing breaks if no payment is ever recorded (overview says "not recorded") | No: hide the Money section; 0141 not applied |
| RM6 | A booking cancelled INSIDE the cut-off: does it still owe the court price? | Yes (owes; the desk can waive it as owner) | Owes nothing: one line in `booking_money` |
| RM7 | A no-show owes the court price? | Yes | Owes nothing |
| RM5 | A receptionist may undo their own payment within 24 h while their drawer is open; anything else goes to the owner | Yes | Owner only, always |
| RM9 | Closing a drawer with a difference needs a note | Yes | No note |
| D-A1 (**decided 11 Dec**) | Platform admin passes club gates for changes (audited) | Keep for the pilot (support), review before a second club | Reads only for admin |
| D-P1 (**decided 11 Dec**) | Receptionists see customer phone numbers (Customers, Money) | Yes (they call no-shows) | Managers and owners only |
| D-M1 (**decided 11 Dec**) | Managers see money for yesterday and today only; owners 93 days | Yes | Managers see the full period |
| RM11 | An owner's **cash** refund: is it paid from a reception drawer? (review 10 Dec) | Open. Draft value `outside_drawers` = the behaviour before the review: no drawer changes; if the cash does leave a drawer, that drawer closes short and needs a note | `drawer`: the owner names the open drawer the cash leaves; that drawer's expected total goes down and it closes even. Setting `club090.cash_refund_source`; both tested (money_races S3) |
| D-H1 | Opening hours (draft 0143, 10 Dec): a weekly schedule with several intervals a day and date exceptions (holidays, special days), opt-in per club; a club without one keeps its single open/close pair | Yes | Single pair only (today); drop section A of 0143 |
| D-H2 | An hours change or closure that would leave future bookings outside the hours | Allowed only when the manager confirms the exact number shown (the bookings are listed); they are **kept** as they are, still payable and cancellable, and flagged for the desk to call | Refuse any such change until those bookings are moved or cancelled by hand |
| D-H3 | Who sets hours, closures and recurring blocks | Manager and owner (single blocks stay with every desk role, as today) | Owner only |
| D-N1 | Undoing a no-show (the player came late, or a wrong tap) | Any desk role, within 24 h of marking it (`club090.no_show_undo_hours`) | Manager and owner only |
| D-C1 | Check-in ("Arrived") | Any desk role, on the day; an arrived booking cannot be a no-show | No check-in state (today) |

RM1–RM4, RM8, RM10 are unchanged from PR #287 (USD only, no conversion, partial payments, no overpayment, refunds by
the owner, a price change moves the amount owed).

## Reviewer's recommendations (10 Dec): not Paul's approval

The reviewer recommends: three roles (D-R1 yes); optional desk recording (RM0 optional); late cancellations and
no-shows stay owed, never charged online automatically (RM6, RM7 yes); a receptionist corrects their own eligible
payment within 24 h while the drawer is open (RM5 yes); a note for any drawer difference (RM9 yes); **platform
administrator access read-only by default (D-A1: differs from the draft, which lets admins change, audited)**;
receptionists see relevant customer contacts (D-P1 yes); **managers see the full 93-day money report (D-M1: differs
from the draft's 2 days)**.

The two rules stay isolated as settings (a decision is a setting, not a code change):
- D-M1 (decided 11 Dec: 93): `app_settings` `club090.manager_money_days` (default 93 in 0141; was 2). Tested both ways.
- D-A1 (decided 11 Dec: read-only): `app_settings` `club090.admin_club_changes` (0140 records `refused`; was `allowed`). **Fails
  closed** (review 10 Dec): only the exact value `allowed` lets an admin change club data; a missing or misspelt value
  means read-only. With `refused` (decided), every
  change path refuses the admin: `club_can` and the membership functions (role, removal, invitations); checked by
  `access_matrix.sh` (360 calls since 10 Dec: also the media route's checks, direct table writes and the 0.8.0
  functions that let an admin through on their own; 18 of those were bypasses before the fix).
  **What MatchSlot keeps under `refused` (for your approval):** creating a club; publishing or unpublishing it; its
  service fee, payment mode and demo flag; recording a payout; assigning an owner; approving an ownership transfer.
  **Refused under `refused`:** everything else an admin could change, including renaming a club, its booking cap
  (`max_upcoming_bookings`), its images, and adding or removing staff directly (owners invite instead). Say if any of
  these should stay MatchSlot's.

## Shortening a booking (draft 0148, 10 Dec night): the money policy, to decide BEFORE anything is automatic

| # | Question | Draft value (implemented) | Other options (NOT implemented) |
|---|---|---|---|
| D-SH1 | Money already collected is MORE than the shortened booking's new price | **Refuse** the shortening (`collected_exceeds_new_price`); nothing changes. The owner first records what is given back (an owner refund entry), then shortens. No automatic refund or adjustment, ever, under this value. | (a) shorten and leave a refund due that the owner settles (`refund_due` on the booking); (b) shorten and keep the money as a credit for a later booking; (c) shorten only before any payment. Each needs its own tests before it can be chosen. |
| D-SH2 | Money collected is at most the new price | The amount still owed becomes new price − collected (automatic: no money moves) | — |
| D-SH3 | An app booking with an online court payment | Cannot change length (`paid_length_change`), as for moves today | — |
## Staff-proposed rescheduling (draft 0149, 10 Dec night): values in the draft, for Paul to confirm

| # | Question | Draft value |
|---|---|---|
| D-RS1 | How long a proposal stays open | 24 h unless the desk says otherwise (10 min to 72 h), and never past the original booking's start or the proposed start |
| D-RS2 | Does a proposal hold the proposed time? | No. Anyone may book it meanwhile; the acceptance then fails (`slot_taken`) and the original booking stays. (Holding it would block other players for up to 72 h.) |
| D-RS3 | The club's prices change before the player accepts | The acceptance fails (`price_changed`); the desk proposes again at the new price. The player never accepts a price they were not shown. |
| D-RS4 | Telling the player | Not wired in this draft: an in-app notice when a proposal is made, accepted, declined, failed or expired (push is off in 0.8.0). Follow-up. |
