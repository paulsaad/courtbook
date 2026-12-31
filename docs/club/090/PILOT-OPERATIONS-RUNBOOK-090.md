# Commercial pilot: operations runbook (WS6, 13 Dec)

**For the production pilot, once 0.9.0 is on live (register D).** Nothing here is authorized yet. Every rule quoted is
enforced by the database at the 0.9.0 stage, and every rule has a local proof, named in brackets. This runbook gathers in
one place:
- `ONBOARDING-FIRST-LEBANESE-CLUB.md` (the 10 onboarding steps);
- `FIRST-OWNER-ONBOARDING.md`;
- `OPERATIONS-CAMPAIGN-IV.md` (drawer, exceptions, monitoring);
- Paul's decisions of 11 and 12 Dec.

## 1. Club onboarding (Paul, as MatchSlot admin, on the website)

Follow `ONBOARDING-FIRST-LEBANESE-CLUB.md`, steps 1–10. The checkpoints that cannot be skipped are enforced:

| Checkpoint | Enforced by | Proof |
|---|---|---|
| A new club starts as a hidden draft and cannot take a booking, not even at the desk, until MatchSlot approves it | `bookings_need_approved_club`, `clubs_new_club_record` | `onboarding.sh` |
| Set-up by the admin only before approval; each step named and logged; never desk, staff or money | `club_setup_*` (D-A1b) | `setup_boundaries.sh` S1–S13, `setup_races.sh` |
| A price for every court, day and start time before approval; the panel names the missing one | `clubs_prices_stay_complete`, `price_rules_stay_complete`, `club_publish_blockers` | `onboarding.sh`, `test.sh` |
| The first owner is assigned by MatchSlot with a written reason; never self-assigned; never automatic | `admin_set_club_owner` (0140) | `first_owner.sh` (29 checks) |
| No publication without an owner (OD-2) and without approval | `admin_approve_club`, `admin_set_club_published` | `onboarding.sh` N4, N4b |
| Hiding a club keeps its bookings valid | `admin_set_club_published(false, reason)` | `onboarding.sh` |

**Before go-live with each club, check by hand:**
1. The address and map point.
2. The time zone (`Asia/Beirut`).
3. The slot grid matches the club's real lengths.
4. The cancellation cut-off agreed with the club.
5. A test booking and cancellation from a player phone (step 10).

## 2. Club configuration (what each setting does, and who may change it)

| Setting | Who | Rules | Proof |
|---|---|---|---|
| Opening hours (weekly) and dated closures / special hours | manager, owner (rank ≥ 2) | One change at a time per club. A **dry run** lists the bookings a change would leave outside the hours. Applying needs the club to acknowledge exactly that number (`bookings_outside_new_hours`). Existing bookings are never touched | `overview_hours.sh`, `hours_races.sh` (13/13) |
| Prices | manager, owner | Complete for every court, day and start (a gap is refused). A booking keeps the price that was accepted. A changed price never alters a booking silently (`price_changed`, 0130); a desk change of price is a ledger entry (`record_price_change`) | `staging_smoke` S3q–S3u, `finance_examples.sh` |
| Cancellation cut-off | manager, owner | Each booking keeps its snapshot; the lesser of snapshot and current applies (0127) | `cancel_cause.sh`, `staging_cancel` |
| Staff invitations | owner: managers and receptionists; manager: receptionists | An invitation expires after **72 hours**. Accepted, it waits for the inviter's confirmation for at most 7 days. At most 20 open per club. Revocable | `team.sh` |
| Roles | owner only (manager ↔ receptionist); an owner changes only through a transfer | A club always keeps an owner (`club_keeps_an_owner`). Removing or demoting takes effect on the member's next call. Open pages notice within a minute. Every change is in the access log | `team.sh`, `perm_races.sh`, portal P2-R |
| Ownership transfer | owner requests; the new owner accepts; **MatchSlot approves** with a reason | Expires after 7 days. No self-approval | `setup_boundaries.sh` P1–P5 |
| Online payments | nobody (off for the pilot) | `REAL_PROVIDERS = []`; no non-demo club `fee_online`; payouts recording off | §4 of `WEBSITE-REVIEW-090.md` |

## 3. Money, reporting, audit and privacy

| Need | Where | Rules | Proof |
|---|---|---|---|
| Daily cash | the receptionist's own drawer | Open with a float; collect; void within 24 h; close with a blind count; a difference needs a note. Expected = float + cash − voids − refunds that name the drawer. An orphaned drawer is closed by the owner, logged (D1) | `conservation.sh`, `reconcile.sh`, `decisions.sh` D1 |
| Corrections | owner only | Refund, waiver, adjustment: each a new ledger entry with a reason. Nothing is ever edited (`club_ledger_immutable`) | `money_examples.sh`, `money_races.sh` |
| Reports | manager: the last 93 club days; owner: any period, up to 93 days per request (D-M1) | `club_period_report`, `club_usage_report`, `/staff/<slug>/reports/csv` | `finance_report.sh`, `money_window_time.sh` (60 instants), `staff_close.sh` |
| Audit trail | — | Access log (`club_access_log`, immutable): roles, invitations, transfers, owner closures, admin set-up. Desk history (`booking_desk_events`, `booking_changes`): every arrival, no-show, late arrival, move, shorten, cancel, with who and when. Admin reads of a club's desk: `admin_support_access` | `audit.sh`, `desk_history.sh`, route matrix I5c |
| Customer data | receptionist and up, own club only (D-P1) | Phone search by digits; nothing about a customer is kept in the address or the browser; removal of a walk-in's details on request (owner, manager or MatchSlot; identity code; never while money is open or a booking is ahead) | `customers.sh`, `privacy.sh`, `privacy_races.sh`, portal P2-B |
| Retention | — | Notes purged on account closure; retention maintenance and health functions are server-only. **PD-P2 (legal) open:** retention of accounting records; nothing is deleted automatically meanwhile | `booking_notes.sh` |

## 4. Incidents (what happens, what to do)

| Incident | What the system guarantees | What to do | Who |
|---|---|---|---|
| **"Double booking" reported** | Impossible in the database: one active booking per court and time (exclusion constraint). Every write takes the court lock. Concurrency proved (`contention.sh` 91, `matrix_races.sh`) | Open the booking's desk history: it is almost always two courts or two times. If two bookings truly overlap, **stop the desk for that court** and report it to Main as a P1 with both booking ids; never delete either | desk → Paul → Main |
| **Website or database down** | Nothing can be recorded; nothing is lost that was confirmed | The desk keeps a paper list (name, phone, court, time, amount, cash or card). When service is back, record the bookings, then the payments. Payments carry the time they are entered (E1, server time only) | desk; Paul informs players if over 30 min |
| **Supabase incident** | Point-in-time state is in Supabase; the verified backup is the second line | Check Supabase status. Do not restore over live (BACKUP-OPERATIONS-090.md §6, §8). Freeze writes if data loss is suspected | Paul |
| **Notifications not arriving (in-app Bell)** | Booking notices are queued and retried (0119). Confirmations have a ledger and recovery (0123): exactly one per booking. Nothing silent: failures are recorded | `notices_health` (read only): notices lost in 24 h, waiting over 30 min, failed every attempt. A booking is valid whether or not its notice arrived | Paul runs the check; Main reads it |
| **Push** | Off for the pilot | none | — |
| **Incorrect price discovered** | A booking keeps its accepted price; the price table change applies to new bookings only | Fix the price table (manager or owner). For a booking already charged wrongly, the owner makes a refund or adjustment with a reason. Never edit the booking's price | owner |
| **Court out of order** | A block cannot cover a booking | Cancel the affected bookings as the club (club cause: nothing owed, any payment owed back), or propose a reschedule (0149); then block the court | manager |
| **Staff member leaves** | Removal takes effect at once; their open drawer is closed by the owner (D1) | Owner: close their drawer with the count, then remove them | owner |
| **A wrong owner was assigned** | Every assignment is logged with its reason | MatchSlot corrects it through the same function (never self) | Paul |
| **Player dispute about a cancellation** | The rules are the booking's snapshot | Read the booking's history and the cut-off; the owner may waive with a reason | owner |
| **Suspected data exposure** | The database enforces every permission (`db_enforcement.sh`) | Stop and report to Main with the page address and time. Do not screenshot customer data into chats | anyone → Paul → Main |

**Severity:**
- **P1:** money wrong, data exposed, or bookings blocked for a club. Paul immediately; Main the same day.
- **P2:** a function broken with a workaround. Within 24 h.
- **P3:** wording or display. The next release.

## 5. Daily and weekly checks (Paul, read only, about 5 minutes)

| When | Check | Expected |
|---|---|---|
| daily | each drawer closed or knowingly open (Money page) | no unexplained difference |
| daily | `notices_health` (staging-db or live read-only check) | 0 lost, 0 failed |
| weekly | the club's weekly report vs the club's own count | equal |
| weekly | live backup (by hand) kept and its sha256 recorded | `RESTORE VERIFIED` |
| weekly | `admin_clubs_onboarding`: ownerless clubs, clubs waiting for approval | as expected |

## 6. Open decisions that affect the pilot

- PD-P2 / PD-P3 (legal): retention and the privacy text.
- L-MAP1–3 (map provider).
- B-L1: unattended live backups.
- B-R1: retention of backups.
- O-W1: admin reads of customer phones on the 0.8.0 calendar (as decided, D-A1).
- E-1 resolved by Paul as E1: server time only.
