# 0123 booking confirmations: review answers (7 Dec) and the apply procedure

Answers Paul's assignment of 7 Dec, §10. Each item is reproduced in `supabase/tests/confirmations/c0123.sh` (V1–V7) or
`c0123_undo.sh`.

## 1. What is guaranteed, and where the guarantee stops (10.1)

**Guaranteed.**
- Every booking confirmed with a player gets **at most one** confirmation (the ledger).
- It gets **exactly one** when any of these succeeds:
  - the commit path;
  - the queue;
  - recovery while the booking is still eligible: it starts in the future, was created within the last 14 days and more
    than 2 minutes ago, and is not in the baseline.

**Where it stops (a conflict with the broad wording "every successful booking receives one").**
- If the commit path **and** the queue both fail, and the booking **starts before recovery reaches it**, it never gets a
  confirmation.
- The same holds if it leaves the 14-day window first, which needs recovery to be down for 14 days.
- Cases that hit this:
  - a booking made less than about 2 minutes before its start;
  - a desk booking starting now;
  - any booking while the worker and the player's count reads are both unavailable until after the start.
- Sending a confirmation for a booking that already started would mislead, and the review says not to. So these are
  **not** sent.

**Corrected: these are no longer silent.**
- `note_missed_confirmations()` records each such booking once, in `confirmation_missed`, with reason `started` or
  `past_window`.
- The worker reports `confirmationsMissed` once for each newly recorded batch.
- `booking_confirmation_health().missed_7d` counts them (V3, V3b).

**Grace period: investigated 7 Dec (§4), proposal in its own draft PR (`proposal/0123-immediate-recovery`).**

Measured on the final database (0123–0126) by `supabase/tests/confirmations/grace.sh` (#315), at 0 s, 15 s and the
approved 2 minutes:

| | 0 s | 15 s | 2 min |
|---|---|---|---|
| booking starting in 90 s, both paths failed | recovered at once | recovered after 15 s | **never; recorded missed** |
| desk booking for a player starting in 30 s | recovered at once | **never** (worker every 15 min, poll 30 s) | **never** |
| ordinary owed booking | at once | after 15 s | after 2 min |
| queue owns a failed notice (pending) | untouched | untouched | untouched |
| delivery racing recovery; cancellation racing recovery; six workers; 60 rapid count reads; repeat after success | one confirmation, none after cancellation | same | same |
| recovery query with nothing owed | about 0.45–0.6 ms | same | same |

Why there is no race to protect against: the commit path writes the ledger row, and on failure the queue row, inside
the booking's own transaction (a deferred trigger at commit). Nobody else can see the booking before both exist. A
queued confirmation is excluded from recovery while it is pending (`confirmation_owed`), and the ledger's primary key
admits exactly one writer. The candidate query runs on every count read whatever the grace, so removing it adds no
queries; it adds row locks only for bookings that really are owed (both paths failed), which is rare.

**Recommendation: no grace** (remove the condition in recovery, the health count and the missed report). Not applied
to the reviewed 0123 until approved.

**Earlier note (6 Dec): drop the 2-minute grace.**
- The commit path and the queue write happen **inside the booking's own transaction**. When recovery can see the booking
  committed, those paths have already either written the ledger, queued the confirmation (excluded from recovery while
  pending), or failed.
- So the grace protects nothing. Removing it lets the player's next count read (every 30 s in the app) recover a booking
  that starts in 1 minute.
- That is a change to the approved eligibility rule, so it is left for review.

A pending queue row that never delivers is not stuck silently: 0119 escalates it after 10 attempts, alerts admins
(`notice_delivery_failed`) and counts it in `notices_health`.

## 2. Capacity and the "about 17 minutes" target (10.2)

**Measured (V7, local PostgreSQL), database time per recovered booking:**

| Owed | Recovered | Total | Per booking |
|---|---|---|---|
| 1 | 1 | 7 ms | 7.0 ms |
| 20 | 20 | 24 ms | 1.2 ms |
| 21 | 21 | 26 ms | 1.2 ms |
| 50 | 50 | 69 ms | 1.4 ms |
| 100 | 100 | 211 ms | 2.1 ms |

- The worker now recovers up to **50** per run (it was 20), inside its 4 s budget. Network time per call dominates (a
  few tens of ms).

**The target holds when:**
- at most 50 confirmations are owed at once;
- none of them fails persistently;
- the worker runs on its 15-minute schedule.

Then each one arrives at the next worker run (at most about 17 minutes after the booking), or earlier, at the player's
next count read.

**Outside those conditions:**
- With N owed it takes ⌈N/50⌉ runs (for example, 100 owed takes 2 runs, at most about 32 minutes).
- A persistently failing booking is retried with back-off (1, 5, 15, 60 minutes) and shown in `backing_off`.
- The target is **not** an unconditional guarantee.

## 3. A failing booking never blocks the others (10.3)

- One call now tries up to 5 candidates.
- A candidate whose write fails is put in `confirmation_recovery_backoff` (1, 5, 15, then 60 minutes), and the next
  candidate is tried in the same call.
- V2: the oldest always fails, yet the others are recovered at once. Once the fault is gone and its wait is over, it is
  recovered and its back-off cleared.
- Control `starve` (the reviewed `fedafa7c` behaviour) fails V2.

## 4. How long the recovery row lock lives (10.4)

- A row lock lives until the **enclosing transaction** ends, not until the function returns.

| Caller | Transaction | Lock held |
|---|---|---|
| Worker | one RPC per booking, its own transaction | milliseconds |
| Player's count read (`unread_notice_counts` → `deliver_my_notices`) | the count request's own transaction | the rest of that request: counting notices and conversations, about 40–50 ms locally including connection start-up (V5b) |

- V5 shows the rule directly: a count read kept open for 1.2 s after recovering makes a concurrent club cancellation wait
  about 1 s, and the cancellation then commits.
- No real caller keeps that transaction open. PostgREST commits at the end of the request, and the request is bounded by
  the role's `statement_timeout`.
- So the safe structure is "recovery only inside short top-level RPCs". This is documented, not enforced; a reviewer
  adding recovery to a long transaction must not.

## 5. Timeouts (10.5)

- **`statement_timeout` set on a function does not bound it.** The timer is armed when the caller's top-level statement
  starts, with the value in force then. Measured: a function declaring 1 s ran 2.5 s, and a function declaring 10 s was
  cancelled at the caller's 1 s.
- The `statement_timeout = 5s` on `recover_booking_confirmation` was therefore ineffective and misleading. It is removed
  (V6, postcheck Q9). The caller's own limit applies.
- **`lock_timeout` on a function does work.** It is read at each lock wait. It bounds each acquisition, not the total;
  the C7 and C11 timings stay under 1 s.

## 6. Which failures can reach the booking (10.6)

Every ordinary notification failure is caught, and the booking or payment commits:
- notice insert failure;
- queue insert failure;
- both failing, plus `record_notice_failure` failing (V4);
- `lock_not_available` (C7);
- 0124's dirty-mark trigger failing (0124 `push.sh` F3).

`WHEN OTHERS` catches everything **except** `QUERY_CANCELED` (57014: a statement timeout or a cancel request) and
`ASSERT_FAILURE`. Those are the database stopping the whole transaction:
- A timeout during the booking itself, or during the commit-time confirmation, rolls back the **whole** transaction,
  booking included.
- That is not coupling the code can remove: no handler may swallow a cancel.
- The confirmation's added time at commit is a few lock acquisitions, each bounded at 100 ms, so it does not
  meaningfully raise that risk.

## 7. Confirmation text and money (10.7)

`booking_confirmation_text()` now says a fee was paid only when the payment's status is `paid` (V1, which inserts each
state directly, bypassing the usual path):

| Payment | Line |
|---|---|
| Fee-only, paid | "Service fee $F paid; pay $X at the club." |
| Fee-only, any other status (pending, refunded, failed) | "Pay $X at the club." (or nothing at price 0) |
| Court and fee, paid | "Paid $T." or "Paid $T (demo payment)." |
| Court and fee, any other status | no payment line |
| No payment, no price | no payment line (never a null text: V1b) |

Schema facts that limit the cases:
- `payments.booking_id` is **unique**, so there are never two payment rows.
- Amounts and currency are `NOT NULL`.
- A fee-only row must be USD with amount 0 and fee > 0.

The text is built from the booking **as it is when the confirmation is written**. A booking moved before a delayed
recovery shows its new time; a refunded one shows no "paid".

## 8. Re-application, undo, reinstall (10.8)

| Case | Baseline |
|---|---|
| First installation (`booking_confirmations` absent) | every booking confirmed at that moment |
| **Re-application** (the tables exist) | **nothing added**, so an owed confirmation stays owed (`c0123_undo.sh`: owed booking, re-apply, recovered) |
| Undo (`0123_down.sql`) | tables dropped (refused while a confirmation is queued) |
| Undo, then install again | a first installation again: bookings confirmed while 0123 was off go into the baseline, so no late confirmations for them |

## 9. Apply procedure (10.9)

**What the lock does.**
- `lock table bookings in share row exclusive mode` blocks booking **writes** (inserts, status changes), not reads, for
  the migration's statements.
- It is requested with **`lock_timeout 5s`**. Behind a long booking transaction the migration fails after 5 s and
  changes nothing (one transaction).
- Measured (`c0123_undo.sh`): it gave up after 5,042 ms behind an 8 s transaction. Once that ended, it applied in 67 ms.

**While the lock is held.**
- New booking writes queue behind it. For the measured 67 ms that is invisible.
- During a 5 s failed attempt they wait up to 5 s. The website's and app's PostgREST requests run under the
  authenticated role's `statement_timeout` (8 s on Supabase by default). A booking that waits past it fails with a
  timeout and is retried by the client with its `client_token` (idempotent).
- No payment is lost: the payment callback's own retry applies.
- **So: apply when no booking traffic is expected** (the pilot has none at night), and expect either a sub-second apply
  or a clean 5 s failure.

**Steps.**
1. `staging-db.yml`, action `r070_preflight`, migrations `0123`. Every row OK.
2. `staging-db.yml`, action `apply`, migrations `0123`, authorize `apply 0123 booking confirmations on staging`. The
   workflow runs the preflight, applies in one transaction, then the postcheck.
3. If it fails with `lock timeout`, nothing changed. Re-run step 2 later. **Do not** raise the timeout to force it.
4. After: `r070_postcheck 0123`. The first worker run's `confirmations` counts should be all zero.
5. Live: the same steps through `live-db.yml`, separately authorized.
