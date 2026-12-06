# Club owner and staff access: audit of the current implementation (Main, 6 Dec, late night)

**Status: investigation only.** Nothing is implemented, migrated or deployed.
- This is a **separate workstream**, outside the frozen 0.8.0 scope, until Paul has reviewed its size and dependencies.
- It complements Aux's review of the native app ("Club management access in the native app", project doc; M1 and C1–C9).
- It covers the database, the RPCs, the website routes, Storage and the club lifecycle.

**Method:**
- Code read at int `f701c52e`.
- **Every security answer was tested**, not inferred. A local replica was built from int's 115 migration files and the seed. It has:
  - an ordinary player;
  - a staff member of club A;
  - a staff member of club B;
  - an admin;
  - an unpublished club;
  - another player's booking at club A.

  Each probe ran as `authenticated` or `anon` with the user's JWT subject, inside a transaction that was rolled back.

**Desired architecture (Paul):**
- One personal account per person, with separate, authorized club-management access.
- A club is a business entity, not a player profile.
- Ordinary players never see or reach private club functions.
- Public club pages and ordinary booking stay open.
- For the pilot: the existing responsive management website, not a native club app.

## 1. Summary

| Area | Verdict |
|---|---|
| Ordinary player or other-club staff reaching private club data or actions | **Not possible** in the database, the RPCs or the website routes (68 probes, §4). The page checks are only for clear messages; RLS and the function checks enforce |
| Separation of clubs (staff see only their clubs) | **Enforced** (§4) |
| Unpublished clubs hidden from players and anonymous visitors | **Enforced** (club, courts and prices all hidden, §4) |
| Owner / manager / receptionist differentiation | **Missing.** Every staff member has every club permission, money and settings included |
| Club lifecycle: application, verification, invitations, ownership transfer, audit | **Missing or manual** (§3) |
| Multi-club staff | data model **yes**; website navigation **no** (first club only) |
| Dashboard completeness for a pilot | operations **largely complete**; reception money, reports and audit **missing** (the E1–E8 design in this PR) |

**No player-facing security hole was found.** The gaps are about **who inside a club may do what**, and **how access is granted, transferred and recorded**.

## 2. Register: implemented, partial, missing

### 2.1 Becoming a club on MatchSlot

| Item | Status | Where |
|---|---|---|
| A prospective owner applies or registers | **Missing.** No application page, table or flow. Onboarding is by hand: the owner contacts MatchSlot, and an admin creates the club | — |
| Admin creates a club | **Implemented** | `src/app/admin/NewClubForm.tsx:19` inserts into `clubs`; RLS `clubs: admin insert` (0001) |
| A new club starts hidden | **Implemented** | `clubs_publish_guard` forces `active = false` on insert (`0081_club_onboarding.sql:104-121`) |
| Readiness checklist (contact phone, map point, hours, courts, prices for every slot, at least one staff account…) | **Implemented** | `club_readiness_rows` (`0089_publish_needs_map_point.sql`), `club_readiness` (0081:92), shown by `ClubReadiness` in `ClubSettings` |
| Publishing refused until ready | **Implemented** (database trigger, not only the UI) | `clubs_publish_guard` (0081:113: `if new.active and not old.active`…) |
| Who may publish or unpublish | **Admin only** (RLS `clubs: admin update`) | 0001 |
| Business verification (legal entity, owner identity, contract, payout details) recorded before publishing | **Missing.** The checklist is operational only. There is no record of who verified what, or when | — |
| Unpublishing a club with future bookings | **Partial:** allowed for admins; what happens to its future bookings is not defined | — |
| Demo clubs hidden from real players | **Implemented** | 0063, 0078, `club_readable_by_me` (0085) |

### 2.2 Access: granting, roles, removal

| Item | Status | Where |
|---|---|---|
| Admin grants staff access | **Implemented**, by email | `add_club_staff(club, email)` (`0016_club_admin.sql:24-35`), admin-only; UI in `ClubSettings.tsx:425` |
| The person needs an existing MatchSlot account whose e-mail the admin knows | **Limitation.** Accounts with only a phone, or with Apple's private relay address, cannot be added in practice | `auth.users` lookup by e-mail |
| Invitation or acceptance by the staff member | **Missing**: access is granted without their consent or knowledge | — |
| Owner adds or removes their own staff | **Missing**: admin only | `add_club_staff`, `remove_club_staff` check `is_admin()` |
| Roles | **Missing in practice.** `club_staff.role in ('staff','manager')` exists (`0001_init.sql:49`), but `add_club_staff` always writes `staff`, and **nothing reads the role**. `is_staff_of(club)` (0001:275) is a single yes/no | — |
| Owner role | **Missing** (the E1–E8 design §7a proposes `owner`) | — |
| Remove access | **Implemented** (admin) | `remove_club_staff` (0016:38-44) |
| Audit of who granted or removed access, and when | **Missing**: `club_staff` has no `created_at`, `added_by` or history | — |
| `profiles.roles` gets `staff` appended on grant and is never removed | Stale, but **harmless**: no code reads it (checked: database and website) | 0016:32 |
| Revoked access takes effect | **Immediately**: every page and function re-checks `club_staff` on each request; nothing is cached | §4 |
| Suspended staff | Not applicable: there is no suspension state. A closing account cannot be staff (below) | — |

### 2.3 What any staff member can do today (no differentiation)

| Capability | Function or table |
|---|---|
| See the day's bookings, holds and blocks; players' names and phones for their bookings | RLS `bookings: read`, `blocks: staff read`; `club_booking_contacts` |
| Walk-in bookings; block or close courts | `staff_book`, `staff_block`, `close_club` |
| Cancel (with refund rules), move (with price quote), mark a no-show | `cancel_booking(…, true)`, `quote_move` / `move_booking_priced`, `mark_no_show` |
| **Change prices** (base and peaks, or direct table writes) | `set_club_base_prices`; RLS `price_rules: staff insert/update/delete` |
| **Add, rename, deactivate or delete courts** (delete refused once a court has bookings: foreign key) | RLS `courts: staff insert/update/delete` |
| Hours, booking rules, location, contact, venue and facilities, photos | `update_club_settings`, `set_club_contact`, `set_club_venue`, `/api/club-media` → `assert_club_editor` |
| Approve or refuse coaches | `decide_coach_club` |
| **See money:** monthly summary, payment list, CSV export, refunds due, balances and payouts; mark refunds paid | `payments_summary`, `payments_list`, `/api/payments.csv`, `refunds_due`, `club_balances`, RLS `club_payouts`, `mark_refunded` |
| See the staff roster with e-mail addresses | `club_staff_list` |

A receptionist can therefore change prices, delete courts without bookings, see all money and mark refunds paid.

### 2.4 Multiple clubs

| Item | Status | Where |
|---|---|---|
| One person staffing several clubs; one owner owning several | **Data model: yes** (`club_staff` is many-to-many; every check is per club) | 0001 |
| Navigation | **Missing:** `/staff` opens the **first** club (`src/app/staff/page.tsx`: `limit(1)`; admins get the first active club). No chooser, and no switcher in `WorkNav`. Other clubs only by typing `/staff/<slug>` | Aux's C8 |

### 2.5 Ownership transfer, staff removal, account deletion

| Case | Today | Risk |
|---|---|---|
| Ownership transfer | **No owner concept**, so nothing to transfer. In practice: the admin adds the new person and removes the old one | no record; no atomic hand-over |
| Removing the last staff member of a published club | **Allowed** (no guard). The readiness check requires staff only **at** publication | a live, bookable club with nobody able to run its desk |
| A staff member deletes their MatchSlot account | **Refused while they are staff** (`staff_role`): `0079_account_deletion.sql:135,151`, `0086:207`, `0093:230`. An admin must remove them first | good: no orphan membership. But removing them can leave the club unmanaged (row above) |
| Admin account deletion | Admin-only route with its own checks (`src/app/api/admin/delete-account/route.ts`) | out of scope here |

### 2.6 Dashboard completeness for the pilot (website, shared by staff and admins)

| Area | Status | Where |
|---|---|---|
| Day calendar: bookings, holds, walk-ins, blocks, closures, no-shows, cancel, move with price quote, contacts, recent guests | **Implemented** | `src/app/staff/[slug]/page.tsx`, `DayCalendar.tsx` |
| Week or multi-day view | **Missing** (day view with date navigation only) | — |
| Courts, prices (base and peaks), hours, booking rules, location and map point, contact, venue and facilities, photo gallery and cover | **Implemented** | `src/components/ClubSettings.tsx`, `ClubVenue.tsx`, `/api/club-media` |
| Coaches at the club | **Implemented** (approve or refuse) | `club_coach_requests`, `decide_coach_club` |
| Online payments: monthly summary, list, CSV, refunds due, balances and payouts | **Implemented** (read and report) | `src/app/staff/[slug]/payments/page.tsx`, `PaymentsDashboard.tsx`, `/api/payments.csv` |
| Money taken **at reception** (cash or card, USD/LBP), corrections, outstanding amounts, day and period reports, end-of-day cash, audit | **Missing.** This is the E1–E8 design in this PR (`CLUB-MANAGEMENT-DESIGN.md`), awaiting Paul's decisions | — |
| Staff administration by the owner | **Missing** (admin only, §2.2) | — |
| Readiness checklist for staff | **Implemented** (read) | `ClubSettings` |

## 3. Security findings

| # | Finding | Severity | Notes |
|---|---|---|---|
| S1 | **No role separation inside a club** (§2.3): every staff account has owner-level power, including prices, courts, money and refunds | **High, for real clubs with employees** | Before a club invites its employees (Aux's C9) |
| S2 | **No audit** of access grants, removals or publication | Medium | Needed to answer "who gave this person access?" |
| S3 | **A published club can be left with no staff** | Medium | operational, not a data leak |
| S4 | **Club photos of unpublished clubs** are readable by anyone who has the exact URL | Low | The `club-media` bucket is public-read. The paths contain a random UUID (`/api/club-media/route.ts:207`), and the `club_media` rows are hidden by RLS (`club_id_readable_by_me`), so URLs are not discoverable. Accept for the pilot, or switch to signed URLs later |
| S5 | `club_payouts` has two identical read policies; the one named "admin read" actually uses `is_staff_of` | Hygiene | Staff read their payouts by design. Rename or remove the duplicate |
| S6 | Views `occupancy` and `public_occupancy` carry `INSERT/UPDATE/DELETE` grants to `authenticated` | Hygiene | Both are UNION views, so they are not updatable (checked: `is_updatable = NO`). No effect; revoke for clarity |
| S7 | `club_staff_list` shows colleagues' e-mail addresses to every staff member | Low | Restrict to owners once roles exist |
| M1 (Aux) | The app's "Post a game" booking picker lists **other players'** bookings to club staff (and to admins, for every club) | Medium (app) | The data is readable by staff under RLS by design; the defect is the player screen not filtering to the signed-in player. Aux's fix (app) |

## 4. Access probes (local replica of int `f701c52e`; every write rolled back)

**As an ordinary player against club A, and as club A's staff against club B (identical results):**

| Probe | Result |
|---|---|
| Read: other players' bookings, payments, payouts, blocks, roster, fee charges | 0 rows |
| `club_staff_list`, `payments_summary`, `payments_list`, `refunds_due`, `club_balances`, `club_coach_requests` | 0 rows |
| `club_booking_contacts`, `club_recent_guests`, `club_readiness` | `forbidden` |
| `update_club_settings`, `set_club_contact`, `set_club_base_prices`, `close_club`, `staff_book`, `staff_block`, `add_club_staff` | `forbidden` |
| Insert a court; insert a club | refused by RLS |
| Rename or delete courts; change prices; change the club row (fee) | 0 rows affected |

**As an ordinary player, on another player's booking:** `mark_no_show`, `cancel_booking(…, club)` and `quote_move` are each `forbidden`.

**Unpublished club:**
- Player: club, courts and prices 0/0/0.
- Anonymous: 0/0/0.
- Staff of another club: 0.

**Controls (staff of club A on club A), which must work:**
- the roster and booking contacts are returned;
- price changes are applied;
- deleting a court that has bookings is refused by the foreign key.

**Website routes:**
- `/staff/<slug>`, `/staff/<slug>/settings` and `/staff/<slug>/payments` check membership on the server and show "You are not staff at …". The data underneath is enforced again by RLS and the functions above.
- `/admin/*` checks the admin role on the server (Aux verified every admin page).
- `/api/payments.csv` uses the caller's session, so `payments_list` returns nothing for a non-staff caller.
- `/api/club-media` calls `assert_club_editor` as the caller, and the database re-checks before publishing.
- **Storage:** client writes to `club-media` are refused by restrictive policies (0057).

## 5. Recommended launch requirements (before real clubs with employees)

**Update (6 Dec, late night):** Paul set three roles (owner, manager, receptionist). R1–R5 below are superseded by **`PERMISSIONS-PLAN.md`**, which has the full matrix, the enforcement design, the lifecycle and the C0–C4 sequence.

All of these are additive and keep what exists. Nothing is rebuilt.

| # | Requirement | Size | Notes |
|---|---|---|---|
| R1 | **Roles: `owner`, `manager`, `staff`** (reception) on `club_staff.role`, and one helper `club_role_at_least(club, role)`. Owner: everything. Manager: operations, courts, prices and settings, no staff administration. Staff: calendar, walk-ins, blocks, cancel, move, no-show, contacts. Money reports: owner and manager. Direct table writes on `courts` and `price_rules` become manager-and-above | ~1 day + tests | Paul to approve the matrix (Aux's C9) |
| R2 | **Access audit:** `club_access_log` (who, whom, club, role, granted or removed, when, by whom), written by the grant, remove and role-change functions. Add `created_at`/`added_by` to `club_staff` | ~0.5 day | Append-only; admins and owners read it |
| R3 | **Owner continuity:** a published club must keep at least one owner. Removing or demoting the last owner is refused. `transfer_club_ownership(club, to)` is atomic (admin) | ~0.5 day | Covers S3 |
| R4 | **Multi-club chooser:** `/staff` lists the person's clubs when there are several; a switcher in `WorkNav` | ~0.5 day | Aux's C8 |
| R5 | **Granting by invitation** instead of by e-mail: the admin, later the owner, creates a single-use invitation; the person accepts it while signed in. Works for phone and Apple-relay accounts and records consent | ~1 day | For the pilot, admin grant by e-mail is acceptable if the club's people sign up with e-mail |
| R6 | **Verification record before publishing:** legal name, contact person, contract signed (date), verified by and when. One readiness item | ~0.5 day | Business, not security |
| R7 | **Club application page** ("Register your club"): creates an application record only, never access | ~1 day | Not needed for a hand-onboarded pilot |
| R8 | Hygiene: S5, S6; restrict `club_staff_list` e-mails to owners (S7) | small | with R1 |
| — | Reception money, reports, audit (E1–E8, this PR) | separate | Paul's decisions pending |

**Minimum for the pilot, recommended:**
1. R1, R2 and R3 before any club invites employees.
2. R4 if anyone runs more than one club.
3. M1 (Aux, app).
4. E1–E8 if clubs take money at reception through MatchSlot.

R5–R7 can follow.

**Size:** R1–R4 and R8 together are about 3 days of Main's work, plus tests and review, in one reviewed candidate after 0.8.0. They need no app change (the app has no management screens), apart from Aux's optional "Club Management" link (C5).

**Dependencies:**
- R1 needs Paul's role matrix.
- R2 and R3 build on R1.
- The E1–E8 corrections permissions (`CLUB-MANAGEMENT-DESIGN.md` §7) use the same roles, so R1 comes first.
