# MatchSlot 0.9.0 — club workspace: who can do what (authorization matrix)

Decided by Paul on 11 Dec (D-A1, D-R1, D-P1, D-M1, OD-2; `PILOT-DECISIONS-090.md`). Three club roles (D-R1), enforced
by the database and its API (the RPCs), never only by the website.

Enforced in the DATABASE (drafts 0140–0153); the website only hides what the database would refuse. Tested by
`supabase/tests/club090/test.sh` (controls `nogate`, `blockfree`, `cancelcount`, `utcday` each fail it), every path ×
every caller by `access_matrix.sh` (D-A1 as decided, then allowed, missing and misspelt for the admin), and in a real
browser by `portal.sh`.

| Area | Receptionist | Manager | Owner | Platform admin (not a member) | Player / other club's staff |
|---|---|---|---|---|---|
| Overview: courts now, today's bookings, recent activity | ✓ | ✓ | ✓ | read | not found |
| Overview: money today | — ("shown to managers and owners") | ✓ | ✓ | — (`not_permitted`) | not found |
| Calendar, walk-ins, move, cancel, no-show, block a court | ✓ | ✓ | ✓ | read only (D-A1); never during set-up either | not found |
| Bookings list | ✓ | ✓ | ✓ | read only | not found |
| Customers: name, phone, history — legitimate customers of THIS club only (D-P1) | ✓ | ✓ | ✓ | read only | not found (no global player directory, no cross-club access) |
| Record a payment (cash into own drawer, card) | ✓ | ✓ | ✓ | — (never: WS23) | not found |
| Void own payment (24 h, drawer open) | ✓ | ✓ | ✓ | — | — |
| Day totals on the Money page | — | ✓ | ✓ | — | — |
| Reports (usage) + CSV | — (page refused, CSV 403) | ✓ up to 93 days | ✓ up to 93 days | read | not found |
| Money report (reading) | — | the last 93 club days (D-M1) | any period, ≤ 93 days each | — (OD-3: members only) | — |
| Refund handed back, waiver, adjustment, corrections | — | — (D-M1 grants reading only) | ✓ (reason required) | — (never) | — |
| Courts, hours, prices, club details, photos | — | ✓ | ✓ | only a NEW club before approval (onboarding assistance, logged); otherwise — | — |
| Close courts for a period | — | ✓ | ✓ | — | — |
| Desk drawers, the desk ledger, customers' money history, staff close (internal club money) | own drawer / per booking, the last 93 club days; own staff close today | ✓ the last 93 club days | ✓ any day (≤ 93 days per period) | — (OD-3) | — |
| Remove a walk-in guest's details on request (WS2) | — | ✓ | ✓ | ✓ (privacy requests that reach MatchSlot; logged) | — |
| A retired device-test fixture club (dfx-090-club.1) | — | — | — | — (excluded from every read and list) | — |
| Platform money: online payments and fees, refunds due online, settlements | — | — | ✓ (own club) | ✓ (OD-3) | — |
| Record a payout (MatchSlot → club) | — | — | — | off for the pilot (`payouts_disabled`) | — |
| Team: invite, change role, remove | — | reception only | ✓ (club keeps one owner) | — | — |
| Ownership transfer | — | — | request | approves (platform duty; never a transfer to themselves) | — |
| Onboarding, approval, publication, moderation, first owner | — | — | — | ✓ (platform duties, with reason, logged; never themselves as owner) | — |
| Publish a NEW club without an owner (OD-2) | — | — | — | refused (`club_not_ready` / `club_not_approved`) | — |

Platform admin (D-A1, decided 11 Dec): **read-only** for a club's operational records. `club090.admin_club_changes`
is recorded as `refused` by 0140; a missing or misspelt value is also read-only, and only a deliberate row with exactly
`allowed` would reopen non-money changes (audited). No financial operation is ever permitted by admin status alone
(`club_member_can`, WS23): payments, drawers, voids, refunds, waivers and adjustments need club membership and rank.
MatchSlot's explicit platform duties stay available: onboarding assistance for a NEW club before approval (an explicit
list: identity, contact, location, hours, courts, prices, photos; never staff, desk or money), approval and publication
(0153), moderation, assigning the first owner (0150; never themselves) and approving an ownership transfer, each with a
written reason or an access-log row. OD-3: the club's internal money is read by its members only; MatchSlot reads
platform money (online payments and fees, settlements). Payout recording is off for the pilot. Money in
the overview stays `not_permitted` for an admin. The website does not open `/staff/<slug>` for an admin.

OD-2 (decided): a new club cannot be approved or published without an assigned owner (0153 onboarding rows; tests
`onboarding.sh` N4, N4b). Clubs in service before 0.9.0 keep operating without one; MatchSlot's overview
(`admin_clubs_onboarding`) lists each ownerless club and what waits for its owner (E3, E4).

Notes
- "Not found" = the website's not-found page with nothing of the club on it. With the app's root `loading.tsx` the
  page shell streams first, so Next.js answers HTTP 200 for it (the same as every other not-found page in this app).
- A role removed while a page is open: the next call is refused by the database (`require_club_rank` re-checks every
  call); the website shows the refusal, not stale success.
- The managers' 93-day money window is counted in the club's days, not the server's UTC date. Tests P4z, S1, S1b, S2;
  control `utcday` fails it.
- Review of #435 round 2 (WS3): ONE rule decides every read of a club's internal money, `club_money_day_visible`
  (0141): owner any day; manager or receptionist the last 93 club days (never more, whatever the setting says);
  anybody else never. A refusal outside the window is `outside_money_window` (no longer `forbidden`); in a customer's
  history the visit stays and its paid/owed/owed back are hidden (`money_hidden`). The overview's money for an old
  day was the bypass the review found (`club_overview` p_day). The booking's agreed price is booking terms, not money
  history. Proved for seven callers × five club days × eight reads by `money_visibility.sh`; the CSV by `portal.mjs` C2/C3.
- Consequence to confirm (decision PD-M2): a debt older than 93 club days is not visible to the desk; the owner collects it.
