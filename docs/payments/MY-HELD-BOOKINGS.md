# `my_held_bookings()` v1 — proposed backend contract for payment recovery (Aux, 29 Dec; for Main's review)

Status: **PROPOSAL.** Not in any migration. The app's live read fails closed until Main ships a reviewed function, so
payment recovery stays blocked (Paul, 28–29 Dec). The app's strict reader is `parseHeldBookings` in
`mobile/lib/paymentRecovery.ts`; its tests are `mobile/__tests__/paymentRecoveryContract132.test.ts`.

## Why
Recovery of a damaged unverified-booking record may unlock payment only after an authoritative server reconciliation
of every booking the account holds and every payment attempt that is not final. `my_agenda` never lists a held booking
(Main P1-1); the app reads no table directly (CONTRACT-080 §1); `my_active_hold` returns one unexpired hold only.

## Function
`public.my_held_bookings() returns jsonb`, `security definer`, `stable`, `set search_path = public`,
EXECUTE for `authenticated` only. No arguments: the account is `auth.uid()`; `not_authenticated` without one.
Reads only; never starts, retries or records a payment, never asks the provider.

## Answer
```json
{ "v": 1, "complete": true, "profile_id": "<auth.uid()>", "as_of": "<now()>",
  "count": 1, "unresolved_elsewhere": 0,
  "holds": [ {
    "booking_id": "…", "profile_id": "<auth.uid()>", "status": "pending",
    "start_at": "…", "end_at": "…", "hold_expires_at": "…|null",
    "payment": { "id": "…", "status": "pending", "kind": "fee_only", "total_usd": 1, "currency": "USD" } | null,
    "attempts": { "total": 0, "unresolved": 0, "no_fee_taken": true,
                  "latest": { "status": "failed", "outcome": "declined|null", "attempt_no": 1, "final": true } | null },
    "refunds_due": 0
  } ] }
```
- `holds`: EVERY booking with `player_id = auth.uid()` and `status = 'pending'`, expired holds included (not yet swept),
  no limit, ordered by `start_at`.
- `attempts.unresolved`: attempts of that payment with `provider_final_at is null` (starting, open, timed out unknown).
- `attempts.no_fee_taken`: as 0109/M1 (`noFeeTaken`): true only when every attempt is known to have taken nothing.
- `refunds_due`: refund obligations of that payment not yet completed.
- `unresolved_elsewhere`: unresolved attempts on this account's payments whose booking is NOT pending (an ended hold
  whose page may still be paid).
- `count` = length of `holds`; `complete` is always true (a server that could not list everything raises instead).
- One snapshot: computed in one statement (repeatable for the answer).

## What the app does with it (fail closed)
Any of these → reconciliation **failed** or **uncertain**, payment stays paused: another `v`; `complete` not true;
`profile_id` not the asking account (whole answer or a row); `count` ≠ rows; a duplicate booking; a row not `pending`;
a missing or mistyped field; `unresolved` > `total`; `latest` present without attempts or absent with them; attempts
without a payment; `unresolved_elsewhere` > 0; a row whose payment differs from `my_booking_payment`; `unresolved` > 0;
`refunds_due` > 0; attempts with `no_fee_taken` false; the screen's own booking held but not listed. The per-booking
reads (`my_booking`, `my_booking_payment`, `/api/native/pay/status`) still run and must agree.

## Gate (0175)
Not on the allowlist: a closed or pending-deletion account pays nothing.

## Tests asked of Main
Own rows only (another account's held bookings never appear); expired-but-pending holds listed; an open or timed-out
attempt counted as unresolved; an ended hold with an open attempt counted in `unresolved_elsewhere`; no write
(`pg_stat` / a read-only transaction); not executable by anon; strict list and stage hardening updated.
