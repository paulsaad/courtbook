# 0.9.0 — corrections after the independent review of #458 (13 Dec)

Branch `club/090-c6` (PR #458, DO NOT MERGE). Supersedes the backend `a9ce934d` named to Aux earlier on 13 Dec. Drafts
changed: `0140_club_roles.sql` (→ migration 0136) and `0151_club_customers.sql` (→ 0146). Nothing else in the database
changes. No new grant; no new power for anyone.

## 1. F-A1 — customer phone privacy for platform admins who are not members of the club

### What the review found, and what I found on checking it

| # | Weakness | Confirmed? | Size |
|---|---|---|---|
| R1 | The masked walk-in key was `md5('guest:' || name || '|' || digits)`. The name is returned with it and a Lebanese number has 7–8 digits, with the last 3 shown | **Yes** | At most ~10^5 guesses, offline, unrecorded: a few milliseconds of computation per customer |
| R2 | Phone search for such an admin kept the members' prefix rule (`phone_matches`, `phone_digits_match`) | **Yes** | About 10 recorded calls per hidden digit, under 100 per number |
| R3 | (found on checking R2) **an exact-number search would not be enough**: with the last 3 digits shown and a known operator prefix (03, 70, 71, 76, 78, 79, 81) about **1,000** recorded calls rebuild the number | Yes | So the phone search is closed for such admins, not narrowed |
| R4 | (found on checking) the **desk calendar** (0125's `desk_bookings`, `desk_booking`) returned walk-in phones in full to such an admin, for any 8-day window. It was recorded, but **every other mask was bypassed through it** | **Yes, not in the review** | A full walk-in phone list, one recorded call per week of history |
| R5 | (found on checking) `club_recent_guests` masked phones, but the website's walk-in form **copies a suggestion's phone into the new booking** (`DayCalendar.tsx`, line ~1968). A masked number would have been stored as a customer's phone | Yes (data quality, not disclosure) | — |
| R6 | Error messages, exports | **Not affected.** No `raise` carries a phone; the CSV exports (`payments.csv`: `payments_list`; reports: `club_usage_report`, `club_period_report`) contain no phone | — |

The protected data is the **walk-in** phone: the club's own customers, who have no MatchSlot account. A player's
account phone is in `profiles`, which a platform admin reads directly (`profiles: read own` = own row **or
`is_admin()`**, 0.8.0). That is the platform's account administration (closure requests show it too). It is unchanged
here: masking it in club reads is cosmetic, and changing account administration is outside this correction. It is listed
as a decision for Paul (register, decision list).

### The correction (smallest that closes all of it; no cryptography, no new table, no new grant)

For a platform admin who is **not a member** of the club (`admin_customer_read`, unchanged rule: a member of any rank,
including an admin who is also a member, sees exactly what they saw before):

1. **No phone search.** A search made only of digits and phone punctuation is refused with `phone_search_members_only`.
   Digits inside a mixed search are ignored (name only). Members keep the full phone search.
2. **Positional keys.** `customer_key` = `'masked:' || <position in the ordered answer>` (1, 2, … across pages). Ties
   in the order are broken by `md5(key)` instead of the key's text, so the order compares no digits. Nothing in a key
   can be recomputed from a name and a guess. (The member path, and `club_customer_bookings`, which is members-only
   (OD-3), are unchanged.)
3. **The desk calendar masks** walk-in phones (`desk_bookings`, `desk_booking`), recorded exactly as 0125 recorded it
   (`desk_booking` with the booking). The recording now happens only after the gate admits the caller.
4. **Recent guests give no phone** to such an admin (names only, one row per name), so nothing masked can be copied into
   a new booking.
5. Unchanged: masked display `•••` + last 3 digits in customers, Find, contacts, calendar; every read recorded in
   `admin_support_access`.

**Support access that remains** for a non-member admin: the club's customer list and name search (masked), Find by name
(masked), the desk calendar and booking contacts (masked), recent guest names. Customer money history remains
members-only. The website's Customers and Find pages are member-only already (`memberOf`); the website's admin path is
the desk calendar.

**Client contract changes** (website: none needed; app: Aux to check):
- `club_customers`, `club_find_bookings`: new error `phone_search_members_only` (admins only);
- masked key format `masked:<n>` (was `masked:<32 hex>`);
- `club_recent_guests`: `phone` is `null` for admins;
- `desk_bookings`, `desk_booking`: `guest_phone` masked for admins.

Function names, arguments, result columns and grants: unchanged (the internal `admin_customer_read` gained an optional
`p_booking`; it is revoked from every client role).

## 2. Authorization consistency — `or is_admin()` around the read gate

0140 rewrites each 0.8.0 `is_staff_of(club)` gate to `club_rank_at_least(club, n)`, which **already admits an admin**.
The 0.8.0 functions that had written `is_staff_of(club) or is_admin()` kept a redundant `or is_admin()`. That let an
admin past the gate's other conditions. Today the only such condition is 0153's retired device-test fixture rule;
tomorrow it could be any condition added to the central gate.

All functions with the pattern (audited on the built database):

| Function | Before | Now |
|---|---|---|
| `club_booking_contacts`, `club_recent_guests` | `club_rank_at_least(c, 1) or is_admin()` | `club_rank_at_least(c, 1)` (0151 explicit) |
| `club_common_duration`, `club_courts_free_now`, `desk_request_outcome` | same | same correction, in 0140's rewrite step |
| `club_readiness` | `club_rank_at_least(c, 2) or is_admin()` | `club_rank_at_least(c, 2)` |
| `club_removal_requests` | `club_member_rank_at_least(c, 2) or is_admin()` | **kept on purpose**: handling a walk-in's removal request is a MatchSlot duty (0151 WS1). The members-only gate does not admit admins, so the alternative is not redundant |
| `club_visible_to_me` | `… or club_rank_at_least(c, 1) or is_admin()` | **kept**: whether a club exists for this viewer, not club data. Admins preview unpublished clubs. A retired fixture is already hidden by `club_id_readable_by_me` and the `clubs: read` policy |
| `match_detail` | `… or club_rank_at_least(…, 1) or is_admin()` | **kept**: game moderation (reports) is platform-wide |

The 0140 rewrite now removes `(club_rank_at_least(x, n) or is_admin()) then raise` in every read. Test X1 proves that no
function on the built database keeps that form.

## 3. In-flight operations: what revocation guarantees, exactly

PostgreSQL READ COMMITTED; every statement in a plpgsql function sees the data committed when that statement starts.

| Case | What happens | Why |
|---|---|---|
| A **change** (club_can / club_member_can) already past its gate when a **suspension or closure** commits | **It completes and commits.** | The bar is read at the gate. Suspension writes `account_suspensions` and takes no lock that the change holds or waits for. The window is that one transaction's remaining duration (milliseconds; bounded by the statement timeout). The change is attributed to the actor in the ledger and access logs |
| A change whose gate statement starts **after** the suspension/closure commits | **Refused** (`forbidden`), even with a token signed before the suspension | revocation_api S2/C1, through the API |
| A change and a **removal or demotion** of the same member at the same time | **Serialized.** The change holds the member's `club_staff` row FOR SHARE; removal and role change take it FOR UPDATE. Whichever locks first finishes first. A change waiting behind a committed removal re-reads the row, finds none, and is refused. Behind a demotion it re-reads the new role | 0140 lock order (`perm_races`, `matrix_races`) |
| A **read** running when any revocation commits | It answers from data committed when it started. The next read is refused | reads take no membership lock (by design: no lock contention at the desk) |
| **Late client response**: the change committed before the suspension, the answer was lost, and the app retries with the same request id after the suspension | The retry is **refused** (`forbidden`): `staff_book_req` and the payment calls check the gate on every call, replays included. The booking or payment **exists**, and the club's other staff see it. The suspended person's device shows a refusal | intended: a suspended account learns nothing more |

**Is a further correction necessary?** I recommend **no**. The only gap with suspension/closure is one operation that was
already authorized when it began, completing within milliseconds. It is the same guarantee a removal gives a read. Removal
and demotion are already strictly serialized for changes. Closing the gap would mean locking every membership row of the
person inside `admin_suspend` (an applied 0.8.0 migration, so a redefinition in a draft) and re-checking the bar after
the lock in `club_can`/`club_member_can`. That buys a few milliseconds of certainty at the cost of a lock wait in the
admin's suspension. Proportionate only if Paul wants "no change commits after the suspension commits" as a stated
guarantee. It is listed as an optional decision.

**Not claimed:** that a suspension cancels a transaction in progress, or that it invalidates tokens (tokens stay valid;
the database refuses the next statement).

## 4. Evidence (local)

`supabase/tests/club090/revocation_api.sh`, through the local PostgREST, one token per person signed once: **79 of 79**.
- S/C/K (suspension, closure, owner control) as before.
- **A1–A12**: masked lists, positional keys across pages, not the former md5 keys. Phone search refused (5 digits,
  full number, `+961` + 3 digits; customers and Find), while the owner's identical searches answer. Digits ignored in
  mixed searches, with the owner control. Find by name: same bookings as the owner, masked. Contacts masked. Recent
  guests: no phone, unique names. Desk calendar and single booking masked, recorded with the booking. Every answered
  read recorded once, refused ones not recorded. The owner is never recorded.
- **B0–B2**: the review's attack. A known name followed by any digits gives the admin one identical answer. The control
  shows the same queries do vary for a member, so the test would see an oracle.
- **M1–M3**: the admin who is also a receptionist of the club is a member there (full search, real keys, not recorded);
  at another club, masked and recorded.
- **Z1**: a member of one club is refused at another (customers, Find, recent guests, calendar).
- **X0–X2**: the admin is admitted to the 5 gate functions at an ordinary club, and refused at a retired fixture.
  X1: no `club_rank_at_least(…) or is_admin()) then raise` remains anywhere.

Removed, demoted, suspended and closing accounts: `access_matrix.sh`, every path, by default (see the qualification table).

Planted defects (`controls/run.sh revocation_api`): **6 of 6 caught**:
- `prefix` (the admin's phone search back) → A4 B1;
- `md5key` → A2 A2b B2;
- `recentphone` → A8;
- `deskraw` → A9;
- `bypass` (`or is_admin()` back) → X1 X2;
- `nobar` (no suspension/closure bar) → S2 C1.
