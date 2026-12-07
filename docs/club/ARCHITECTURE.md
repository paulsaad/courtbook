# Club management: implementation-ready architecture (Main, 7 Dec; §8–§15 of the 7 Dec campaign)

**Status:** design + isolated prototype. Nothing here is in the release chain or in #314.
Release needs ChatGPT's review and Paul's approval of the matrix (§2) and of the decisions in §8.
The prototype (`supabase/prototypes/club_roles/`, branch `proto/club-roles`) runs every rule below against the candidate's real functions: **106/106 checks, 23/23 races, 5 planted faults all caught**.

This document supersedes, where they differ:
- the enforcement and sequence parts of `PERMISSIONS-PLAN.md` (§3 and §5);
- `PERMISSIONS-PLAN.md` §2 (the matrix) is kept, with the changes listed in §2.1.

Its migration numbers 0125/0126 are taken by M1, so the sequence is renumbered in §7.

---

## 1. Today (candidate `cand/080` 449909b6, through 0126)

- **One kind of membership:** a `club_staff` row = full power over that club. `role` exists (`staff`/`manager`, default `staff`) but nothing reads it.
- **`is_staff_of(club) = is_admin() OR membership`:** admins pass every staff gate silently, and nothing is logged.
- **Staff power is checked in 33 functions and 15 RLS policies.** All are listed in §3; the website hides nothing that the database refuses.
- **Staff administration is admin-only:**
  - `add_club_staff` adds by e-mail;
  - `remove_club_staff`;
  - there is no audit and no owner;
  - a published club can end up with no staff (S3).
- **M1 (0125/0126)** already moved staff off the player tables:
  - `bookings`/`payments` are owner-only;
  - the desk reads through `desk_*`;
  - staff cancel through `club_cancel_booking`;
  - admin desk reads are logged by `m1_admin_support`.
- **Multi-club:** `/staff` opens the first club found (`src/app/staff/page.tsx:19`, `.limit(1)`), so a second club is unreachable from the menu.

## 2. Role matrix

Ranks are hierarchical: **owner (3) ⊇ manager (2) ⊇ receptionist (1)**. A MatchSlot admin is not a rank; admin access is a separate path, and every admin use of a club change is logged.

The full 33-row matrix is `PERMISSIONS-PLAN.md` §2. The campaign's §10 matrix agrees with it on every row:

| | Owner | Manager | Receptionist |
|---|---|---|---|
| Calendar, walk-ins, moves, cancellations, blocks, no-shows, guest contact | ✔ | ✔ | ✔ |
| Payment status and amounts on the desk (to collect) | ✔ | ✔ | ✔ |
| Reception payment recording (RM, if adopted) | ✔ | ✔ | ✔ |
| Close the club for a period | ✔ | ✔ | — |
| Courts, prices, hours and booking rules, club information, photos, public contact, coaches | ✔ | ✔ | — |
| Day report (today and yesterday, RM) | ✔ | ✔ | — |
| Financial reports, payments list and CSV, balances, payouts | ✔ | — | — |
| Refund settlement (`mark_refunded`), waive, void others' entries | ✔ | — | — |
| Payment and business settings | ✔ (payment mode stays admin) | — | — |
| Invite and remove receptionists | ✔ | ✔ | — |
| Invite and remove managers; change roles | ✔ | — | — |
| Request an ownership transfer, add a co-owner (admin approves) | ✔ | — | — |
| Access log of the club | ✔ | — | — |
| Leave the club | ✔ (not the last owner) | ✔ | ✔ |

**Admin only:**
- create, publish or unpublish a club;
- service fee and payment mode;
- verification;
- assign the first owner;
- approve transfers;
- moderation.

### 2.1 Changes to the 6 Dec plan

1. **Invitation needs the inviter's confirmation** (§5). The plan bound the membership at acceptance, so a forwarded link gave access to whoever opened it first.
2. **Transfer to an existing member only.** In the prototype, someone new is invited first (as manager), then the transfer is requested. This gives one identity flow instead of two.
3. **Admin access:**
   - **Changes:** logged per use (`club_can`).
   - **Desk reads:** already logged by `m1_admin_support`.
   - **Other reads:** not logged per call. Admins use their own admin pages, and a stable function cannot write. Accepted gap; decision D4.

## 3. Permission inventory (every staff path in the candidate)

**How to read the columns:**
- **Today:** who passes now. "Staff" means any member (and any admin, silently).
- **Min:** the proposed minimum rank: R = receptionist, M = manager, O = owner, A = admin only.
- **Gate:**
  - `can` = `club_can` / `require_club_rank`, rechecked in the mutation's own transaction with the membership row held FOR SHARE;
  - `≥` = `club_rank_at_least`, read-only, per statement;
  - `RLS` = a table policy using `club_rank_at_least`.
- **Test:** the prototype check that proves the refusal. "—" means it is covered by the same gate as the row above.

**Routes used in the table:**
- **desk** = `/staff/[slug]` (`DayCalendar.tsx`, `landed.ts`, `moveBooking.ts`);
- **settings** = `/staff/[slug]/settings` (`ClubSettings.tsx`, `ClubVenue.tsx`, `ClubPhotos.tsx`);
- **pay** = `/staff/[slug]/payments` (`PaymentsDashboard.tsx`);
- **admin** = `/admin/...`.

| # | Operation | Route → entry point | Today | Min | Gate | Audit | Test | Money | Step |
|---|---|---|---|---|---|---|---|---|---|
| 1 | View calendar | desk → `desk_bookings`, `desk_booking`, `desk_occupancy`, `desk_cancelled_bookings`; RLS `blocks: staff read` | Staff | R | ≥, RLS | admin: `m1_admin_support` | P2, V3 | — | C1 |
| 2 | Walk-in / booking for a named player | desk → `staff_book`; `desk_walk_in_landed` (lost answer) | Staff | R | can | `bookings.created_by` | P1, X1, V2 | at-desk price | C1 |
| 3 | Move | desk → `quote_move`, `move_booking_priced` | Staff | R | ≥ / can | **none** (row updated in place) | R4 (pass), X-club via `not_found` | price difference | C1 |
| 4 | Cancel for the club | desk → `club_cancel_booking(b, club_caused)` | Staff (0125) | R | can | `cancelled_by`, notice | P4, X4, V4 | club-caused → `refund_due` (0114) | C1 |
| 5 | Block a court | desk → `staff_block` | Staff | R | can | `blocks.created_by` | R2 (pass) | — | C1 |
| 6 | Remove a block | desk → **direct DELETE `blocks`** (`DayCalendar.tsx:685`) | Staff (RLS) | R | RLS | **none** | — | — | C1: move to `staff_unblock` RPC (§6.3) |
| 7 | Close the club for a period | desk → `close_club` | Staff | M | can | `blocks.created_by` | (rank map) | blocks the period, club-caused refunds | C1 |
| 8 | No-show | desk → `mark_no_show` | Staff | R | can | booking row | — | — | C1 |
| 9 | Player details: names | desk → `player_names`, `match_detail` | Staff | R | ≥ | — | — | — | C1 |
| 10 | Guest contact (name, phone) | desk → `club_booking_contacts`, `club_recent_guests` | Staff | R | ≥ | — | P2 class | — | C1 |
| 11 | Amounts and payment status on the desk | desk → `desk_payment_states` | Staff (0125) | R | ≥ | — | — | read only | C1 |
| 12 | Financial reports | pay → `payments_summary`, `payments_list`, `/api/payments.csv`, `club_balances` | Staff | O | ≥ (row filter) | — | R10, M5, M8, X3, T10 | read | C1 |
| 13 | Refunds due (list) | pay → `refunds_due` | Staff | O | ≥ | — | M7 | read | C1 |
| 14 | Payouts | pay → RLS `club_payouts: read` (duplicate "admin read", S5) | Staff | O | RLS | — | R15, M14 | read | C1 (drop duplicate) |
| 15 | Record reception payment | — (RM1, not built) | n/a | R | can | ledger `recorded_by` | — | yes | C2 |
| 16 | Correct reception payment (void own / others) | — (RM, not built) | n/a | R own window / O | can | ledger | — | yes | C2 |
| 17 | Issue refund | created by #4/#7 (club-caused) → `refund_due` | Staff | R (via cancel) | can | `payments` | — | creates a debt | C1 |
| 18 | Settle refund | pay → `mark_refunded` | Staff | O | can | `refunded_at` (+ log in C2) | R11, M6, O2 | **closes a debt** | C1 |
| 19 | Waive | — (RM, not built) | n/a | O | can | ledger | — | yes | C2 |
| 20 | Create / edit / deactivate court | settings → direct INSERT/UPDATE/DELETE `courts` | Staff (RLS) | M | RLS | **none** | R12, R13, X7 | prices follow | C1 |
| 21 | Change prices | settings → `set_club_base_prices`; direct writes `price_rules` | Staff | M | can, RLS | **none** | R5, R14, X2, MC2 | **yes (future bookings)** | C1 |
| 22 | Hours, slot, min/max, booking window | settings → `update_club_settings` | Staff | M | can | **none** | R6 | — | C1 |
| 23 | Cancellation cutoff | settings → `update_club_settings(p_cutoff)` | Staff | M (D2) | can | **none** | R6 | **yes: see F1** | C1 |
| 24 | Payment settings (mode) | settings → `set_club_payment_mode` | Admin | A | admin | — | — | yes | — |
| 25 | Club info (description, facilities, address) | settings → `set_club_venue` → `assert_club_editor` | Staff | M | can | **none** | (rank map) | — | C1 |
| 26 | Photos | `/api/club-media` → `assert_club_editor_as(actor)`, media functions (service role only) | Staff | M | can-equivalent (row check) | media rows | — | — | C1 |
| 27 | Public contact | settings → `set_club_contact` | Staff | M | can | **none** | — | — | C1 |
| 28 | Coaches at the club | settings → `decide_coach_club`, `club_coach_requests`; RLS `coach_clubs: read` | Staff | M | can / ≥ / RLS | — | — | — | C1 |
| 29 | Invite staff | settings → `add_club_staff` (admin, by e-mail) → `create_club_invitation`, `accept_…`, `confirm_…`, `revoke_…` | Admin | M (recep.) / O (manager) | role-specific | log | R7, M10, X6, I1–I21 | — | C1 |
| 30 | Remove staff | settings → `remove_club_staff` (admin) → `club_remove_member` | Admin | M (recep.) / O | role-specific | log | R9, M11, M12, X5, V1, V8 | — | C1 |
| 31 | Change role | — → `club_set_role` | n/a | O | role-specific | log (before/after) | R8, M9, O4, V5 | — | C1 |
| 32 | Transfer ownership | — → `request_` / `accept_` / `approve_ownership_transfer` | n/a | O + recipient + A | role-specific | log | M13, T1–T14 | — | C1 |
| 33 | Publish / unpublish | admin → `clubs.active` (admin RLS, `clubs_publish_guard`) | Admin | A | admin | none today; add `published`/`unpublished` to the log | — | — | C1 |
| 34 | Audit history | — → `club_access_log_list(club)` (C1; not in the prototype) | n/a | O | ≥ | — | R16 (no direct read) | — | C1 |
| 35 | Staff list | settings → `club_staff_list`; RLS `club_staff: read` | Staff | M (e-mails: O, S7) | ≥, RLS | — | P6 | — | C1 |
| 36 | Readiness (read) | settings → `club_readiness` | Staff | M | ≥ | — | — | — | C1 |
| 37 | Coach availability at the club | desk → `coach_availability`; RLS `availability_*: read` | Staff | R | ≥, RLS | — | — | — | C1 |
| 38 | Games at the club | RLS `matches: read`, `club_visible_to_me` | Staff | R | RLS, ≥ | — | — | — | C1 |

**Completeness:** `test.sql` Z1 and Z2 prove that, after the rewrite, no function except `is_staff_of` itself and no policy still uses `is_staff_of`.

**Paths that do not use `is_staff_of` but touch membership.** Each one was read:
- `add_club_staff` / `remove_club_staff`: admin; retired to admin-only migration tools;
- `deletion_refusal` and `request_account_deletion`: §4.5 rules of the plan;
- `club_readiness_rows`;
- `m1_admin_support`;
- `assert_club_editor_as`: rewritten to rank ≥ 2.

**Hiding a button is not enforcement.** Every row above is refused by the database for the wrong rank; the website only follows. The prototype calls the functions and the tables directly as `authenticated`, never through the UI.

## 4. Enforcement design (§11)

### 4.1 Approaches compared

| Approach | One account, many clubs, different roles | Immediate revocation | Audit | Concurrency | Cost |
|---|---|---|---|---|---|
| **A. `role` on `club_staff` + rank helpers (chosen)** | ✔ one row per (club, person) | ✔ next call; running calls ordered by the row lock | log written by the change functions | row lock + per-club advisory | smallest: one column already exists |
| B. Capability table (member × permission flags) | ✔ | ✔ | ✔ | same | 30+ flags to keep consistent; the matrix is hierarchical, so flags add nothing |
| C. JWT custom claims (roles in the token) | ✔ | ✗ until the token refreshes (up to 1 h) | — | — | violates §13 ("don't rely on roles cached at sign-in") |
| D. Postgres role per club | ✗ does not fit Supabase's single `authenticated` role | — | — | — | not viable |

### 4.2 Helpers

| Helper | Volatility | Used by | Behaviour |
|---|---|---|---|
| `club_rank(club)` | stable | everything | 3/2/1/0 for `auth.uid()` at that club; admin is 0 |
| `club_rank_at_least(club, n)` | stable | reads, RLS, stable functions | `club_rank ≥ n OR is_admin()`; no lock, no write |
| `club_can(club, n)` | volatile | every mutation | locks the caller's `club_staff` row **FOR SHARE** for the rest of the transaction; admin passes and is logged (`admin_access`) |
| `require_club_rank(club, n)` | volatile | mutations written as a statement | raises `not_authenticated` / `forbidden` |
| `lock_club_members(club)` | volatile | membership changes | per-club transaction advisory lock (never the `clubs` row, which bookings lock) |

**Every check names its club,** which comes from the argument or from the locked row. Isolation is structural: X1–X7 and MC1–MC4.

### 4.3 Schema

`club_staff`:
- `role` check `owner | manager | receptionist`, default `receptionist`;
- `created_at`, `created_by`, `invitation_id`;
- PK unchanged `(club_id, profile_id)`.

New tables, all with RLS on and **no client grants** (R16, R17):
- `club_access_log`: append-only, with a trigger refusing UPDATE/DELETE for every role (A3, A4);
- `club_invitations`;
- `club_ownership_transfers`: one open per club, unique partial index (T2).

Owner continuity:
- deferred constraint trigger `club_keeps_an_owner`: at commit, an active club has an owner (O5);
- the publish path needs the same check (C1 item; readiness gains "owner assigned").

## 5. Staff invitations (§14)

**The identifier is the account (`auth.uid()`), never an e-mail.** E-mail fails as an identifier because:
- Apple's Hide My Email gives a relay address, which differs per app and can be turned off;
- phone accounts have no e-mail;
- a Google address can be renamed or shared.

**Flow:**
1. **Create.**
   - Who and what: an owner (manager or receptionist), a manager (receptionist only), or an admin (any role, including the first owner).
   - Token: a 32-byte random value, returned once; only its SHA-256 is stored (I1, I2).
   - Limits: 72 h expiry; at most 20 open invitations per club.
   - The inviter's note ("Rami, evening desk") identifies the intended person to the inviter only.
2. **Accept.**
   - The invitee opens the link and signs in with any method: e-mail, Google, Apple (relay or not) or phone. `accept` binds the invitation to **that account** and stops there. No access yet (I3, I4).
   - Another account using the same link is refused (I5). The same account accepting again is harmless (I6).
3. **Confirm.**
   - The inviter, or an owner (or an admin), sees the accepting account: name, sign-in method, masked phone or e-mail as stored, and account age.
   - They confirm that this is the intended person (I8) or refuse (I12, which revokes the invitation).
   - A receptionist cannot confirm (I7). Only now does the membership exist (I9).
   - This step is the answer to "bind to the intended person" when the link is forwarded or intercepted.
4. **Single use.**
   - After confirmation or refusal the link is dead (I10, I11, I14).
   - Expired (I15), revoked (I17, I18), made-up (I20) and signed-out (I21) links are refused.
   - An existing member cannot accept (I19); role changes go through `club_set_role`.
   - A closing account is refused.

| Case (§14) | Behaviour | Check |
|---|---|---|
| Owner invites manager/receptionist | allowed | I1, I8 |
| Manager invites receptionist | allowed; manager invites manager refused | I16, M10 |
| Expiry | refused after 72 h | I15 |
| Revocation | inviter, owner or admin; refused afterwards | I17, I18 |
| Duplicates | several open invitations for one person are harmless: the second acceptance is refused as `already_member` once the first is confirmed | I19 |
| Acceptance | binds the account, awaits confirmation | I3, I4 |
| Wrong account | the inviter refuses at confirmation | I12–I14 |
| Existing membership | `already_member` | I19 |
| Replay | dead after use | I10 |
| Role changes | `club_set_role`, owner only, logged before/after | V5, V10 |
| Removal | owner (anyone but owners), manager (receptionists), self (leave), admin | V1, V8, V9 |

**Not in the prototype; C1 items:**
- a per-account rate limit on `accept` (10 per hour);
- the invitation pages:
  - `/join/[token]`;
  - the confirmation card under Settings → Staff;
- e-mail or WhatsApp sending stays manual: the owner shares the link.

## 6. Concurrency (§13)

### 6.1 Rule

**Changes:**
- Every mutation calls `club_can` **inside its own transaction, before it writes**.
- `club_can` holds the caller's membership row FOR SHARE until commit.
- Every membership change (`club_set_role`, `club_remove_member`, `confirm_club_invitation`, `approve_ownership_transfer`) takes the per-club advisory lock, then the subject's row FOR UPDATE.

**Hence:**
- A change waits for that person's operations already running.
- Every operation that starts later sees the new role.
- When the change returns, nothing that relied on the old role can still commit.
- Roles are never cached: the JWT carries identity only, and the role is read on every call.

**Reads:**
- Reads take no lock and see the role as of their statement.
- An open report therefore never blocks administration, and its next statement sees the change (C6).

**Bookings are not slowed:**
- FOR SHARE locks are compatible with each other, so a person's parallel bookings and colleagues' bookings never wait on roles (C5: 0.16 s and 0.18 s, no wait).
- Membership changes do not touch `courts`, `bookings` or `clubs`, so no new lock order is introduced against the booking path. C4 runs a role change, a removal and the person's own booking together with no deadlock.

### 6.2 Measured (conc.sh, separate sessions; the operation holds its transaction 2 s, and the change starts 0.5 s in)

| Case (§13) | Change waited | Result | Without the lock (`CONTROL=nolock`) |
|---|---|---|---|
| C1 receptionist removed during booking creation | 1.58 s | booking stands; next call by the same sign-in `forbidden` | removal returns in 0.07 s; **booking commits 1.5 s after the removal** (caught) |
| C2 manager demoted during a price change | 1.57 s | price change stands; next call `forbidden` | still waits: `set_club_base_prices` locks the `clubs` row and the log row's FK needs it (incidental, not relied on) |
| C3 receptionist removed during a cancellation | 1.58 s | cancellation stands; next call `not_found` | **cancellation commits 1.5 s after the removal** (caught) |
| C4 role change + admin removal + the person's booking at once | serialized | order: role_changed, removed; no deadlock | — |
| C5 parallel bookings, same and other receptionist | 0.16 s / 0.18 s | no waiting | — |
| C6 transfer approved during the previous owner's report | 0.07 s | report statement 1: 1 row, statement 2: 0 rows | — |
| Browser session left open after a change | — | the same JWT is refused on the next call (C1, C2, C3; V2–V6) | — |

### 6.3 Known bound

Direct table writes (`courts`, `price_rules`, `blocks` delete) are checked by RLS, which cannot lock:
- A single statement that started before a removal committed can still commit just after it.
- That is a window of milliseconds, for one statement.

**Recommendation:**
- Move `blocks` delete into `staff_unblock(block)`, which is also the only unaudited desk action.
- Accept the bound for `courts` and `price_rules` (manager-only, single-statement), or move them to RPCs in the same step if review prefers. Moving them costs about 0.5 day.

## 7. Migration sequence and recovery

Numbers assume 0127 is the next free number after 0.8.0. Each step needs its own authorization; none of it is in 0.8.0.

| Step | Contents | Behaviour change | Down |
|---|---|---|---|
| **0127 club_roles_expand** | columns, `club_access_log`, `club_invitations`, `club_ownership_transfers`, helpers, member/invitation/transfer functions, `admin_set_club_owner(club, profile, reason)` (audited) | none: nothing reads the new rank yet | drop the new objects |
| Admin action | assign the owner of every published club (`admin_set_club_owner`). The preflight lists clubs without one and **refuses 0128** | — | — |
| **Website W1** | `/staff` chooser (`my_club_roles()`), rank-aware navigation, Staff page (invite, confirm, remove, role), `/join/[token]`, transfer request and accept, admin approval queue, `staff_unblock` | works on 0127 and 0128 | revert deploy |
| **0128 club_roles_enforce** | `staff`→`manager`, role check, default `receptionist`, owner trigger, rewrite of the 33 functions and 15 policies (`rewrite.sql` as reviewed SQL, not generated at deploy), S5 duplicate dropped, `club_staff_list` e-mails owner-only (S7), retire `add_club_staff` | enforcement | restore the 33 function bodies and 15 policies from the snapshot shipped in the down file; roles stay. `is_staff_of` treats every member as today, so rollback returns to today's behaviour without data loss |
| Tests | 83 of the 84 existing suite inserts into `club_staff` rely on the default role; each suite that needs manager power states its role. The prototype's `test.sql` and `conc.sh` become CI suites | — | — |
| **C2 (RM)** | reception money E1–E8 on the same helpers | — | — |

**The app (Aux):**
- no management screens;
- calls none of the rewritten functions (stage-compat confirmed 0 missing in M1);
- the optional "Club Management" link reads `my_club_roles()`.

## 8. Decisions for Paul (recommendation first)

| # | Question | Recommendation |
|---|---|---|
| D1 | May managers close the club for a period? (`close_club` only blocks free time; it refuses if bookings exist, so no money moves) | Yes, as in the 6 Dec matrix |
| D2 | Is the cancellation cutoff a manager setting? | Yes, **provided F1 (#323) is merged first**; otherwise owner only |
| D3 | Inviter confirms the accepting account (one extra tap) | Yes: the only reliable binding with Apple relay and phone accounts |
| D4 | Admin reads outside the desk not logged per call | Accept: admins read through admin pages; changes are logged |
| D5 | On an approved transfer, cancel the previous owner's open invitations | Yes (C1 item) |
| D6 | `courts`/`price_rules` direct writes: keep under RLS (millisecond bound) or move to RPCs | Keep for C1, `blocks` delete moves to an RPC |

## 9. Finding F1 (pre-existing, outside the role work)

**The refund cutoff is read when the booking is cancelled, not when it was paid.**
- `settle_payment_on_cancel` (0114) reads `clubs.cancel_cutoff_hours` at cancellation time.
- A club that raises its cutoff after a player paid can turn a "cancelled before cutoff, refund due" into "after cutoff, no refund", retroactively.
- **Today it affects only `court_and_fee`:** online court payment, demo clubs only.
- **It matters before any real online court payment** (Whish).

**Fix: draft PR #323 (0127, isolated).**
- The cutoff is recorded on each booking when it is created.
- Refunds are decided with `least(recorded, club's current)`, so a later change can only help a player who has already booked.
- This is safe for every installed app, because none of them shows a cutoff more generous than the one applied.
- Tests: 13/13. The control reproduces today's retroactive loss.

---

# Addendum, 7 Dec campaign §8–§11 (prototype extended, `test.sql` 130/130, races 23/23, 5 controls caught)

## A. Why 38, 33 and 15 differ (they count different things)

| Count | What it counts | Source |
|---|---|---|
| **41** functions gated today | 34 functions whose body calls `is_staff_of` (33 + `assert_club_editor` itself), plus 7 that go through `assert_club_editor(_as)`: `set_club_venue`, `set_club_image`, `add_club_gallery`, `remove_club_media`, `reorder_club_gallery`, `set_gallery_caption`, `record_media_orphan` | catalogue query, candidate 2 |
| **33** in the rewrite map | the 34 above minus `assert_club_editor`, which is redefined as `require_club_rank(club, 2)`. The 7 media/venue functions therefore follow it without a rewrite | `rewrite.sql` `rank_map` |
| **15** policies on 9 tables | `availability_rules`/`availability_exceptions` read, `blocks` read and delete, `club_payouts` read ×2 (S5 duplicate), `club_staff` read, `coach_clubs` read, `courts` insert/update/delete, `matches` read, `price_rules` insert/update/delete | `pg_policies` |
| **38** operations | what a person does (inventory rows). One operation may use several functions (the calendar: 4 desk reads + the blocks policy), only a policy (block removal: direct DELETE), an admin-only path (#24 payment mode, #33 publish), a path not built yet (#15, #16, #19: reception money), or a new function (#29–#32, #34: staff administration, transfer, log) | §3 |

**Completeness is checked mechanically.** After the rewrite no function except `is_staff_of` itself, and no policy, still uses `is_staff_of` (Z1, Z2). Every staff gate is therefore covered by a rank.

## B. Final role-permission matrix (all six actors)

| Operation group | Visitor | Player | Receptionist | Manager | Owner | MatchSlot admin |
|---|---|---|---|---|---|---|
| Club and court discovery, availability, prices | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Own bookings, payments, cancellations | — | ✔ own only (M1) | ✔ own only | ✔ own only | ✔ own only | ✔ own only (support reads: logged) |
| Desk: calendar, walk-ins, moves, cancellations, blocks, no-shows, guest contact, payment status | — | — | ✔ | ✔ | ✔ | ✔ logged (`admin_access`, `m1_admin_support`) |
| Close for a period | — | — | — | ✔ (D1) | ✔ | ✔ logged |
| Courts, prices, hours, booking rules, club info, photos, public contact, coaches | — | — | — | ✔ | ✔ | ✔ logged |
| Cancellation cutoff | — | — | — | ✔ after #323 (D2) | ✔ | ✔ logged |
| Financial reports, payments list and CSV, balances, payouts | — | — | — | — | ✔ | ✔ (admin pages) |
| Refund settlement; reception-money corrections of others; waive | — | — | — | — | ✔ | ✔ logged |
| Invite / remove receptionists | — | — | — | ✔ | ✔ | ✔ logged |
| Invite / remove managers; change roles | — | — | — | — | ✔ | ✔ logged |
| Ownership transfer | — | accept if named | accept if named | accept if named | request, cancel | approve or refuse (reason required) |
| Owner recovery or first owner | — | — | — | — | — | ✔ `admin_set_club_owner`, reason required, logged |
| Access log | — | — | — | — | ✔ (by name) | ✔ |
| Payment mode, service fee, publish/unpublish, verification, moderation | — | — | — | — | — | ✔ |
| Leave the club | — | — | ✔ | ✔ | ✔ unless last owner | — |

**Rule for sensitive operations.** Every write above is one database function. It checks the rank with `club_can` in its own transaction, so hiding a button is never the control.
- The exceptions are the direct table writes in §D, which RLS checks per statement.

## C. Decisions D1–D6: recommendation, alternative, implication

| # | Recommendation | Alternative | Implication of the recommendation |
|---|---|---|---|
| D1 managers close for a period | **Yes** | owners only | `close_club` blocks free time and refuses if bookings exist, so no money moves; a manager covers the day-to-day |
| D2 cutoff for managers | **Yes, once #323 is merged** | owner only | without #323, raising the cutoff retroactively removes refunds; with it, a change can only help existing bookings |
| D3 inviter confirms the person | **Yes** | bind at acceptance (forwarded links work for whoever opens them first) | one extra tap per new staff member; the only reliable binding for Apple relay and phone accounts (§E) |
| D4 admin reads outside the desk not logged per call | **Accept** | log every admin read (a stable function cannot write; would need volatile reads) | admin changes and desk reads are logged; report reads by admins are not |
| D5 transfer ends the previous owner's open invitations | **Yes** (implemented: T17b) | keep them | no access granted later in the old owner's name |
| D6 courts and prices by direct table writes | **Move to RPCs in C1** (changed from 6 Dec, see §D) | keep RLS | about one day of work; gives audit and race-free revocation |

## D. Direct table writes for courts and prices: assessment

| Concern | Direct write under RLS (today) | Function with `club_can` |
|---|---|---|
| Authorization | correct per statement (`club_rank_at_least`, R12–R14, X7) | correct, the same rank |
| Revocation race | a statement that began before a removal committed can commit just after it (milliseconds, one statement) | **ordered**: the removal waits (C1, C3) |
| Audit | **none**: no actor or before/after on `courts` or `price_rules` | each change logged with actor, before and after |
| Validation | spread over CHECK constraints and triggers; partial edits possible (a court renamed without its prices) | one place; several rows in one transaction (bulk §21) |
| Concurrency with bookings | courts deactivation races are covered by an existing trigger (`court_deactivation_race.sh`) | same trigger, unchanged |

**Conclusion.** The weakness is **audit, not authorization**. Prices change money, so an owner must be able to see who changed a price. Recommendation: `set_court(…)`, `deactivate_court(…)` and `set_price_rules(court, rules[])` (rank 2, logged), and revoke the direct `insert/update/delete` grants in the same migration (0128+ roles step).

## E. Invitations (§9), every case

| Case | Behaviour | Check |
|---|---|---|
| Owner invites manager; owner or manager invites receptionist | allowed; a manager inviting a manager is refused | I1, I16, M10 |
| Duplicate invitation (two links for one person) | harmless: the second becomes `already_member` once the first is confirmed | I19 |
| Expired | refused after 72 h; confirmation allowed up to 7 days after expiry, then refused | I15 |
| Revoked | refused | I17, I18 |
| Accepted twice | the same account: harmless; another account: refused | I5, I6 |
| Forwarded, or the wrong account accepts | the inviter sees the accepting account and refuses it; the link is dead | I12–I14 |
| Existing staff invited again | `already_member`; roles change through `club_set_role` | I19 |
| Inviter loses rights before acceptance | their confirmation is refused; an owner can still confirm | I22, I22b |
| Ownership transfer with invitations pending | the previous owner's open invitations are revoked | T17b |
| Multiple clubs | independent: one account can be a receptionist at A and a manager at B | I23, MC1–MC4 |
| Google, Apple, Apple private relay, phone | the binding is the **account** (`auth.uid()`), never an e-mail; confirmation shows name, sign-in method, masked contact and account age | I3, I8 (design §5) |
| Deleted or closing account | accept: `account_closing`; confirm: `account_closing` | I24 |
| Secrets | the token is shown once and only its SHA-256 is stored (built-in `sha256`, no extension); the log has no token or hash column and no token value | I2, I25, I25b |
| Access before confirmation | none | I4 |

**Owner's view (plain words), Settings → Staff:**
1. **Add staff:** choose *Receptionist* or *Manager* and type a note ("Rami, evenings"). MatchSlot shows a link to send by WhatsApp. It works once, for 3 days.
2. **Waiting for you:** "Rami Haddad (signed in with Apple, phone ••• 21, account 2 days old) accepted your link for **Receptionist**." Buttons: **Yes, that's Rami** / **No, not this person**.
3. **Team:** the list with each person's role, plus **Change role** and **Remove**.

## F. Ownership transfer (§10), every case

| Case | Behaviour | Check |
|---|---|---|
| To an existing manager | request → accept → admin approves with a reason → atomic | T1–T9 |
| To a newly invited person | invite (manager), accept, confirm, then transfer. One identity flow | T18 path = I1–I9 + T1–T9 |
| Cancellation | by the requester, the recipient or an admin | T15, T15b |
| Expiry | 7 days; the expired transfer is closed and logged, and a new request is allowed | T16, T16b |
| Concurrent requests | one open transfer per club (unique index) | T2 |
| Recipient removed meanwhile | approval closes it as `stale` (not left open) | T13 |
| Either account deleted | owners and staff cannot start an account deletion (`staff_role`); a closing account cannot be confirmed or assigned | I24, R-rules |
| Last owner | cannot leave or be removed (commit-time check) | O5 |
| Previous owner afterwards | manager, removed, or co-owner (`keep_previous_as`) | T9, T17 |
| Previous owner's open invitations | revoked | T17b |
| Immediate enforcement, stale sessions | the next call with the same sign-in sees the new role | T10, T17c, V2–V7 |
| Concurrent booking operations | approval does not wait on reports, and bookings never wait on roles | C5, C6 |

**Recovery.**
- An active club always has an owner (commit-time check).
- If the only owner loses access (lost phone, left the business), a MatchSlot admin runs `admin_set_club_owner(club, person, reason)`.
  - It requires a reason; it removes no one; it refuses a closing account.
  - It is written to the club's own log with the role before (R1–R3).
  - Nothing bypasses this path silently. The prototype offers no direct `club_staff` writes to clients (R18).

## G. Staff audit trail (§11)

**Record** (`club_access_log`): time, actor, actor's rank (owner, manager, receptionist, admin, system), club, subject, action, role before and after, reference (invitation or transfer), reason, `request_id` and `origin`.
- `request_id` is the caller's `x-request-id` when it is a UUID (correlation, L5).
- `origin` is `app`, `admin` or `system` (L5b).

**No personal data is copied into the log.** People are ids, and names are joined at read time, so a deleted account shows as "(closed account)" (L6).

**Who reads it.**
- Owners, through `club_access_log_list(club, limit, before)`: by name, newest first, 50 per page, at most 200 (L1).
- Admins, through admin tools.
- Managers, receptionists and other clubs are refused (L2).
- Nobody reads the table directly (R16).

**Integrity.**
- No client can insert (L3) or read directly.
- UPDATE and DELETE are refused for **every** role by a trigger, including the table owner (A3, A4).
- A rolled-back change leaves no log row (L4): the row is written in the change's own transaction.

**Trust boundary.**
- A database superuser can disable the trigger; the application roles cannot.
- Tamper evidence beyond the database would need an external copy: daily export to storage with a hash chain. That is proposed, not built.

**Volume and retention.**
- At 200,046 rows, an owner's page of 50 answers in milliseconds (`club_id, at` index; L7).
- Proposal: keep 24 months online. After that, monthly export to cold storage, then delete through a maintenance function that is itself logged as a `system` row. Paul's decision.

**Views planned for the owner's screen:**
- "Team changes": role changes, joins and removals.
- "MatchSlot support access": admin actions, grouped by day.
- "Transfers".
- A raw event list only on request.
