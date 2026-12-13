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

## Decided by Paul, 11 Dec (scope freeze inputs)

Approved as recommended; wording as approved. Implemented in the drafts and recorded in `PERMISSIONS.md` (the
authorization matrix) and `SPEC-AND-ACCEPTANCE-DECISIONS-090.md` (specification amendment and acceptance criteria).

| # | Decision | Where enforced | Evidence |
|---|---|---|---|
| D-A1 (**decided 11 Dec**, see above) | Platform administrators have **read-only** access to club operational records. Explicit platform responsibilities (onboarding, publication, moderation, initial owner assignment) remain available. No financial operation is permitted solely because of platform-admin status. | 0140 records `club090.admin_club_changes = refused` (missing or misspelt = read-only too); money writes use `club_member_can` (WS23); platform duties keep `is_admin()` with a reason and an access-log row | `test.sh` S3–S6, `access_matrix.sh` (decided value for every caller, then allowed/missing/misspelt for the admin), `portal.sh` B1 |
| D-R1 (**decided 11 Dec**, see above) | Three distinct club roles: **owner, manager, receptionist**, enforced at the database and API levels, not merely in the UI. | 0140 `club_staff.role`, `require_club_rank` / `require_club_member_rank` in every RPC and write policy | `access_matrix.sh` (every path × every caller), `team.sh`, `perm_races.sh` |
| D-P1 (**decided 11 Dec**, see above) | Receptionists may access customer phone numbers for legitimate customers of **their own club only**. No global player directory or cross-club access. | 0151 `club_customers` / `club_find_bookings`: rank ≥ 1 at that club, rows from that club's bookings only; `profiles` stays readable only by its owner (0001) | `customers.sh`, `access_matrix.sh` (other club's staff refused) |
| D-M1 (**decided 11 Dec**, see above) | Managers may view **93 days** of their own club's financial history, the same visibility period as owners. This does not grant owner-only correction, refund or waiver permissions. | 0141 `club_policy_int('manager_money_days')` = 93 (counted in club days); `owner_money_entry` stays rank 3 | `test.sh` P4z, S1, S1b, S2; control `utcday` |
| OD-2 (**decided 11 Dec**, see above) | A **new club cannot be published without an assigned owner**. Existing ownerless clubs may continue operating during the transition, but must be identified for onboarding resolution. | 0153: the owner is a required onboarding item for a real club; approval and publication refuse without it; `admin_clubs_onboarding` lists ownerless clubs and what waits for an owner | `onboarding.sh` N4, N4b, E3, E4 |

Resolved later the same day: OD-3, payouts and the owners' window (below).


## Decided by Paul, 11 Dec (second set, after the review of #435)

| # | Decision (as approved) | Where enforced | Evidence |
|---|---|---|---|
| D-A1b | Platform administrators may configure a **new club before approval**: identity, contact, location, courts, prices, hours and photos. This is onboarding assistance, not general club operational authority. | 0153 `club_setup_*`: an explicit list of set-up operations (`set_club_contact`, `update_club_settings`, `club_set_hours`, `set_club_base_prices`, `set_club_venue`, the media checks, courts and price rules written directly, the club's own columns), each logged `onboarding: <item>`, only while `approved_at` is null (read FOR SHARE). Never staff, desk or money. | `setup_boundaries.sh` S1–S13, D2; `setup_races.sh` R1–R2; control `generic` |
| OD-3 | Platform administrators may read **platform fees, settlements** and information necessary for legitimate platform support. Unrestricted access to internal club cash drawers, customer financial histories and staff financial activity is not permitted by admin status alone. | `club_member_rank_at_least`: `club_period_report`, `club_period_totals`, `club_money_day`, `my_cash_session`, `club_staff_close`, `club_customer_bookings`, `club_booking_ledger` are members-only; the money CSV follows (`my_clubs`, then the report). Platform reads unchanged: `payments_summary`, `payments_list`, `refunds_due`, `club_balances`, `fee_refunds_due`, `desk_payment_states` (online payment state). | `setup_boundaries.sh` F1–F6; `access_matrix.sh` (memberread); `portal.sh` C0; control `od3` |
| PAY | Platform-to-club **payouts** are a separate MatchSlot responsibility, not a club ledger correction. The infrastructure stays; **payout recording is disabled** for the initial pilot while online payments are off. | 0141 `club_payouts_switch`: a signed-in payout is refused (`payouts_disabled`) unless `club090.payout_recording` is exactly `on` (its own later authorization). | `setup_boundaries.sh` F7–F8; `run.sh` 105w0 |
| D-M1b | Managers read the **last 93 club days** of financial history. Owners can access **older history in periods of up to 93 days**. Financial correction permissions remain owner-only. | 0141 `club_period_report`: managers from `today − 92`; owners any period, each request ≤ 93 days (`bad_range`); `owner_money_entry` rank 3. | `test.sh` P4z, S1, S1b, M14; `staff_close.sh` P2 |

Also from the review: approval, `admin_set_club_published` and the direct publication guard share one readiness answer (`club_publish_blockers`, owner included for a new real club, holding courts, prices and staff FOR SHARE); the clubs in service before 0.9.0 keep the transition exception (`in_service_before_090`, set by the backfill only). An admin cannot assign themselves the first owner (`self_assignment`) or approve a transfer to themselves (`self_approval`).

## A. Ownership and platform access

| # | Question | Why it matters | Recommended | Main alternative | Effect | Blocks |
|---|---|---|---|---|---|---|
| OD-1 | Who assigns a club's **first** owner, and on what evidence? | 0140 leaves every club without an owner; owner-only work waits | **A MatchSlot platform admin approves each assignment, one club at a time, with a written reason** (contract, call, in person). The assignment is recorded in the access log. Implemented by draft 0150 (`admin_set_club_owner`): it refuses without a reason and refuses if the club already has an owner (a change of owner is the transfer workflow). In the pilot the platform admin is Paul. | Owners self-claim through an invitation | Security: ownership is the highest club right. No owner is assigned until Paul says so. | activation |
| OD-2 | May a club go live without an owner? | Ownerless clubs cannot settle refunds or see money reports | **New clubs: no. Existing clubs keep running until confirmed.** | Allow it indefinitely | Refunds wait while there is no owner | activation of new clubs |
| OD-3 (**decided 11 Dec**, see above) | While a club has no owner, may MatchSlot support see its money pages? | Someone may need to answer a club's money question | **No** (only the emergency rules) | Read-only support access, logged | Privacy of club finances | no |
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

## F. Review of #435, round 2 (11 Dec night): implemented as stated; Paul to confirm or change

| # | Question | Why it matters | Implemented (recommended) | Main alternative | Blocks |
|---|---|---|---|---|---|
| PD-M2 | A receptionist or manager cannot see money older than 93 club days (D-M1 applied to every read). Who collects a debt older than that? | Old no-show debts | **The owner** (sees any period); the desk sees the visit without money | Show "still owed" (only) to the desk for any date | pilot |
| PD-P1 | Who processes a walk-in guest's removal request? | Privacy compliance without app accounts | **The club's owner or manager, or MatchSlot** (with a request reference and reason; logged; never while money is open or a booking is ahead) | Owner only; or MatchSlot only | pilot |
| PD-P2 | Retention of a club's accounting records (bookings, ledger, drawers) after a booking or after a club leaves | Legal obligation vs minimisation | **To be set with legal advice**; nothing deleted automatically meanwhile | — | commercial launch |
| PD-P3 | Privacy policy amendments and club departure rules (`PRIVACY-AND-RETENTION-090.md` §4–§5) | The policy must describe the desk records | **Approve the text for legal review**; departure built only after PD-P2 | — | commercial launch |
| PD-F1 | dfx-090-club.1: B4 is 120 min ($72) with two $36 cash entries; customer phones in Ofcom's drama range (+44 7700 900xxx), so K7's three spellings are `+44`, `0044` and Arabic-Indic | A literal double charge on $36 is refused by the desk (`more_than_owed`); no Lebanese number can be proven unassigned | **As implemented** (Aux to confirm on #432) | Keep a $36 B4 with one entry | device sessions |
| PD-R1 | Platform-wide lists (balances, monthly payments, owner preflight) and every read leave out device-test fixture clubs; a retired fixture is excluded for every caller including an admin | Synthetic data must not reach commercial figures | **As implemented** | Show fixtures to admins, labelled | device sessions |
