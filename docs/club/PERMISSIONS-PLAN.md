# Club roles, permissions and implementation sequence (Main, 6 Dec, late night; planning only)

**Status: for Paul's approval and independent review.** No implementation, migration, configuration or deployment is authorized.
- Separate from 0.8.0.
- Builds on:
  - `ACCESS-AUDIT.md` (what exists today: findings S1–S7, 68 probes);
  - `CLUB-MANAGEMENT-DESIGN.md` (reception money, E1–E8);
  - Aux's native-app review (M1, C1–C9).
- Everything here **extends** what exists:
  - `club_staff`, the staff calendar and settings, the readiness guard (0081/0089), the payments dashboard, `/api/club-media`.
  - Nothing is rebuilt.

## 1. Paul's requirements (6 Dec, late night)

**Three roles:**

| Role | Holds |
|---|---|
| **Owner** | Full club management, financial reports, refunds, staff administration, business settings |
| **Manager** | Operations, reservations, courts, prices, opening hours, club information, receptionist administration |
| **Receptionist** | Daily reservations, walk-ins, booking changes, cancellations, recording reception payments, blocking availability |

**What each role may not do:**
- **Manager:** no ownership transfer, unrestricted financial reports, refund settlement or manager administration.
- **Receptionist:** no business settings, price changes, financial reports, refund settlement or staff administration.

**Also required:**
- enforcement in the database and API, not only in the interface;
- individual staff accounts;
- audited grants, changes and revocations;
- no published club without an owner;
- multiple-club selection;
- secure invitations and acceptance;
- administrator-approved ownership transfer;
- account deletion without orphaning a club;
- isolation of financial and operational data between clubs.

## 2. Permission matrix

**Notation:** ✔ allowed · — refused by the database · **own** only entries the person recorded · **day** only the club's current business day.

**Every row is enforced by the function or RLS policy named, for that club only.** The ranks are hierarchical (Owner ⊇ Manager ⊇ Receptionist). Platform admins keep support access, every use is audited (§4.2), and they hold no club role.

| # | Capability | Owner | Manager | Recep. | Enforced in (today → planned) |
|---|---|---|---|---|---|
| **Daily operations** |||||
| 1 | See the club's calendar: bookings, holds, blocks | ✔ | ✔ | ✔ | RLS `bookings: read` → **desk read function** `desk_day(club, date)` with only the columns the desk shows; the table policy narrows to the player's own rows (M1 §6) |
| 2 | Players' name and phone for the club's bookings | ✔ | ✔ | ✔ | `club_booking_contacts`, `club_recent_guests` |
| 3 | Walk-in booking | ✔ | ✔ | ✔ | `staff_book` |
| 4 | Block a court for a time (no bookings in it) | ✔ | ✔ | ✔ | `staff_block`; RLS `blocks` |
| 5 | Close the club or several courts for a period | ✔ | ✔ | — | `close_club` |
| 6 | Move a booking (with price quote) | ✔ | ✔ | ✔ | `quote_move`, `move_booking_priced` |
| 7 | Cancel a booking for the club (choose "club caused" or "player asked") | ✔ | ✔ | ✔ | `cancel_booking(…, club path)` → a separate **`club_cancel_booking`**; the player function serves the player's own bookings only (M1 §6) |
| 8 | Mark a no-show | ✔ | ✔ | ✔ | `mark_no_show` |
| **Reception money (E1–E8)** |||||
| 9 | Record a payment at reception (cash or card, the club's currencies) | ✔ | ✔ | ✔ | `record_reception_payment` |
| 10 | Void an entry: own, within the club's window | ✔ | ✔ | own | `void_reception_entry` |
| 11 | Void anyone's entry, or after the window, or in a closed cash session (as an adjustment) | ✔ | — | — | `void_reception_entry`, `record_adjustment` |
| 12 | **Refund settlement:** money back at reception; mark an online refund paid | ✔ | — | — | `record_reception_refund`, `mark_refunded` |
| 13 | Waive an outstanding amount | ✔ | — | — | `waive_outstanding` |
| 14 | Outstanding on a booking (booking sheet) | ✔ | ✔ | ✔ | `desk_day` |
| 15 | "Not yet paid" list (past and today) | ✔ | ✔ | day | `outstanding_list(club, from, to)`; receptionists are limited to the current day by the function |
| 16 | Open and close their own cash drawer; count it | ✔ | ✔ | ✔ | `open_cash_session`, `close_cash_session` |
| 17 | **Day report** (today and yesterday: bookings, collected, refunds, outstanding, expected cash) | ✔ | ✔ | — | `club_report(club, from, to)`, limited to two days below owner rank |
| 18 | **Financial reports:** any range, weekly and monthly, CSV, online payments, MatchSlot fees, balances, payouts | ✔ | — | — | `club_report` (any range), `payments_summary`, `payments_list`, `/api/payments.csv`, `club_balances`, RLS `club_payouts`, `refunds_due` |
| **Club setup** |||||
| 19 | Courts: add, rename, deactivate, delete (refused once a court has bookings) | ✔ | ✔ | — | RLS `courts` write policies → rank ≥ manager |
| 20 | Prices (base and peaks) | ✔ | ✔ | — | `set_club_base_prices`; RLS `price_rules` writes → rank ≥ manager |
| 21 | Opening hours and booking rules | ✔ | ✔ | — | `update_club_settings` |
| 22 | Club information: description, facilities, address, map point, contact, photos | ✔ | ✔ | — | `set_club_venue`, `set_club_contact`, `/api/club-media` → `assert_club_editor` |
| 23 | Coaches at the club (approve, refuse) | ✔ | ✔ | — | `decide_coach_club` |
| 24 | Readiness checklist (read) | ✔ | ✔ | — | `club_readiness` |
| 25 | **Business settings:** payment options (E1), accepted currencies, void window, cash drawers | ✔ | — | — | `set_club_business_settings` (new) |
| **Staff administration** |||||
| 26 | See the staff list (names and roles) | ✔ | ✔ | — | `club_staff_list` (e-mail addresses: owner only) |
| 27 | Invite and remove **receptionists** | ✔ | ✔ | — | `create_club_invitation(role = receptionist)`, `remove_club_member` |
| 28 | Invite and remove **managers**; change roles between receptionist and manager | ✔ | — | — | the same functions, at rank owner |
| 29 | Request an **ownership transfer**; add a co-owner | ✔ | — | — | `request_ownership_transfer` (administrator approval, §4.4) |
| 30 | Read the club's access log | ✔ | — | — | `club_access_log_list(club)` |
| 31 | Leave the club oneself | ✔ (not the last owner) | ✔ | ✔ | `leave_club` |
| **Platform (MatchSlot administrators only, never a club role)** |||||
| 32 | Create a club; publish or unpublish; service fee; online payment mode; verification record | — | — | — | admin (existing: RLS `clubs: admin …`, `clubs_publish_guard`) |
| 33 | Approve ownership transfers; assign the first owner; remove anyone | — | — | — | admin functions, audited |

**Players** (no role) keep exactly what they have today:
- public club pages, courts and prices of published clubs, booking;
- their own bookings, payments, games and notices.

## 3. How it is enforced

**One rank per membership:**
- `club_staff.role` becomes `owner | manager | receptionist`, and the unused `staff`/`manager` text is migrated (§5 C1).
- One helper, `club_rank(p_club)`, returns 3, 2, 1 or 0 for `auth.uid()` at that club. `is_admin()` stays separate.
- `require_club_rank(p_club, p_min)` raises `forbidden` below the rank; for an admin it passes and the use is audited.

**Every check names its club:** every function in the matrix receives the club, or derives it from the booking or entry row it locks. It then checks the rank **for that club**.
- Nothing is checked "for any club". `is_staff_of` is retired from all 28 functions and every policy that uses it.
- Isolation between clubs is therefore structural.
- Tests probe every capability against the role's own club **and** another club (§7).

**No direct table writes by staff.**
- The direct writes on `courts` and `price_rules` stay as RLS policies, but at rank ≥ manager.
- Money tables (`reception_entries`, `booking_charges`, `cash_sessions`, `club_access_log`, `club_invitations`) have **no** client grants; only the functions write them.
- The ledger and the access log also have a trigger that refuses UPDATE and DELETE for every role.

**Reads narrowed to what the role needs:**
- `bookings` and `payments` table policies become "own rows, or platform admin". Desk screens read through `desk_day`, which returns only that club and day, and only the columns the desk shows.
- `club_payouts` and every financial function require owner rank.
- That is the server half of M1 (§6).

**Website:**
- Every staff page re-checks the rank on the server for each request, and shows only the controls the role holds.
- Hiding is for clarity; the refusals come from the database.

**The app:** no management screens (Aux's review). The optional "Club Management" link (Aux's C5) opens the website, and its visibility comes from a read-only `my_management_access()`.

## 4. Lifecycle

### 4.1 Individual accounts and invitations

**Every person has their own MatchSlot account; there is no shared desk login.**
- Each action records the person who did it (`recorded_by`, the access log).
- The terms for clubs forbid shared accounts.

**Invitations replace "add by e-mail".** They work for e-mail, phone and Apple accounts, and they record consent.

`create_club_invitation(club, role, note)`:
- called by an owner (any role up to manager), a manager (receptionist only) or an admin (any role, including the **first owner**);
- returns a single-use link containing a 32-byte random token. Only its hash is stored, and the link is shown once;
- valid for 72 hours, at most 20 open invitations per club, revocable.

`accept_club_invitation(token)`:
- the person signs in or creates an account, then accepts. The membership binds to **that** account;
- refused if expired, revoked, already used, if the account is closing, or if it is already a member of that club (role changes go through the change function instead);
- rate-limited per account.

Every step is audited: created, accepted, revoked, expired.

**`add_club_staff` by e-mail is retired** (kept for admins only during migration).

### 4.2 Audit of grants, changes and revocations

**`club_access_log`** (append-only, no client grants):
- at, actor, actor's rank or admin, club, subject account, action, role before, role after, invitation id, reason;
- actions: `invited`, `accepted`, `role_changed`, `removed`, `left`, `transfer_requested`, `transfer_accepted`, `transfer_approved`, `transfer_refused`, `admin_access`, `closed_account`.

**Written by:** every function in §4.1–§4.6, in the same transaction as the change. If the log row cannot be written, the change is refused.

**Read by:** the club's owners (their club) and admins.

**Retention:** for the life of the club plus 2 years (counsel to confirm). When a staff member deletes their account, their name in old log rows is replaced by "former staff member".

**`club_staff` gains:** `role`, `created_at`, `created_by`, `invitation_id`.

### 4.3 No published club without an owner

**A deferred constraint trigger on `club_staff` and `clubs`:** at commit, every club with `active = true` has at least one owner. These changes are refused when they would leave a published club ownerless:
- removing, demoting or leaving as the last owner;
- deleting the last owner's account (§4.5);
- publishing a club with no owner.

**Readiness gains an item "owner assigned"** (0081/0089). Publication already waits for readiness.

**Unpublishing remains an admin action.** An unpublished club may have no owner during set-up.

### 4.4 Administrator-approved ownership transfer

Four steps, all in the access log:
1. An owner (or an admin) calls `request_ownership_transfer(club, invitation | existing member, keep_previous_as: manager | none)`.
2. The recipient **accepts** while signed in to their own account (consent).
3. A MatchSlot admin calls **`approve_ownership_transfer(request, reason)`**.
4. In **one transaction**, the recipient becomes owner and the previous owner becomes manager or is removed. Open requests for that club are cancelled.

**Rules:**
- A refusal or an expiry (7 days) changes nothing.
- Co-owners: an owner may add another owner through the same approved flow.
- Money and history stay with the club: no ledger row moves.

### 4.5 Account deletion without orphaning a club

The deletion request (0079/0086/0093) currently refuses any staff member (`staff_role`). Planned:

| Member | On a deletion request |
|---|---|
| Receptionist or manager | Allowed. In the same transaction as the request: memberships removed, open invitations they created revoked, the access log written (`closed_account`). Their past ledger entries keep the account id and show "former staff member" |
| Owner, with another owner at every club they own | Allowed, as above |
| **Last owner of a published club** | **Refused** with "Transfer ownership of <club> before deleting your account" and a link to the transfer request. The admin can also transfer, or unpublish |
| Owner of unpublished clubs only | Allowed; the club stays with the admin |

### 4.6 Multiple clubs

- `/staff` lists every club where the person has a role, with the role shown. One club opens directly.
- The staff bar gets a club switcher.
- Each page is scoped by the club in the address **and** re-checked for that club.
- One owner can own several clubs. A person can hold different roles at different clubs (for example, owner at one club and receptionist at another).

### 4.7 Isolation between clubs

Isolation holds by construction (§3): every capability is checked for the club of the row it touches. Specific points:
- **Reports and exports** take one club. "All my clubs" is a loop over clubs where the caller is owner, never a combined query. The CSV is per club.
- **Ledger rows** carry `club_id`, which must equal the booking's club (check constraint and trigger).
- **Cash sessions** are per club and per drawer.
- **Invitations** are per club. A token for club A can never grant B.
- **Platform fees and payouts** are per club.

## 5. Implementation sequence (each step separately authorized; separate from 0.8.0)

| # | Step | Contents | Owner | Size |
|---|---|---|---|---|
| C0 | **Decisions** | Approve this matrix. The reception-money decisions RM0–RM10 (`CLUB-MANAGEMENT-DESIGN.md` §10, consolidated 6 Dec late night, with recommendations and examples). Audit retention (counsel) | Paul | — |
| C1 | **Roles and access (migration 0125 + website)** | §3 and §4:<br>• the three ranks;<br>• `require_club_rank` in every function and policy, `is_staff_of` retired;<br>• invitations;<br>• the access log;<br>• owner continuity;<br>• transfer;<br>• the deletion rules;<br>• the multi-club chooser;<br>• the desk read function;<br>• the narrowed `bookings` and `payments` policies (defence in depth after M1);<br>• the separate club cancellation (completing M1's `cancel_my_booking`).<br>**Migration of existing memberships:** an admin assigns each published club's owner **before** enforcement. The preflight lists any club without one and refuses. Other existing members become **manager**, then the owner adjusts them | Main | about 5 days + tests + review |
| C2 | **Reception money E1–E8 (migration 0126 + website)** | `CLUB-MANAGEMENT-DESIGN.md`, with its "staff/owner" rules replaced by this matrix (§2 rows 9–18 and 25):<br>• ledger, charges, cash sessions;<br>• the money functions, reports, desk freshness, audit | Main | about 5 days + tests + review |
| C3 | Platform admin | The verification record before publication (audit R6) | Main | half a day |
| C4 | Later | Club application page (audit R7); owner-created payment options for online payment (with a live provider) | — | — |

**Compatibility:**
- C1 and C2 change website staff pages and database functions only.
- The player app (OTA 1, OTA 2, 0.8.0) calls none of the changed staff functions. Stage-compat confirms 0 missing at 0125/0126.
- The player app does read `bookings` directly, and the narrowed policy returns the same rows to players (their own). Only staff and admin accounts see fewer rows in the app, which is the M1 fix from the server side.

**Order relative to 0.8.0:**
- C1 and C2 start after 0.8.0's candidate is frozen, since they share Main's time.
- They are independent of push. The M1 app fix is in 0.8.0 (§6).

## 6. M1: the booking picker exposure (with Aux)

**Defect (Aux):**
- **A.** The app's "Post a game" picker (`mobile/lib/postGame.ts:90–101`, `usePostBookings`) reads `bookings` with no `player_id` filter.
- **B.** Booking details (`mobile/lib/bookings.ts:15–31`, `useBooking`) reads one booking by id with no owner filter.

Both rely on row-level security to return only the player's rows. For staff, RLS (`player_id = auth.uid() or is_staff_of(club_id)`) also returns their club's bookings; for admins, every club's. The comments in the code state the false assumption.

**Affected versions (Main, checked in each shipped bundle):**

| Release | Affected |
|---|---|
| **B** (booking details): from app **0.2.0** (`02842177`, 14 Nov, "native booking journey") onward | yes |
| **A** (the "Post a game" picker): from app **0.3.0** (`8f65ed4d`, 20 Nov, "native Post a game") onward | yes |
| Both, in **every later release**: 0.4.0, 0.5.0, 0.6.0, 0.7.0 (installed builds `5360fc01`), **OTA 1** `f1918083` and **OTA 2** `7025b722` | yes, the same queries. 0.3.0 and 0.4.0 were also built for the **live** database |
| Website | **no**: its player pages filter by `player_id` (`src/app/bookings/[id]/page.tsx:27–30`, `src/app/pay/[id]/page.tsx:14–17`, `src/app/club/[slug]/matches/page.tsx:22`). `PlatformFault.tsx:54` is an admin tool that is meant to read any booking |
| Other app reads | **no**: `useCourtTerms` reads by ids from the owner-scoped agenda; `reserve.ts:130` filters by `player_id`; notices, profile and agenda are own-only |

**Who can be exposed:** only accounts that are **platform admins** or have a **`club_staff`** row in the database the app is connected to.
- A player sees only their own bookings.
- No data beyond what those accounts may already read on the website is disclosed. The flaw is the player workflow showing other people's bookings and offering player actions on them.
- The player path also calls `cancel_booking(…, false)`, which staff may run on **any** booking at their club. (Main's first probe covered only `true`; corrected.)

**Production exposure is possible.** The **live** app exists:
- the `preview` channel, "CourtBook on Paul's test phones, live database", received updates on 20–23 Nov (`mobile-update` runs 33–57);
- a `pilot` channel exists for Google Play closed testing.

Both carry the defect. Main has no live database access. **Paul runs this on the live project** (read only; Supabase → the project → SQL Editor → Run; counts only):

```sql
-- READ ONLY. Who could see other players' bookings in the app's player screens (M1), on this database.
select (select count(*) from profiles where 'admin' = any(roles))                  as admin_accounts,
       (select count(distinct profile_id) from club_staff)                          as staff_accounts,
       (select count(*) from bookings where status = 'confirmed' and start_at > now()) as upcoming_confirmed_bookings,
       (select count(distinct player_id) from bookings
         where status = 'confirmed' and start_at > now())                           as players_with_upcoming_bookings;
```

- **Only Paul's own admin account, and only test bookings:** 0.8.0 is acceptable (Paul's condition).
- **Any other admin or staff account, or real players' bookings:** an OTA on the live app under its own authorization, or, meanwhile, remove those staff or admin rows on live.

**Fix: decided by Paul (6 Dec, late night). Mandatory in 0.8.0, with server enforcement, because client filtering is not a boundary.** The authoritative specification is PR #292 (X12, §4, §8 step 4, §12 point 14) and Aux's "Security defect M1, revision 2". In short:

| Half | Contents | Owner |
|---|---|---|
| Server | Owner-only functions `my_booking`, `my_postable_bookings`, `my_booking_payment`, `my_bookings_money`; `cancel_my_booking` for the player path, with the website's player Cancel switched to it; staff `cancel_booking` unchanged | Main |
| App | Personal reads through those functions only; an owner check on every returned row; a refusal screen for links, notification taps and payment return; the account id in personal query keys; a static guard against direct `bookings`/`payments` reads and `cancel_booking` | Aux |

**Smallest independently reviewable unit:** this M1 change set **alone**: one commit pair, server and app, with the M1 tests. It is reviewed separately inside the 0.8.0 candidate, so it can be judged, and if needed shipped as an OTA, without the rest of 0.8.0.

**Later, in C1 (§5):** `bookings` and `payments` table policies narrowed to own rows plus admin, desk reads through `desk_day`, and `cancel_booking` refusing non-staff. This is defence in depth once old app installs are retired or version-gated.

## 7. Tests (C1 and C2)

| Area | Must prove |
|---|---|
| Matrix | For **every row of §2**, each role at its own club gets exactly ✔ or — as written. The same role at **another** club gets `forbidden` or 0 rows. A player gets `forbidden` or 0 rows. Anonymous gets `forbidden`. The cases are generated from one table in the test, so the document and the test cannot drift |
| Direct API | REST reads and writes on every club table for each role and club (as the 68 probes in `ACCESS-AUDIT.md`, extended to roles); no client grant on money or audit tables |
| Invitations | Token single-use; expiry; revocation; wrong club; rate limit; acceptance binds to the signed-in account; phone and Apple accounts; a manager cannot invite a manager |
| Audit | Every grant, change, removal, leave, transfer and admin use writes one log row in the same transaction; a failing log write refuses the change; no update or delete on the log |
| Owner continuity | Last owner: remove, demote, leave and delete each refused while published; publishing without an owner refused; concurrent removal of two co-owners (deferred check at commit) |
| Transfer | Request → accept → approve is atomic; refusal and expiry change nothing; open requests cancelled after approval |
| Deletion | Receptionist and manager deletion removes memberships with a log row; the last owner is refused with the transfer link |
| Isolation | Reports, CSV, outstanding, cash sessions and ledger: club A's people never see or write club B's rows; a ledger row with a mismatching club is refused |
| Money (C2) | The design's §9 list (idempotency, balance changed, currencies, voids, closed sessions, reports equal to the ledger) |
| Regression | Every existing staff calendar, settings and payments test passes for the owner role; the booking safety suites are unchanged |

## 8. Minimum for launch with real clubs

**Required before any real club staff use MatchSlot:**
1. **C1 complete:**
   - three roles enforced in the database;
   - invitations with individual accounts;
   - the access log;
   - owner continuity;
   - administrator-approved transfer;
   - deletion rules;
   - the multi-club chooser;
   - the narrowed table reads (defence in depth after M1);
   - all §7 C1 tests.
2. **The M1 fix** (server and app; mandatory in 0.8.0) live and accepted before any real club staff account exists, and the live app checked with the count query in §6.
3. **C2 (E1–E8) only if clubs record reception payments in MatchSlot.** If the pilot clubs keep their own till, C2 can follow. Rows 9–17 of the matrix are then inactive.
4. **Each pilot club:** one owner assigned by an admin, staff invited by the owner, and readiness green.

**Not required for launch:** the club application page (C4), the verification record (C3, recommended), owner-configured online payments.

**Size:** C1 about 5 days, C2 about 5 days, each plus review and staging acceptance. The two can be reviewed and released separately, C1 first.
