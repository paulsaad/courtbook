# Onboarding rehearsal, 15 steps (Campaign IV, WS18)

Each step is rehearsed locally on a scratch copy of club090 by the suites named. Paul's checklist is at the end.
- **Club:** "Byblos Courts" (`zz-onboard`) in the portal journeys, plus the onboarding suite's own clubs.
- **Run:** `PSQL="sudo -u postgres psql" bash supabase/tests/club090/onboarding.sh` (database) and `portal.sh`
  (browser, O1–O6, G-UI).
- **Results:** the results table at the exact head is in the final qualification report on #439.

| # | Step | Who | Proof (local) |
|---|---|---|---|
| 1 | Create the club: hidden, not approved, state "draft" | MatchSlot admin | onboarding.sh N1, N1b |
| 2 | Identity, location (town, address or map link, map point), contact phone | admin before approval, then the owner | N2; portal O3 |
| 3 | Opening hours and booking lengths; malformed values refused, nothing kept | admin or owner | N3 |
| 4 | Courts per sport | owner (or admin before approval) | N4; portal O3 |
| 5 | A price for every court, day and start time; a gap is named exactly | owner | N4, N11; portal O1, O4 |
| 6 | Booking rules: cancellation cut-off 0–168 h, slot grid | owner | N3 |
| 7 | First owner, assigned by MatchSlot with a written reason; an interrupted assignment leaves no owner | admin (0150) | N5, N5b; first_owner.sh |
| 8 | Team: the owner invites a manager and receptionists; a manager can invite reception only | owner, manager | portal T6; access_matrix.sh |
| 9 | Approval: refused while an item is missing; requires a reason; recorded (who, when, why); the table cannot be written around it | admin | N4b, N6, N6b; setup_races R1–R2 |
| 10 | Not yet published: no booking at all, not even at the desk | — | N7, N7b |
| 11 | Publish: visible to players; first publication recorded; the old switch cannot skip approval | admin | N8, N9; portal O5–O6 |
| 12 | A player finds it and books; the desk sees the booking | player, receptionist | portal O6, P1–P2; matrix_races X9 |
| 13 | The desk takes the money and closes the drawer even | receptionist | portal (desk), money_races R2, matrix_races X1, X12 |
| 14 | Temporarily hidden with a reason; bookings stay; republished; losing a required item blocks republication | admin | N10, N11, N12 |
| 15 | After approval MatchSlot cannot change the club's data or read its money (D-A1, OD-3) | admin | N10b; money_visibility.sh |

## Paul's checklist for the first real club (print it)

**Before anything in MatchSlot**
- [ ] Contract or written agreement signed (legal: `CLUB-DEPARTURE-PROPOSAL.md` §legal).
- [ ] Owner identified in person; their MatchSlot account email confirmed.
- [ ] Club details collected:
  - [ ] the exact name;
  - [ ] the town;
  - [ ] the address or map link;
  - [ ] the map point;
  - [ ] the phone players can call.
- [ ] Courts collected: each court's name and sport.
- [ ] Opening hours collected, with booking lengths.
- [ ] A price for every court, day and hour.
- [ ] Cancellation cut-off collected.
- [ ] The club records desk payments in MatchSlot? (RM0) Yes / No.

**In MatchSlot**
- [ ] Steps 1–6 entered; the onboarding panel shows nothing required missing.
- [ ] First owner assigned with a written reason (step 7).
- [ ] The owner has invited at least one receptionist (step 8).
- [ ] Approval written and given (step 9).
- [ ] Booked once on your own phone before publishing? This is not possible: unpublished clubs take no booking. Book
      right after publishing, then cancel (steps 11–12).
- [ ] One desk payment recorded and voided, and a drawer opened and closed even, by the receptionist with you
      (step 13).

**After**
- [ ] A backup run that day (OPERATIONS-CAMPAIGN-IV.md, WS22).
- [ ] The owner knows that money older than 93 club days is owner-only, and that removals of walk-in details are done
      by booking, never by name.
