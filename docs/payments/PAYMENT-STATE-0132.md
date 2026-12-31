# Payment state (0132): authoritative contract

Status: **draft, local only**. Branch `feat/payment-state-0132`. Applied to no remote database. No real payments are on, and none may be turned on before this migration is applied and accepted (see the release graph, `docs/release/080-RELEASE-8DEC.md`).

This replaces Aux's proposal `mobile/e2e/db/proposals/payment-state-0132.proposal.sql` (#354). It keeps Aux's number, RPC name, error code and answer shape, so the app needs no change. Aux's test fixture can be replaced by the real file `supabase/migrations/0132_payment_state.sql`.

**Number.** 0131 is retired. It was #352's push-token claim, which the integrated line folded into 0124. Nothing may use 0131.

## 1. Terms

| Term | Where it lives |
|---|---|
| Reservation / hold | `bookings` with `status = 'pending'` and `hold_expires_at` |
| Logical payment | `payments`, one per booking; `kind = 'fee_only'` for the online booking fee |
| Provider attempt | `payment_attempts`: one external reference each, at most 3 per payment |
| **Unresolved attempt** | `payment_attempts.provider_final_at IS NULL`. This means one of: `starting`; `open`; or `expired` with `end_reason = 'unknown_timeout'` (CourtBook's own timeout, before the provider answered). |
| Definitively failed | `failed` or `expired` with `provider_failed`, `provider_expired` or `abandoned`. `provider_final_at` is set. |
| Late success | A success the rules do not let confirm the booking: `outcome = 'late'`; charge `refund_due` / `not_confirmed` |
| Duplicate success | `outcome = 'duplicate'` (the payment was already paid), or an `extra_charge` found by reconciliation; owed back |
| Refund obligation | `fee_charges.disposition = 'refund_due'`, until the provider's refund is recorded (`refunded`) |

A table constraint (`payment_attempts_final_shape`) makes "unresolved" and the status agree. It is impossible to have `provider_final_at` null on a finished attempt, or set on a starting or open one.

## 2. Rules

**S — same payment.** No new attempt while any earlier attempt of the same payment is unresolved, whatever its age. The refusal is `other_payment_unresolved` (Aux's code), or `attempt_in_progress` while that attempt is still starting or open, as before. This rule is bounded by the hold: once the hold ends, `hold_expired` refuses any attempt anyway.

**P — the same player, another payment.** While the player has an unresolved attempt on another payment created less than `payment_uncertainty_window()` ago (**24 hours**, decision D1), the database refuses with `other_payment_unresolved`:
- a new hold that would need an online payment (a `fee_online` club with a fee above $0);
- a new attempt.

Never refused:
- pay-at-club bookings (`at_desk` clubs through `book_at_desk`, and `$0`-fee clubs);
- demo holds;
- other players.

After the window, the old attempt stops blocking. It stays unresolved, is still asked about, and any money it took is still recorded and owed back.

Both rules are decided under the player's profile row lock. `hold_slot` and `start_payment_attempt` both take it, so two calls at the same moment cannot both pass.

**T — timeouts and late answers.**
- CourtBook's timeout never resolves an attempt. Only the provider's own answer resolves it, or abandonment before the provider was told.
- A success for a timed-out attempt is judged exactly as one for an open attempt (0109). It confirms only if the payment and the hold still wait, it is within the deadline the attempt was started under, and the court time has not begun. Otherwise it is recorded and owed back.
- A cancelled, expired or taken-over booking is never revived.
- A success after the provider's own failure is recorded and owed back (`not_confirmed`).

**Q — the sweep.** `attempts_to_check` returns every unresolved attempt of any age, least recently checked first. `p_max_age` stays in the signature but no longer excludes anything. A "still pending" or "still unknown" answer only rotates the attempt in the queue.

## 3. Invariants and where each is enforced

| # | Invariant | Enforced by | Proved by |
|---|---|---|---|
| 1 | No second provider charge against the same payment while an attempt is unresolved | Rule S in `start_payment_attempt` (under the payment and attempt locks) | sim S33, S35, S36a; FC10 (rule S) |
| 2 | A local timeout is never a definitive failure | Rule T; `provider_final_at` set only by the provider's answer | S25a, S31a, S41 |
| 3 | An expired booking is never confirmed without the right to occupy the slot | 0109's live check under court → booking locks; the exclusion constraint | S05, S05b, S25e, S26b, S39b |
| 4 | A cancelled booking is never revived | Only a `pending` booking confirms | S11a, S18, S32 |
| 5 | Every successful charge is recorded exactly once | Unique provider references, one charge per attempt; sweep rule Q; reconciliation | S01, S10, S27, S30, S38; provider audit PV4 (strict) |
| 6 | A charge not kept for a booking has an explicit refund obligation | Every non-confirmed success is `refund_due` | S25e, S39b, S40, S41; FC06, FC08, FC09 |
| 7 | Duplicate callbacks create nothing twice | Idempotent `record_attempt_result`, `already_recorded` | S01, S02, S10 |
| 8 | Uncertainty survives restarts, refreshes and app termination | It lives in the database (`provider_final_at`), not in any client | S31, S38, S39 |
| 9 | One player's unresolved payment never blocks another player | Rule P is per player (profile lock, per-player query) | S28c, S42 |
| 10 | A provider that never answers cannot lock a player out permanently | The 24 h window; pay-at-club is never blocked | S26a, S31c, S39a, S25d, S43 |

The invariants are checked independently of individual tests. After every simulator scenario, two auditors read the whole database:
- `supabase/tools/finance_check.sql`, including FC10 for rules S and P and for unresolved attempts older than 24 h;
- `supabase/tests/payments/simulator/provider_audit.sql`, which compares our records with the provider's ledger.

## 4. RPC contract (for Aux and the website)

### `my_payment_state(p_except_payment uuid default null) → jsonb`

This is for signed-in players only: `anon` has no execute grant, and a missing `auth.uid()` raises `not_authenticated`.

```json
{ "v": 1, "state": "clear" }
{ "v": 1, "state": "active" | "unresolved",
  "payment_id": "uuid", "booking_id": "uuid", "attempt_id": "uuid",
  "hold_ended": true | false,
  "since": "timestamptz",              // new, optional for the app: when the blocking attempt started
  "blocks_until": "timestamptz|null" } // new, optional: when rule P stops (null: the same payment, rule S)
```

- `active` means an attempt is starting or open. `unresolved` means CourtBook timed it out and the provider has not answered.
- Only **blocking** attempts are reported. An unresolved attempt older than the window gives `clear`.
- `p_except_payment` leaves out only that payment's active attempt. Its timed-out attempt still blocks (rule S).
- Aux's `readPaymentState` already reads this shape and ignores the two new fields.

### Errors

| Code | Raised by | Meaning | Website `/api/pay/start` and `/api/native/pay/start` |
|---|---|---|---|
| `other_payment_unresolved` | `hold_slot` (fee-online, fee > 0; so also `reserve_quoted`), `start_payment_attempt` | Rule S or P | 409, `final: true`. For the same payment, the server first asks the provider about its own timed-out attempt once: if it is paid, the outcome is returned; if it is resolved, the new attempt starts. |

### Status (`/api/pay/status`, `/api/native/pay/status`)

An attempt timed out by CourtBook is now reported as `checking`, never as `hold_expired`, and the provider is asked about it again. `noFeeTaken` is unchanged: false after CourtBook's own timeout.

### Service-only

- `payment_state_for(player, except)`: no grant to `authenticated`.
- `record_attempt_result`, `abandon_payment_attempt`, `attempts_to_check`: `service_role` only, as before.

## 5. Alternatives considered for "a new payment while an earlier one is unresolved"

| | Rule | Double charges | A player locked out | Verdict |
|---|---|---|---|---|
| A | Allow at once (0109, Main) | Possible: the old attempt pays late, the new one pays. Both are recorded and one is owed back. Every case becomes a manual refund (Whish refunds are unverified). | Never | Financially consistent, but it converts provider latency into refund work and player confusion |
| B | Block until the provider's final answer (Aux's first proposal) | Prevented | **Permanently**, if the provider never answers (breaks invariant 10) | Rejected |
| **C** | **Block for a bounded window (24 h); then allow; pay-at-club never blocked** | Prevented inside the window; after it, a late success is still recorded and owed back | No longer than the window, and never for pay-at-club | **Implemented** |

Under C, a separate pay-at-club booking is always allowed, and a different online payment is allowed after the window. The same payment never gets a second attempt while its earlier one is unresolved (rule S, no window).

## 6. Decisions for Paul

- **D1 — length of the window.** The default is 24 h.
  - Shorter (2 h) frees players sooner during a provider incident, but it reopens the double-charge risk sooner.
  - Longer gives more protection, and blocks longer.
  - It only matters when the provider has not answered for longer than its own payment-page lifetime, which should be rare.
- **D2 — an open payment page keeps blocking after the player releases its hold.** Recommended: yes (implemented). The page may still take the money.

Not a decision (fixed by the invariants): the same payment never gets a second attempt while its earlier one is unresolved.

## 7. Rollback

`supabase/rollback/0132_down.sql` restores 0109/0110's functions and drops the column. The simulator's `CONTROL=pre0132` runs exactly this rollback and proves the scenarios fail without 0132.

The 0.8.0 app on a server without 0132 blocks fee-online reservations: it fails closed (Aux's CJ-0), it does not book unsafely.

## 8. Not assumed of any provider

Finality, idempotency, a status endpoint and refunds are not assumed. With no final answer, the attempt stays unresolved and is reported:
- FC10 warning after 24 h;
- the sweep keeps asking;
- reconciliation against the provider's charge list, where one exists, records any charge.

A manual resolution tool for operations ("the provider confirms no charge") is **not** built. It is a follow-up that needs the provider's real evidence format.
