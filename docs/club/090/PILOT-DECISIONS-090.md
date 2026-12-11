# 0.9.0 pilot: the product decisions left for Paul (campaign III, WS28)

These are business decisions only; implementation details are not listed. Paul approved six directions on 11 Dec (campaign III, WS3); they are **recorded as decided** and not asked again:
- first owners assigned individually by a MatchSlot admin, with a written reason and an audit record;
- no automatic promotion of existing staff;
- admin status alone records no club money; money depends on club membership and role;
- deleted accounts are not active customers;
- history stays available to authorized users;
- one phone rule shared by the website and the app.

## Decided by Paul, 11 Dec (scope freeze inputs)

Approved as recommended; wording as approved. Implemented in the drafts and recorded in `PERMISSIONS.md` (the
authorization matrix) and `SPEC-AND-ACCEPTANCE-DECISIONS-090.md` (specification amendment and acceptance criteria).

| # | Decision | Where enforced | Evidence |
|---|---|---|---|
| D-A1 (**decided**) | Platform administrators have **read-only** access to club operational records. Explicit platform responsibilities (onboarding, publication, moderation, initial owner assignment) remain available. No financial operation is permitted solely because of platform-admin status. | 0140 records `club090.admin_club_changes = refused` (missing or misspelt = read-only too); money writes use `club_member_can` (WS23); platform duties keep `is_admin()` with a reason and an access-log row | `test.sh` S3–S6, `access_matrix.sh` (decided value for every caller, then allowed/missing/misspelt for the admin), `portal.sh` B1 |
| D-R1 (**decided**) | Three distinct club roles: **owner, manager, receptionist**, enforced at the database and API levels, not merely in the UI. | 0140 `club_staff.role`, `require_club_rank` / `require_club_member_rank` in every RPC and write policy | `access_matrix.sh` (every path × every caller), `team.sh`, `perm_races.sh` |
| D-P1 (**decided**) | Receptionists may access customer phone numbers for legitimate customers of **their own club only**. No global player directory or cross-club access. | 0151 `club_customers` / `club_find_bookings`: rank ≥ 1 at that club, rows from that club's bookings only; `profiles` stays readable only by its owner (0001) | `customers.sh`, `access_matrix.sh` (other club's staff refused) |
| D-M1 (**decided**) | Managers may view **93 days** of their own club's financial history, the same visibility period as owners. This does not grant owner-only correction, refund or waiver permissions. | 0141 `club_policy_int('manager_money_days')` = 93 (counted in club days); `owner_money_entry` stays rank 3 | `test.sh` P4z, S1, S1b, S2; control `utcday` |
| OD-2 (**decided**) | A **new club cannot be published without an assigned owner**. Existing ownerless clubs may continue operating during the transition, but must be identified for onboarding resolution. | 0153: the owner is a required onboarding item for a real club; approval and publication refuse without it; `admin_clubs_onboarding` lists ownerless clubs and what waits for an owner | `onboarding.sh` N4, N4b, E3, E4 |

Resolved later the same day: OD-3, payouts and the owners' window (below).


## Decided by Paul, 11 Dec (second set, after the review of #435)

| # | Decision (as approved) | Where enforced | Evidence |
|---|---|---|---|
| D-A1b | Platform administrators may configure a **new club before approval**: identity, contact, location, courts, prices, hours and photos. This is onboarding assistance, not general club operational authority. | 0153 `club_setup_*`: an explicit list of set-up operations (`set_club_contact`, `update_club_settings`, `club_set_hours`, `set_club_base_prices`, `set_club_venue`, the media checks, courts and price rules written directly, the club's own columns), each logged `onboarding: <item>`, only while `approved_at` is null (read FOR SHARE). Never staff, desk or money. | `setup_boundaries.sh` S1–S13, D2; `setup_races.sh` R1–R2; control `generic` |
| OD-3 | Platform administrators may read **platform fees, settlements** and information necessary for legitimate platform support. Unrestricted access to internal club cash drawers, customer financial histories and staff financial activity is not permitted by admin status alone. | `club_member_rank_at_least`: `club_period_report`, `club_period_totals`, `club_money_day`, `my_cash_session`, `club_staff_close`, `club_customer_bookings`, `club_booking_ledger` are members-only; the money CSV follows (`my_clubs`, then the report). Platform reads unchanged: `payments_summary`, `payments_list`, `refunds_due`, `club_balances`, `fee_refunds_due`, `desk_payment_states` (online payment state). | `setup_boundaries.sh` F1–F6; `access_matrix.sh` (memberread); `portal.sh` C0; control `od3` |
| PAY | Platform-to-club **payouts** are a separate MatchSlot responsibility, not a club ledger correction. The infrastructure stays; **payout recording is disabled** for the initial pilot while online payments are off. | 0141 `club_payouts_switch`: a signed-in payout is refused (`payouts_disabled`) unless `club090.payout_recording` is exactly `on` (its own later authorization). | `setup_boundaries.sh` F7–F8; `run.sh` 105w0 |
| D-M1b | Managers read the **last 93 club days** of financial history. Owners can access **older history in periods of up to 93 days**. Financial correction permissions remain owner-only. | 0141 `club_period_report`: managers from `today − 92`; owners any period, each request ≤ 93 days (`bad_range`); `owner_money_entry` rank 3. | `test.sh` P4z, S1, S1b, M14; `staff_close.sh` P2 |

Also from the review: approval, `admin_set_club_published` and the direct publication guard share one readiness answer (`club_publish_blockers`, owner included for a new real club, holding courts, prices and staff FOR SHARE); the clubs in service before 0.9.0 keep the transition exception (`in_service_before_090`, set by the backfill only). An admin cannot assign themselves the first owner (`self_assignment`) or approve a transfer to themselves (`self_approval`).

## The questions as they were put (kept for the record)

| # | Question | Recommended | Main alternative | Why it matters | Blocks the pilot? | Safe to defer? |
|---|---|---|---|---|---|---|
| D-A1 | May a MatchSlot admin change a club's data (hours, prices, courts, bookings), audited, or only read it? | **Only read.** The club changes its own data; Paul acts through the owner. | Allowed, audited (the draft's current value) | Separation of duties. Money is excluded either way. | **Yes**: it is one setting, and it must have a value | No |
| D-R1 | Three roles (owner, manager, receptionist)? | **Yes** | Two roles, as in 0.8.0 | Who sees money and manages staff | **Yes** | No |
| D-P1 | Do receptionists see customers' phone numbers? | **Yes**, for their own club only | Managers and owners only | They call no-shows and late players | **Yes** | No |
| D-M1 | How many days back do managers see money? | **93 days**, the same as owners | Today and yesterday (draft value 2) | Managers run the club day to day | **Yes** (setting) | No |
| OD-2 | May a new club go live without an owner? | **No**. Existing clubs keep running until an owner is assigned. | Allow it | Without an owner, refunds and staff roles wait | **Yes** (the onboarding rule assumes "no") | No |
| OD-3 (**decided 11 Dec**, see above) | While a club has no owner, may MatchSlot support read its money pages? | **No** | Read-only access, logged | Privacy of club finances. Today the money reports admit an admin and `club_staff_close` does not; the decision makes them consistent. | No | Yes, until a real support case |
| D-CU2 | In a customer's history, do receptionists see price, paid and still owed per booking? | **Yes, per booking only** | Managers and owners only | The desk collects what is owed | No (draft value = recommended) | Yes |
| D-N1 | How long may a no-show be undone? | **24 h** | Managers only | Late players, wrong taps | No (draft value = recommended) | Yes |
| D-H2 | An hours change that leaves future bookings outside the new hours | **Allowed only after the exact number is confirmed**; the bookings stay | Refuse such changes | Bookings never disappear silently | No (draft value = recommended) | Yes |
| D-SH1 | Shortening when more was collected than the new price | **Refuse**; the owner refunds first | Shorten and record a credit | No automatic refund | No (draft value = recommended) | Yes |
| D-SC1 | After a per-staff close, reopen? | **No**. Corrections go into the next drawer. | Owner may reopen, audited | Closed totals never change | No (draft value = recommended) | Yes |
| D-BN1 | How long are desk notes kept? | **400 days** after the booking | 90 days | Personal details in notes | No: the erase job is not yet running | Yes, until 400 days after the first note |
| D-RS1–RS4 | Reschedule proposals: no hold; 24 h; a price change fails the acceptance; in-app notice | as recommended | — | Fairness and price safety | No (draft values = recommended) | Yes |
| D-CU1 | Link a walk-in to the player's later account? | **Never automatically** | Merge by phone | A typed phone number is not proof of identity | No | Yes |

**All five answers were given on 11 Dec** (above). Every other decision has a draft value equal to the recommendation; Paul can accept them all in one sentence.

## Explicitly outside the pilot (not decisions now)

- **Online payments.** Off in the code, the build guard, the OTA guard and on the server.
- **Push notifications.** Off on the server (`push_delivery`) and blocked by the build guard.
- **Store text** for club mode (Aux, §B of `docs/native/READINESS-AND-DECISIONS-090.md`).
- **The P-PRIV answer** (Device ID linkage). It matters only when push is enabled.
