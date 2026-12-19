# MatchSlot data retention: policy and implementation (Main, 19 Dec; Paul's D5)

**Principle (D5).** The privacy page names a period only if the system already enforces it automatically. That holds
for every account, closed-test users included. A proposed period here is a proposal until three things happen:
1. Paul approves it (with counsel where marked).
2. The purge that enforces it is deployed.
3. The page wording changes in the same release.

`legal.test.tsx` refuses any period on the page that the code does not enforce.

## 1. What is enforced today (on staging; stated on the legal-4 privacy page)

| Data | Rule | Enforced by | On the page |
|---|---|---|---|
| Phone record for notifications | deleted 90 days after the last check-in | 0135 `push_maintenance` (15-minute worker) | yes |
| Delivery records (push outbox) | deleted after 7 days | same | yes |
| Notification read audit | deleted after 30 days | same | no (internal) |
| Unconsumed push events | deleted after 1 day | same | no (internal) |
| Booking-note text | erased 400 days after the booking ends, and at once when the player deletes the account | 0141 `club_retention_maintenance` (same worker) | yes |
| Report evidence (copy and reporter's note), admin notes | cleared once 180 days have passed; runs on the next report or admin visit, with no timer | 0082 | yes, described as it runs |
| Photo upload times | kept 1 day | photo rate limit | yes |
| Booking holds | expire after minutes | booking engine | yes |
| Account deletion | deleted or anonymised as on `/delete-account`; the worker retries every 15 minutes | 0.8.0 deletion pipeline | yes |

## 2. Not enforced today: kept until the account is deleted, or with no limit

The page says plainly that no period is set yet for the items marked "page".

| Data | Today | Proposal (needs Paul; counsel where marked) | Implementation |
|---|---|---|---|
| Lesson chat | kept with the lesson | 1 year after the lesson | draft 0162 `lesson_chat` |
| Game chat | kept with the game | 1 year after the game; not while an open report or legal hold concerns the message | draft 0162 `game_chat` |
| Read Bell notices | kept | 1 year after creation; unread notices are kept | draft 0162 `read_notices` |
| Decided coach applications | kept | erase the content (data, reason) 2 years after the decision; keep the decision row | draft 0162 `coach_applications` |
| Past lessons, participants and recorded amounts | kept (page) | **counsel:** the accounting or evidential period for lesson payments that coaches record. Proposal: 5 years | draft 0162 `lessons` |
| Bookings, club ledger, drawers, desk payments | kept; anonymised when the player deletes the account | **counsel:** the Lebanese accounting period for club records (the 30-day deletion aim and "period the law requires", page L10–L11) | not drafted (money records) |
| Reports (the row after evidence is cleared), moderation and access logs | kept; append-only by design | **counsel:** how long safety records and audit logs may be kept. Proposal: 2 years after closing | needs its own reviewed change to the append-only rule |
| Photo decision record (moderator approvals before automatic screening) | kept, also after account deletion (append-only, 0111) | **counsel:** anonymise after 1 year | needs its own reviewed change (append-only trigger) |
| Club applications (decision record after the personal details are erased) | kept | keep while the club exists, plus 2 years | not drafted |
| Server records at the providers (Supabase, Vercel, Sentry, Resend) | the providers' own retention per plan | **counsel:** describe by provider | provider settings, not code |
| Staging test data (closed test) | kept on staging | the staging database is wiped and rebuilt before production launch. **Not promised on the page until it is scheduled** | an operation, not a purge |

## 3. Implementation (draft, not applied)

- **`supabase/drafts/093-retention/0162_retention_rules.sql`:**
  - **`retention_rules`** has one row per item.
    - `days` is NULL, which means not enforced; the purge skips the item.
    - Set periods must be 30 to 3,650 days.
    - Clients cannot read the table.
  - **`set_retention_days(item, days, who)`** is owner only. A period is set only through a reviewed staging-db or live-db action.
  - **`retention_purge(limit)`:**
    - one batch per item, oldest first;
    - idempotent;
    - a game message under an open report or legal hold is never deleted;
    - decided coach applications keep their row.
  - **`club_retention_maintenance`** (0141) is redefined unchanged, with `retention` added to its counts. The existing 15-minute worker therefore runs the purge, and `club_retention_health` reports it. No website change is needed.
- **Test `supabase/tests/retention/retention.sh` (5/5 local; added to Database checks):**
  - T1: every rule NULL → nothing changes.
  - T2: 365 days → old lesson chat, game chat, read notices and lessons go; fresh, unread and reported items stay; application rows stay.
  - T3: a second run through the worker's function changes nothing and is recorded.
  - T4: NULL stops a rule; 10 days and an unknown item are refused.
  - T5: a signed-in client can neither set nor run nor read.

## 4. Release path, after Paul approves periods (each step its own GO)

1. Fill in the periods: a reviewed seed in the migration, or `set_retention_days` through a new staging-db action.
2. Promote the draft to `supabase/migrations/0162_…` in the next database stage (s13), with backup, apply and postcheck as usual.
3. Change the page wording in the same release, with each period stated as enforced. `legal.test.tsx` gets the new allowed periods with their evidence.
4. Run on staging, then on production at its launch.
