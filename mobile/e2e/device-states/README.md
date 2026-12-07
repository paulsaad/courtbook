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

Accounts: Device Alpha `+96171990001`, Bravo `…0002`, Charlie `…0003`, Staff `…0009` (both clubs), Admin `…0010`.
Clubs: Device Desk Club (pay at club), Device Fee Club (fee online, $2.00). Every id is in the `de…` namespace.

## Run (local only)

    bash e2e/device-states/load.sh 080c5x                 # every scenario, then verify.sql checks each state
    bash e2e/device-states/load.sh 080c5x payment chat    # some scenarios
    bash e2e/device-states/app-check.sh 080c5x            # the same states through the app's own reads (DS-1..DS-4)
    bash e2e/device-states/selftest.sh 080c5x             # each scenario alone, all together, refusals, a damaged state

`load.sh` rebuilds the disposable local database (`e2e/db/build.sh`) and leaves the local API on 127.0.0.1:54329.
Times are relative to the moment of loading (Beirut). Load between 06:00 and 20:00 so "in 2–3 hours" stays inside the day.

## Safety

- There is no staging or production option. `load.sh` refuses a non-local `PGHOST`, `SUPABASE_URL`,
  `EXPO_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL` or `DATABASE_URL`, connects only through the local socket, and
  marks its session; every SQL file refuses to run without that mark or in any database but `courtbook_api`.
- Synthetic data only: names start "Device", phones are in a reserved test range, URLs end in `.invalid`.
- Applying these states to staging (so the phones can reach them) is **not authorized**. If Paul authorizes it, that
  is a separate, reviewed step: Main applies the same files to staging with a deliberate session mark, and removes
  the `de…` rows afterwards. Nothing in this folder does that.
