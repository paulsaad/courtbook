# Device acceptance starting states (local tooling)

Reproducible synthetic starting states for the physical-device acceptance checklist (Galaxy A17 + iPhone 11).
Each state is made through the database's own functions acting as a synthetic account (`book_at_desk`,
`hold_slot`, `start_payment_attempt`, `record_attempt_result`, `post_match`, `join_match`, `decide_join`,
`club_cancel_booking`, `complete_fee_refund`). The loader writes rows directly only for a past booking and for profile
photos: the photo review path calls a screening service that local tooling never calls.

| Scenario | Account | State |
|---|---|---|
| booking | Device Alpha | upcoming desk booking (2 days), one in ~3 h, a past one, one they cancelled |
| cancellation | Device Alpha | cancellable (3 days), inside the 6-h cutoff (~2 h), one the club cancelled + Bell notice |
| payment | Device Alpha | fee-online hold, $2.00 fee to pay, no attempt; hold lengthened to 30 min |
| payment-uncertain | Device Bravo | attempt opened, ended by CourtBook's timeout (`unknown_timeout`), hold expired |
| refund | Device Charlie | late payment after the timeout (`refund_due`), and a completed refund (`refunded`) |
| game-creation | Device Alpha | confirmed booking in 3 days, no game |
| join-requests | Alpha organises | approval game; Bravo and Charlie pending |
| chat | Alpha + Bravo | open game, 24 messages alternating |
| notifications | Device Bravo | unread: booking confirmed, club cancellation, join accepted; a message |
| account-switching | Device Charlie | exactly one booking of their own |
| profile-photos | Alpha / Bravo / Charlie | published / waiting for review / declined (synthetic 64×64 images) |
| matchmaking | Alpha, Charlie | a Full game; a Private game (accepted, then closed); a "last place" game for an A17-vs-iPhone race; a game on Alpha's own booking (cancel the booking → joins pause) |

Accounts (the same id/email pairs locally and on staging; no phone numbers): `device.alpha@courtbook.test` (Galaxy A17),
`device.bravo@…` (iPhone 11), `device.charlie@…` (switching), `device.staff@…` (staff of both fixture clubs),
`device.admin@…` (admin role **locally only**). `courtbook.test` is a reserved test domain; no mail is sent.
Clubs: Device Desk Club (pay at club), Device Fee Club (fee online, $2.00). Every id is in the `de…` namespace.

## Run (local only)

    bash e2e/device-states/load.sh 080i8                 # every scenario, then verify.sql checks each state
    bash e2e/device-states/load.sh 080i8 payment chat    # some scenarios
    bash e2e/device-states/app-check.sh 080i8            # the same states through the app's own reads (DS-1..DS-4)
    bash e2e/device-states/selftest.sh 080i8             # each scenario alone, all together, refusals, a damaged state

`load.sh` rebuilds the disposable local database (`e2e/db/build.sh`) and leaves the local API on 127.0.0.1:54329.
Times are relative to the moment of loading (Beirut). Load between 06:00 and 20:00 so "in 2–3 hours" stays inside the day.

## Fixture contract with Main's staging workflow (#378)

`fixtures.json` is the contract: version (`dfx-080-c9.1`), the scenarios each target may load (staging: booking,
cancellation, account-switching, game-creation, join-requests, chat, notifications, matchmaking; the payment and photo
scenarios are local only), the five id/email pairs, the two club ids, the schema it needs (0135 and the functions the
scenarios call) and every file's sha256. `node e2e/device-states/fixtures.mjs check [--main <fixture-ids.sql>]` checks
all of it. `00-common.sql` refuses, before writing any row: an unsupported version (staging must name one), a swapped,
empty or extra identity, a fixture club or court id held by a non-fixture row, and a staging that is not at 0135 or
lacks a function. `verify.sql` fires this load's 0123 booking confirmations first, so it sees the committed state
inside Main's single-transaction load. Lifecycle (Main): load after S1 and right before the session (times are
relative to loading) → device sessions → retire → wait ≥ 65 min → remove.

## Safety

- Payments (dfx-080-c9.1): the payment provider name (`whish`) is set only in the disposable local database, for the
  local payment scenarios. On staging the load session keeps the database's provider (`simulated`). Both fixture clubs
  are written `is_demo = false`: Device Fee Club is a real `fee_online` club whose online fees the database refuses
  (`payments_not_configured`), which is the "payments disabled" device check.

- There is no staging or production option. `load.sh` refuses a non-local `PGHOST`, `SUPABASE_URL`,
  `EXPO_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL` or `DATABASE_URL`, connects only through the local socket, and
  marks its session; every SQL file refuses to run without that mark or in any database but `courtbook_api`.
- Synthetic data only: names start "Device", emails at `courtbook.test`, no phone numbers, URLs end in `.invalid`.
- Applying these states to staging is **not authorized** here. It is Main's reviewed workflow (#378), run only on Paul's
  separate authorization, with its own identity, isolation, retire and remove steps. Nothing in this folder does that.
