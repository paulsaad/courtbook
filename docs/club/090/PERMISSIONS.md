# MatchSlot 0.9.0 — club workspace: who can do what (draft)

Enforced in the DATABASE (drafts 0140–0142); the website only hides what the database would refuse. Tested by
`supabase/tests/club090/test.sh` (32 checks; controls `nogate`, `blockfree`, `cancelcount`, `utcday` each fail it) and in
a real browser by `supabase/tests/club090/portal.sh` (46 checks).

| Area | Receptionist | Manager | Owner | Player / other club's staff |
|---|---|---|---|---|
| Overview: courts now, today's bookings, recent activity | ✓ | ✓ | ✓ | not found |
| Overview: money today | — ("shown to managers and owners") | ✓ | ✓ | not found |
| Calendar, walk-ins, move, cancel, no-show, block a court | ✓ | ✓ | ✓ | not found |
| Bookings list | ✓ | ✓ | ✓ | not found |
| Customers (name, phone, history at this club only) | ✓ | ✓ | ✓ | not found |
| Record a payment (cash into own drawer, card) | ✓ | ✓ | ✓ | not found |
| Void own payment (24 h, drawer open) | ✓ | ✓ | ✓ | — |
| Day totals on the Money page | — | ✓ | ✓ | — |
| Reports (usage) + CSV | — (page refused, CSV 403) | ✓ up to 93 days | ✓ up to 93 days | not found |
| Money report | — | club yesterday and today | 93 days | — |
| Refund handed back, waiver, adjustment | — | — | ✓ (reason required) | — |
| Courts, hours, prices, club details, close courts | — | ✓ | ✓ | — |
| Team: invite, change role, remove | — | — | ✓ (club keeps one owner) | — |
| Ownership transfer | — | — | request; admin approves | — |

Platform admin (not a club member): the database's club gates pass for an admin (`club_rank_at_least`,
`club_can`: "admins pass"), and every CHANGE made that way is written to the club access log in the same transaction.
Money in the overview stays `not_permitted` for an admin (it follows the club rank, which is 0). The website does not
open `/staff/<slug>` for an admin (not found; `/staff` points to MatchSlot admin). Whether admins should keep the
change path at all is decision D-A1.

Notes
- "Not found" = the website's not-found page with nothing of the club on it. With the app's root `loading.tsx` the
  page shell streams first, so Next.js answers HTTP 200 for it (the same as every other not-found page in this app).
- A role removed while a page is open: the next call is refused by the database (`require_club_rank` re-checks every
  call); the website shows the refusal, not stale success.
- The money window for managers is counted in the club's days (fixed in this branch: it used the server's UTC date,
  which gave a manager a third day between 00:00 and 02:00 Beirut). Test P4z; control `utcday` fails it.
