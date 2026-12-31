# WS10 session revocation and WS11 platform-admin privacy — 13 Dec night (Main)

> **Corrected after the review of #458: `club/090-c6` `983b821b` (`SECURITY-REVIEW-458-CORRECTIONS.md`: no admin phone search, positional keys, desk calendar masked). Before that (13 Dec, `ee395cb8`): F-R1, R-2 and F-A1 are IMPLEMENTED in drafts 0140, 0151 and
> 0153 (not proposals any more); the access matrix now includes the four callers by default (826 checks, 0 failed)
> and `revocation_api.sh` proves the refusal through the real API with one unchanged token (35/35).**
> **Correction to the overnight severity of F-R1:** the product refuses a closure request from anyone who is club
> staff (0086 `staff_role`, for the person's own request and for an admin-recorded one), and the 0086 lockout refuses
> a closing account's own acceptance of an invitation. So a club member with a closure under way arises only if an
> admin adds a closing account with `add_club_staff` (no closure check) or by a direct database change. F-R1 was a
> defence-in-depth gap with one admin-only path, not a routine exposure. **R-2 (suspension) was routinely reachable**:
> `admin_suspend` suspends any non-admin account, club staff included; that is the exposure the correction closes.

Measured on a local copy of club090 (0001–0135 + the 14 drafts as reviewed, `local_build` `bf891d4d`). No draft changed.

## WS10 — what each kind of revocation does

| Event | What changes | Effect on club operations | Window |
|---|---|---|---|
| Sign-out (this device) | that refresh token revoked | the access token still works | ≤ token life (1 h) |
| Sign-out everywhere / admin revokes sessions | every session and refresh token deleted | the access token still works (`session_revocation.sh` V1) | ≤ 1 h |
| Refresh-token revocation | no new access token | the current one still works | ≤ 1 h |
| Access-token expiry | — | every call refused | — |
| **Membership removed** | `club_staff` row deleted | **next call refused** (read and write), whatever the token; a write already running finishes first, the removal waits for it (FOR SHARE), the next is refused (V2, V3; `perm_races.sh` both orders for every 0.9.0 write) | immediate |
| **Demotion** (manager → receptionist) | role updated | next call answered at the new rank (matrix "demoted": 0 failures) | immediate |
| **Account closure started** (`deletion_requested`) | ban within minutes (deletion worker), sessions revoked | **F-R1: club powers kept** until the token expires: 35 of 59 club paths still let the person through (customer lists with phones, money reports, desk bookings, payments, drawers, invitations, late arrival, notes). Only tables carrying 0086's lockout trigger refuse their writes (`account_closed`); 40 of 86 public tables do not have it, including every 0.9.0 club table (`club_ledger`, `cash_sessions`, `club_invitations`, `booking_notes`, `booking_proposals`, `club_access_log`, `customer_removal_requests`, …) | ≤ ~1 h 15 min (ban ≤ 15 min + token) |
| **Platform suspension** (`account_suspensions`) | nothing about sessions | **every club power kept** for as long as the suspension lasts (45 of 59 paths; the other 14 are admin-only or refused by other rules) | the suspension's length |
| Ban (Auth) | no sign-in, no refresh | current token still works | ≤ 1 h |

**No function relies on a role claim.** The database reads the caller's role from `club_staff` inside every call. The only
claims read are `amr` (recent sign-in for closure, 0086) and `session_id` (push, 0124). Verified by grep over all
migrations and drafts.

Evidence: `supabase/tests/club090/access_matrix.sh` with `REVOKED=1` (new, opt-in: four more callers made from Cedars'
staff — removed, demoted, closing, suspended): 826 checks; on the drafts as reviewed **80 fail (closing 35, suspended
45, removed 0, demoted 0)**; the plain matrix is unchanged (590 checks, PASS).

### Proposed correction for F-R1 (not applied; Paul decides)

`docs/club/090/proposals/F-R1-closing-account-club-powers.sql`: the six club-rank helpers (`club_rank`, `club_can`,
`club_member_can`, `club_member_rank_at_least`, `is_staff_of`, `assert_club_editor_as`) treat a caller whose account
closure has started as having no club rank. Same signatures, grants and FOR SHARE locking. On a scratch copy with it
applied: **closing 0 through** (all 59 refused), every other caller unchanged. It belongs in draft 0140 (migration
0136) and changes its sha, the manifest and `local_build`: a reviewed-backend change.

**Trial (13 Dec, scratch branch never pushed, `0221ed0e`): the correction folded into drafts 0140 and 0153, full local
qualification** (`evidence/c4/matrix_0221ed0e_fr1`): 52 of 54 club090 suites pass, core suite 407/0, privileges
(helper grants, strict, inventory) PASS, `REVOKED=1` matrix: **closing 0 through**, suspended 45 (R-2), every other
caller exact. The two failures are artefacts of the trial method, not of the correction: `draft_definitions` (the
trial appended second definitions instead of editing the first, and `is_staff_of`'s replacement is not yet on the
listed replacements) and `setup_boundaries_controls` (control "generic" searches `club_can`'s old line text). A real
fold-in edits the definitions in place and updates both.

### Decision R-2 (Paul)

Should a **platform-suspended** account keep club staff powers? Today: yes (suspension is the community moderation
tool; club membership belongs to the club owner). Options: (a) keep, and the admin removes the membership when a
suspension concerns club work; (b) suspension also blocks club powers (one more condition in the same helpers).
Recommendation: (b) for money and customer data, as it is the conservative choice for a pilot; the owner can re-add
the person after the suspension.

### Exposure window, stated

After a membership removal: none (next call). After closure or ban: up to the access token's life (1 h) plus the
time to the ban (the deletion worker, ≤ 15 min) — closed to zero by F-R1's correction for every club path. After a
suspension: unbounded unless R-2 (b).

## WS11 — platform admin access to club data (D-A1 as decided: read-only)

| Area | Admin | Recorded in `admin_support_access`? |
|---|---|---|
| Desk calendar, one booking (`desk_bookings`, `desk_booking`, `desk_occupancy`, `desk_cancelled_bookings`, `desk_payment_states`, `club_cancel_booking`) | read (and the duty cancel) | **yes** (`m1_admin_support`) |
| Customer lists **with phones**: `club_customers` (both), `club_find_bookings`, `club_booking_contacts`, `club_recent_guests` | read | **no — F-A1** |
| Club overview, usage report, invitations list, setup preview | read | no (no phones) |
| Club access log | read | itself a log |
| Club money (drawers, ledger, customer money history, staff close, money day, period reports with club money) | **refused** (OD-3/WS23: members only) | — |
| Any change to club data, any money write | **refused** (D-A1 refused, fail-closed on a missing or misspelt setting; WS23) | — |
| MatchSlot duties (service fee, payment mode, first owner, approvals) | allowed | `club_access_log` / own records |
| Impersonation | none exists (no function acts as another user for a client; the service-key `_as` media functions are called only by the website's own routes) | — |
| Another club | same rules as any club | — |

**F-A1 (gap, not an unauthorized path):** an admin can read a club's full customer list with phone numbers through four
functions without a database record, while the desk calendar's reads are recorded. Proposed (minimum necessary):
record them like the desk (`perform m1_admin_support('customers', p_club)` after each function's rank check) **and**
mask phones for an admin who is not a member of that club (last 3 digits), unless Paul wants full phones for support.
Approved behaviour (D-A1 reads) is otherwise unchanged. 0.8.0 (live today): O-W1 stands — the admin sees phones on the
desk calendar, recorded.
