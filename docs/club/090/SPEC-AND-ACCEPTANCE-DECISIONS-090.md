# 0.9.0 club platform: product specification amendment and acceptance criteria for Paul's 11 Dec decisions

Paul approved these five decisions on 11 Dec. This amendment **supersedes** two earlier texts:
- the "Club staff" and "Admin" rows of product spec v0.1;
- the "platform admins keep support access" line of the 6 Dec club-roles matrix.

The authorization matrix is `PERMISSIONS.md`, and the decision register is `PILOT-DECISIONS-090.md` and `DECISION-REGISTER-11DEC.md`. Everything is enforced by the database and its API (the RPCs and the policies). The website and the app only hide what the database would refuse.

## 1. Specification (as approved)

### Roles (D-R1)
A club has three distinct roles:

| Role | Holds |
|---|---|
| Owner | Full club management, financial reports, refunds, waivers, adjustments and corrections, staff administration, ownership transfer requests |
| Manager | Operations, reservations, courts, prices, opening hours, club information, receptionists; reads 93 days of the club's money (D-M1) |
| Receptionist | Daily reservations, walk-ins, booking changes, cancellations, no-shows, reception payments, blocks; customers' phone numbers (D-P1) |

- Every right is checked for the club named in the call. A role at club A gives nothing at club B.

### Platform administrators (D-A1)
Read-only access to club operational records.

The explicit platform responsibilities remain available, each with a written reason and an access-log row:
- onboarding;
- approval and publication or unpublication;
- moderation;
- initial owner assignment;
- approving ownership transfers.

No financial operation is permitted solely because of platform-admin status. This covers payments, drawers, voids, refunds, waivers and adjustments.

### Onboarding assistance (D-A1b, 11 Dec)
Before MatchSlot approves a NEW club, a platform administrator may configure its identity, contact, location, courts, prices, hours and photos. Each operation is named and logged. It is not general club authority: no bookings, cancellations, moves, no-shows, blocks, staff or money, at any time. After approval the administrator only reads.

### Platform money (OD-3, payouts)
- Platform administrators read platform fees, settlements and the information legitimate platform support needs.
- They never read a club's internal cash drawers, customers' financial histories or staff financial activity by admin status alone.
- Payouts from MatchSlot to a club are MatchSlot's own responsibility. Recording them is off for the pilot while online payments are off.

### Customer contact data (D-P1)
- Receptionists, managers and owners may see the phone numbers of legitimate customers of their own club: people with bookings at that club.
- There is no global player directory and no cross-club access.
- A player's profile is readable only by that player (and by platform administrators, read-only).

### Managers and money (D-M1)
- Managers may view the last 93 club days of their own club's financial history. Owners can read older history in periods of up to 93 days.
- This grants reading only. Corrections, refunds, waivers and adjustments stay owner-only.

### Owners and publication (OD-2)
- A new club cannot be approved or published without an assigned owner.
- Clubs in service before 0.9.0 may keep operating without one during the transition. MatchSlot's onboarding overview lists every ownerless club and what waits for its owner, until each is resolved.

## 2. Acceptance criteria

### Automated (local; every run of the club090 matrix)

| # | Criterion | Test |
|---|---|---|
| A-A1-1 | 0140 records `club090.admin_club_changes = refused` | `test.sh` S3 |
| A-A1-2 | A platform admin's non-money change is refused and writes nothing; the admin still reads | `test.sh` S3b; `access_matrix.sh`, decided pass |
| A-A1-3 | A missing or misspelt setting is read-only; only a deliberate `allowed` row reopens non-money changes (audited) | `test.sh` S4–S6; `access_matrix.sh`, admin passes |
| A-A1-4 | No money write by a platform admin in any mode | `test.sh` S3a, S4; `access_matrix.sh` (money paths × every mode) |
| A-A1-5 | Platform duties still work for the admin, with a reason and a log row | `onboarding.sh`, `first_owner.sh`, `access_matrix.sh` duty rows |
| A-R1-1 | Every path × every caller (anonymous, player, other club's staff, receptionist, manager, owner, admin) answers exactly per `PERMISSIONS.md` | `access_matrix.sh` |
| A-R1-2 | Role changes take effect on the next call, including during races | `perm_races.sh`, `team.sh` |
| A-P1-1 | A receptionist finds this club's customers by name or phone; another club's staff and players are refused | `customers.sh`, `access_matrix.sh` |
| A-M1-1 | A manager reads the last 93 club days of money; the 94th day back is refused, also when the club's date differs from UTC | `test.sh` P4z, S1; control `utcday` |
| A-M1-2 | A manager's waiver, refund or adjustment is refused | `test.sh` S1b; `access_matrix.sh` |
| A-OD2-1 | A new club with everything but an owner is neither approved (`club_not_ready`) nor published (`club_not_approved`) | `onboarding.sh` N4, N4b |
| A-OD2-2 | Existing ownerless clubs keep operating, no owner is chosen automatically, and the overview names what waits for an owner | `onboarding.sh` E3, E4 |
| A-S-1 | A new club's set-up by an admin: every listed operation works and is logged; desk, staff and money operations are refused | `setup_boundaries.sh` S1–S13; control `generic` |
| A-S-2 | A running approval makes an admin's set-up write wait and then refuses it; a running set-up write is counted by the approval | `setup_races.sh` R1, R2; control `nolock` |
| A-S-3 | Approval, `admin_set_club_published` and the direct update give one readiness answer, owner included for a new club; a running court removal is counted | `setup_boundaries.sh` D3–D5; `setup_races.sh` R3, R4; controls `guard`, `nolock2` |
| A-S-4 | No admin path to a club role: no self-assignment as owner, no self-approved transfer, no staff rows | `setup_boundaries.sh` P1–P5; control `selfowner` |
| A-OD3-1 | The club's internal money is refused to an admin who is not a member (also one who manages another club), to another club's staff and in direct table reads; platform money reads work | `setup_boundaries.sh` F1–F6; `access_matrix.sh`; `portal.sh` C0; control `od3` |
| A-R2-1 | Forged exemption, demo flag, approval or publication on a club created by a signed-in admin: all reset; an ownerless new club cannot be approved or published; the demo flag and the exemption cannot be changed by a signed-in caller | `setup_boundaries.sh` X1–X7; controls `exempt`, `demo` |
| A-R2-2 | Approval and publication against concurrent inserts, updates, deletes and role changes: no set-up write commits after the approval, no deadlock | `setup_races.sh` R1–R9 (control `forupdate`), `setup_stress.sh` (I1–I4, 0 deadlocks) |
| A-R2-3 | Every internal-money read applies the one visibility rule for seven callers and five club days; the CSV equals the report | `money_visibility.sh` (controls `overview`, `ledger`); `portal.mjs` C2, C3 |
| A-R2-4 | No note can restore identifying text after an account closure (either order); a guest's removal request erases names, phones, notes and ledger reasons and keeps every amount; the ledger stays append-only | `booking_notes.sh` N13–N15 (control `noremoved`); `privacy.sh` (controls `noflag`, `wide`) |
| A-R2-5 | 0144 fails at any stage but the last, on a missing helper and on an unintended grant | `helper_grants_strict.sh` H1–H5 |
| A-R2-6 | The reception's operations against each other (payments, cancellation, shortening, no-show/arrival, move, retries) and two-drawer reconciliation | `reception.sh` RX1–RX7 |
| A-R2-7 | dfx-090-club.1: load, verify, lane isolation, retirement (excluded from every read), interruption, repeatability | `dfx090.sh` (controls `nogate`, `nopolicy`) |
| A-PAY-1 | Payout recording refused while the switch is off; the infrastructure works when it is on | `setup_boundaries.sh` F7, F8; `run.sh` 105w0 |

### Paul, on his phone and the website (with device acceptance; nothing is activated on staging or live for this)

| # | Test | Passes when |
|---|---|---|
| P-D1 | Signed in as the MatchSlot admin, open `/staff/<club>`, then MatchSlot admin → Clubs | `/staff/<club>` is not found (no club workspace for an admin); the admin pages still list the club and its onboarding (read only) |
| P-D2 | As a manager, open Reports, choose the last 90 days, and look at the money table and its CSV | Money is shown for the whole period; no refund, waiver or adjustment button is offered |
| P-D3 | As a receptionist, search Customers for a customer's phone number | The customer is found with their phone; a customer who only booked at another club is not found |
| P-D4 | As the admin, try to approve or publish a new test club that has no owner | Refused, naming the missing owner; the onboarding overview lists the club as waiting for an owner |
| P-D5 | As a manager, open Money and go back to a day more than 93 days ago (‹ repeatedly, or a date in the address) | "Shown to the owner only"; no figures. As the owner, the same day shows its money |
| P-D6 | As a manager, open a walk-in customer you created for this test, remove their details (reference and reason), then search for them | The customer is gone from Customers; their old visits still count in Reports; a note cannot be added to those bookings |
