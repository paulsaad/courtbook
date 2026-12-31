# Payment state: independent re-examination, the 24-hour rule, provider guarantees (Main, 9 Dec; WS1, WS3, WS4)

Scope: the payment-attempt state on `int/080-9dec` (0132 as amended on 9 Dec, 0133), read from the database catalogue
of a fully migrated local copy (`pg_proc`, `pg_constraint`, grants), not from the migration files' comments. Nothing
here is applied anywhere.

## 1. What decides "unresolved"

The definition is one table constraint, not a convention: every row of `payment_attempts`, whoever writes it, must
satisfy `payment_attempts_final_shape`:

    (provider_final_at is null) = (status in ('starting','open') or (status = 'expired' and end_reason = 'unknown_timeout'))

Together with `payment_attempts_end_reason_terminal` (failed/expired need an `end_reason`), the check on `end_reason`
values and `(status = 'succeeded') = (outcome is not null)`, this means:

| status | end_reason | provider_final_at | meaning |
|---|---|---|---|
| starting | — | null | created; the provider may or may not have it |
| open | — | null | the provider's page exists |
| expired | unknown_timeout | null | CourtBook stopped waiting; the provider has not answered |
| failed | provider_failed | set | the provider said it failed |
| expired | provider_expired | set | the provider said it expired |
| failed | abandoned | set | never sent to the provider (or the provider refused to start it) |
| succeeded | — (outcome set) | set | the provider took the money |

Any other combination is refused by the database (`23514`), whichever role or function tries it. A provider-final row
without `provider_final_at`, or a CourtBook timeout with it, cannot be stored.

## 2. Every writer (from the catalogue, 9 Dec)

Functions whose body writes `payment_attempts`:

| Function | Who may call | Writes |
|---|---|---|
| `start_payment_attempt` | authenticated (owner only), service_role | insert `starting` |
| `open_payment_attempt` | service_role | `starting → open` |
| `abandon_payment_attempt` | service_role | `starting → failed/abandoned`, final |
| `record_attempt_result` | service_role | every provider answer (§3) |

`reconcile_provider_charge` (service) writes through `record_attempt_result`. `complete_fee_refund` (admin) and
`settle_payment_on_cancel` (internal) lock attempts but do not change them.

Table privileges:
- `authenticated`: SELECT only, row-level security "own or admin";
- `anon`: nothing;
- `service_role`: full table rights. These are server-only credentials, and the constraint above still binds them.

Historical wrappers:
- `confirm_payment` and `fail_payment` (service) refuse `fee_only` payments (`use_payment_attempts`).
- `claim_payment_session` and `release_payment_session_claim` touch only Model-1 payments' session claim.
- No old worker, admin function or callback path writes attempts outside the four functions above.

Website callers of `abandon_payment_attempt` (`startFlow.ts`):
- provider not configured on this deployment;
- no charge-level reconciliation;
- no site URL;
- the provider's own `PaymentStartRefused`.

The first three run before any provider contact; the fourth is the provider's own answer.

### Finding WS1-F1 (fixed, `50019940`)

A provider answer carrying an unsafe page URL was **abandoned**, which marked the attempt final. The provider had
created that page, so it could still take money. Through the guard this was unreachable: the guard turns such an
answer into an unknown outcome first. Without the guard, rule S would have been lifted on a live provider session. It
now stays unresolved and is asked about.

### Finding WS2-F1 (fixed, `e7c9f3e7`)

`start_payment_attempt` checked account closure before taking the player row and never again. This caused a deadlock
with the deletion data step (§5). It now re-checks under the lock.

## 3. Transition table

Locks for every attempt-changing call, in order:
- `record_attempt_result` and `reconcile_provider_charge`: club (share) → court → booking → payment → attempt.
- `start_payment_attempt`: club (share) → **player** → court → booking → payment → attempts.

"Test" names the regression that exercises the row: `sim` is `payments/simulator/sim.sh` S01–S44; `d1` is
`payments/d1_window.sh`; `L` is `locks/lock_audit.mjs`.

| # | From | Trigger | Authorization | Result | Money | Booking | Retry | Test |
|---|---|---|---|---|---|---|---|---|
| T1 | — | player taps Pay | the payment's owner, live hold, fewer than 3 attempts, rule S, rule P, not closing | `starting`, final null | none yet | unchanged | same request key returns the same attempt | sim S07a, L09, d1 B1 |
| T2 | starting | provider created a page | service | `open` | none yet | unchanged | idempotent (only from `starting`) | sim S06 |
| T3 | starting | never sent (no config, no coverage, no site URL) or the provider refused to start | service | `failed/abandoned`, final | none possible | hold stays | a new attempt may follow | payRoutes |
| T4 | starting/open | provider says failed | service | `failed/provider_failed`, final | none | hold stays | new attempt allowed | sim S03 |
| T5 | starting/open | provider says expired | service | `expired/provider_expired`, final | none | hold stays | new attempt allowed | sim S28b |
| T6 | starting/open | provider "never heard of it" past 30 min | service | `expired/unknown_timeout`, **final null** | unknown | hold stays until its deadline | no new attempt (rule S); others blocked 24 h (rule P) | sim S24–S26, d1 |
| T7 | expired/unknown_timeout | provider now says failed/expired | service | `failed/provider_failed` or `expired/provider_expired`, final | none | unchanged | restriction ends at once | d1 M3, sim S28b |
| T8 | any unresolved | provider says pending / still unknown | service | unchanged; `last_checked_at`, `checks` rotate | — | — | asked again, oldest-checked first | d1 K2 |
| T9 | starting/open/expired-unknown | provider says succeeded, hold live, within the deadline it was started under, slot not begun, account not closing | service | `succeeded/confirmed`, final; charge **kept** | collected | `pending → confirmed` | repeat = `already_recorded` | sim S01, L10 |
| T10 | same | succeeded but the hold ended, the deadline passed, the slot began, or the account is closing | service | `succeeded/late`; charge **refund_due** | collected, owed back | a pending hold past its deadline → `expired`; never revived | — | sim S05, S11a, S18, L02, L07 |
| T11 | failed/expired with final (T3–T5, T7) | provider says succeeded (contradiction) | service | `succeeded/late`, closed; refund_due | owed back | never revived; a live hold is left for another attempt | — | sim S03a |
| T12 | any | succeeded with another amount or currency | service | `succeeded/wrong_amount` or `wrong_currency`; refund_due | owed back | never confirmed | — | sim S22 |
| T13 | any | succeeded, but the payment is already paid | service | `succeeded/duplicate`; refund_due | owed back | unchanged | — | sim S21 |
| T14 | succeeded | the same evidence again | service | `already_recorded` | none new | — | — | sim S01a, S07b |
| T15 | succeeded | different evidence for the same attempt | service | refused `attempt_evidence_conflict`; only the provider's charge list may add an extra charge (refund_due) | — | — | — | sim S21 |
| T16 | succeeded | failed/expired afterwards | service | `ignored` | — | — | — | sim S04 |
| T17 | any | a provider reference already used by another attempt | service | refused `duplicate_provider_ref`, nothing written | — | — | — | sim S09 |
| T18 | charge refund_due | admin records the provider's refund (exact amount, reference) | admin | charge `refunded` | refunded once | — | same reference → `already_refunded`; other reference → refused | sim S12–S17, S20 |
| T19 | charge found only in the provider's list | the sweep | service | `unmatched` charge, refund_due | owed back | — | — | sim S23, S27 |

Expiry of the 24-hour window is **not a transition**. No row changes when it passes (§4).

## 4. The 24-hour cross-payment rule (D1): provisional, for decision

**What the code does.** An unresolved attempt blocks the same player's other online payments (a new online-fee hold
or a new attempt) while it is younger than 24 hours. It is measured on the database clock from `created_at`; the
window is half-open (23:59:59 blocks, 24:00:00 does not). Its own payment stays blocked from a second attempt with no
time limit (rule S).

At-club bookings, reading bookings, and everything else stay available (`d1` B3, B4).

**What expiry never does** (`d1` E2–E8, all passing):
- resolve the old attempt;
- remove it from the sweep;
- allow a second attempt on its payment;
- erase a refund obligation;
- tell the player it failed.

**The commercial consequence of a second payment after 24 hours.** Example:
- Monday 10:00: Rami pays the $1 fee. Whish takes it, but its answer and its status endpoint fail, so the attempt is
  unresolved.
- Tuesday 10:01: Rami books again and pays $1, which Whish confirms.
- Wednesday: the sweep learns that Monday's $1 was taken. Monday's hold had ended, so it is recorded as owed back
  (T10).

Rami paid $2 for one booking and is owed $1 until an admin refunds it through Whish's portal (T18).

Residual risks:
- the customer's money is held for days in an outage (support load, and possibly a dispute);
- the refund depends on an admin acting on the queue;
- with a per-transaction Whish fee, MatchSlot loses that fee on both charges.

**Alternatives:**
- (a) Keep 24 h.
- (b) No time limit. This is the safest for money, but a provider outage then blocks every affected player's online
  payments until a person resolves them by hand.
- (c) 24 h plus an alert to the admin at 24 h, so a person looks before the player can pay again. This is what `FC10`
  and the overdue health already report, so (c) is (a) plus operating the alert.

**Recommendation: (c).** **It is not a provider guarantee.** 24 hours is CourtBook's own choice, made without Whish's
statement of how long an unknown payment can still settle (question Q-F1 in §5). If Whish says a payment can settle
later than that, the window must at least cover it, or online payment stays disabled.

**Residual per-account:** the rule is per profile. A player who deletes their account and signs up again is not
blocked by the old account's attempt (`d1` X3). The old attempt is still swept and owed back (X1, X2), so money is
safe. Only the double-payment protection is lost, for that rare person.

## 5. Provider guarantees: minimum set for real payments

Classification:
- **A**: CourtBook compensates safely without it.
- **B**: real payments stay disabled until it is confirmed.
- **C**: a manual operating process is required.

| Guarantee | Needed for | If missing | Today |
|---|---|---|---|
| Merchant-generated reference (our attempt id) echoed on every record | matching charges to attempts | **B**: no attempt-level matching means no safe confirm | asked (WHISH Q) |
| Provider transaction id, unique | duplicate detection (T17) | **B** | asked |
| Definitive status lookup by our reference | resolving unknowns (T6–T8) | **B**: without it every timeout is permanent | asked |
| Finality semantics: once failed or expired, never paid later (or the maximum delay) | sizing the 24 h window (§4) | **A** if the delay is bounded and stated (raise the window to it); otherwise **C** (alert and manual) | asked (Q-F1) |
| Expiry of an unpaid page (how long it stays payable) | T5; D2 | **A** (we never revive; late money is owed back) | asked |
| Late success behaviour | T10, T11 | **A** (recorded, owed back) | handled |
| Signed callbacks | — | **A**: callbacks are hints; the server always asks the provider (forged, replayed or rotated-key callbacks only cause a question, sim S08) | handled |
| Callback replay protection | — | **A**: as above | handled |
| Duplicate callback behaviour | — | **A**: idempotent (T14) | handled |
| Amount and currency in the status answer | T12 | **B**: without them a wrong amount could confirm | asked |
| Charge list for a period (`listCharges`) | money taken without our attempt (T19) | **B**: every real reconciliation run fails on purpose without it (`coverage_attempts_only`) | asked |
| Refund id; refund idempotency | T18 | **C**: an admin records the portal's reference; same reference twice is refused | manual today |
| Partial refunds | — | **A**: only exact full refunds are recorded; anything else is refused and stays owed (sim S13b) | handled |
| Refund status or list (a refund "done" locally but absent at the provider) | detecting a refund that never happened | **C**: compare the monthly settlement report with Admin → fees refunded; no automatic check is possible without a refund list | manual |
| Settlement report and reconciliation export | accounting | **C** (`/api/payments.csv` is ours) | asked (Q38–Q40) |
| Disputes and chargebacks | money taken back after confirmation | **C**: no dispute state exists; an admin records it as a note until a design is approved | **missing** |
| Status endpoint outage for days | — | **A** for money (everything stays unresolved and swept; health alerts at 48 h) plus **C** for the players blocked meanwhile (§4) | handled + manual |

Contradictory reports and where each is proven:
- failed then settled: T11 (sim S03a);
- succeeded then failed: T16 (S04);
- unknown transaction in the report: T19 (S23, S27);
- one provider reference on two attempts or players: T17 (S09);
- wrong amount or currency: T12 (S22);
- settled after cancellation: T10 (S11a, S11c);
- days-long outage: `d1` K1–K2 and S26.

Two cases cannot be tested:
- **A refund recorded but absent from the provider:** there is no refund list to compare (C).
- **Callback key rotation:** signatures are not relied on (A).

## 6. Concurrency evidence (WS2)

See `docs/payments/LOCK-ORDER-9DEC.md` and `supabase/tests/locks/lock_audit.mjs`.
