# Decisions for Paul (0.9.0 club platform, 11 Dec; grouped, campaign II)

Only business and operating decisions are listed here; engineering choices are left out. None of them blocks development.

**"Blocks"** says which activation must wait for the decision: switching the feature on for a real club.

Already decided by Paul (10 Dec) and **not reopened** here:
- the approved directions:
  - staff-proposed rescheduling, subject to the player's acceptance;
  - shortening with financial safeguards;
  - private desk notes;
  - per-staff daily closing;
- late-arrival registration within the same Beirut day;
- opening hours and recurring closures, managed by owners and managers on both the website and the app.

17 decisions: the 15 of the first register, plus D-CU1 and D-CU2 (customer workspace, WS4).

## A. Ownership and platform access

| # | Question | Why it matters | Recommended | Main alternative | Effect | Blocks |
|---|---|---|---|---|---|---|
| OD-1 | Who assigns a club's **first** owner, and on what evidence? | 0140 leaves every club without an owner; owner-only work waits | **A MatchSlot platform admin approves each assignment, one club at a time, with a written reason** (contract, call, in person). The assignment is recorded in the access log. Implemented by draft 0150 (`admin_set_club_owner`): it refuses without a reason and refuses if the club already has an owner (a change of owner is the transfer workflow). In the pilot the platform admin is Paul. | Owners self-claim through an invitation | Security: ownership is the highest club right. No owner is assigned until Paul says so. | activation |
| OD-2 | May a club go live without an owner? | Ownerless clubs cannot settle refunds or see money reports | **New clubs: no. Existing clubs keep running until confirmed.** | Allow it indefinitely | Refunds wait while there is no owner | activation of new clubs |
| OD-3 | While a club has no owner, may MatchSlot support see its money pages? | Someone may need to answer a club's money question | **No** (only the emergency rules) | Read-only support access, logged | Privacy of club finances | no |
| D-A1 | May a MatchSlot admin change club data (audited), or only read? | Support versus separation of duties | **Read-only by default** (`club090.admin_club_changes = refused`; reviewer's recommendation) | Allowed with audit (the draft's current value) | **Since WS23 (11 Dec), D-A1 never covers money.** Recording, voiding or closing money and marking refunds are for club members only, whatever D-A1 says; a misspelt or missing setting is read-only. | activation |

## B. Roles and visibility inside a club

| # | Question | Why it matters | Recommended | Main alternative | Effect | Blocks |
|---|---|---|---|---|---|---|
| D-R1 | Three club roles: owner, manager, receptionist? | Decides who sees money and who manages staff | **Yes**, as in `PERMISSIONS.md` | Two roles (owner, staff), today's 0.8.0 behaviour | Money pages and refunds become owner-only; managers keep the desk and settings | activation |
| D-P1 | Do receptionists see customers' phone numbers? | They call no-shows | **Yes**, for the club's own customers only | Managers and owners only | Privacy | activation |
| D-M1 | How far back do managers see money? | Owners see 93 days | **Full 93 days** (reviewer) | Today and yesterday only (draft value 2) | Financial visibility | activation |
| D-CU2 | In a customer's history, do receptionists see each booking's price, paid and still owed? | The desk collects what is owed | **Yes, per booking only** (the same figures the desk's money day already shows them); no totals per customer, no reports | Managers and owners only | Financial visibility | customer workspace |

## C. Bookings and the desk

| # | Question | Why it matters | Recommended | Main alternative | Effect | Blocks |
|---|---|---|---|---|---|---|
| D-H2 | An hours change or closure that leaves future bookings outside the hours | Bookings must never silently disappear | **Allowed only after the manager confirms the exact number shown**; the bookings stay and are listed | Refuse such changes | Booking: affected bookings stay as they are | activation |
| D-N1 | How long may a no-show be undone? | Late players, wrong taps | **24 h**, any desk role | Managers only | — | activation |
| D-BN1 | How long are private desk notes kept? | Notes can hold personal details | **Text erased 400 days after the booking ends**; who wrote it and when are kept. Staff are told: no health, payment or ID details in notes. | Shorter (90 days) | Privacy | notes |
| D-CU1 | A walk-in who later makes a MatchSlot account: link the two histories? | The same person appears twice in Customers | **Never automatically.** Two separate entries until a linking feature with the player's consent exists. Phone matches are shown, not merged. | Merge by phone number | Privacy: a phone number typed by the desk is not proof of identity | no |

## D. Rescheduling

| # | Question | Why it matters | Recommended | Main alternative | Effect | Blocks |
|---|---|---|---|---|---|---|
| D-RS2 | Does a reschedule proposal hold the proposed time? | Fairness to other players versus certainty for this one | **No hold**: anyone may book it meanwhile. The player's acceptance then fails `slot_taken`, and the original booking stays. | Hold it for the proposal's life | Booking availability | rescheduling |
| D-RS1/RS3 | How long does a proposal live, and what if prices change? | — | **24 h** (10 min to 72 h), never past the original start. **A price change fails the acceptance**, and the desk proposes again. | Keep the proposal's price | Money: never a higher price without acceptance | rescheduling |
| D-RS4 | How is the player told about a proposal? | Push is off | **In-app notice now; push later**, with the push release | Email or SMS | — | rescheduling |

## E. Money

| # | Question | Why it matters | Recommended | Main alternative | Effect | Blocks |
|---|---|---|---|---|---|---|
| D-SH1 | Shortening when more was collected than the new price | Avoids refunds no one approved | **Refuse the shortening** (`collected_exceeds_new_price`); the owner refunds first, then shortens | Shorten and record a credit to refund later | Money: never an automatic refund | shortening |
| D-SC1 | After a per-staff daily close, may anything be corrected or reopened? | A closed drawer must not quietly change | **No reopening.** Corrections go into the next drawer and are labelled as such; the owner sees both | Owner may reopen, audited | Money: closed totals never change | staff close |

**No contradictions found** between these decisions and those recorded earlier (`DECISIONS.md`, `ROLES-AND-EMERGENCY-9DEC.md`).

**Changes since the first register (11 Dec):**
- OD-1: "Paul only" became "a platform admin, per club, with reason and audit", as the campaign asks. In the pilot that admin is Paul.
- D-A1: no longer covers money (WS23 defect fix).
- D-CU1 and D-CU2 are new.

D-H3 (who sets hours) was decided by Paul on 10 Dec as "managers and owners", which matches the draft.
