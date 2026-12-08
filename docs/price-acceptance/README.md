# Transaction-safe price acceptance (0130, P0, 7 Dec)

**Defect (ChatGPT on #342, AV-4).** The player is shown a price; `hold_slot` / `book_at_desk` then compute the price
again and record whatever it is at that moment. A price rule changed in between books the player at a price they never
saw (shown $25, booked $40), and they are told only afterwards. Commercial-launch blocker.

## Contract (agreed with Aux on #345)

`booking_quote(p_court, p_start, p_end) → jsonb` — everything the player commits to, from one database answer:

| field | meaning |
|---|---|
| `v` | 1 |
| `court_id`, `start_at`, `end_at` | what the quote is for |
| `payment_mode` | `simulated` (court + fee online), `fee_online` (fee online, court at the club), `at_desk` (everything at the club) |
| `currency` | `USD` |
| `court_price`, `platform_fee` | the two parts (fee is 0 at a desk club) |
| `online_amount`, `at_club_amount`, `total` | what is paid in the app, at the club, and in all |

`reserve_quoted(p_court, p_start, p_end, p_token, p_quote) → jsonb`:

| `result` | meaning | client does |
|---|---|---|
| `booked` | confirmed at exactly the accepted quote (desk club, or a $0 fee) | open the booking |
| `held` | held at exactly the accepted quote; `payment_id`, `hold_expires_at` | open payment |
| `price_changed` | **nothing was booked, held or paid**; `quote` is the current one | show it and say the price changed; only a new tap (the player accepting) sends it; the same token may be reused |
| `ended` | only on a replayed token whose booking has since expired, been released or cancelled (Q19) | open the booking (it shows its real state); a new reservation needs a new token |

Every answer carries `replayed` (true: this token's reservation already committed, e.g. a lost answer; the booking is
returned at the price it was recorded at, whatever quote the retry carries) and `status`. Refusals are errors as
before (`slot_taken`, `too_many_upcoming`, `account_closed`, …) plus `bad_quote` (malformed) and `quote_mismatch`
(a quote for another court, start or end). Real answers: [`contract-fixtures.json`](contract-fixtures.json).

## How the accepted price is enforced

Inside one transaction, `reserve_quoted` runs the existing, reviewed reservation function (`book_at_desk` or
`hold_slot`: locks, slot checks, caps, holds, payments) in a subtransaction, reads back what it **recorded** (booking
price and fee, payment kind and amounts, the club's mode under the club lock that function holds) and compares it with
the accepted quote, in cents, field by field. Any difference undoes the subtransaction — including the expiry of the
player's other hold that `hold_slot` performs — and answers `price_changed`. The client's amounts are used for nothing
but this comparison: a lowered or raised amount is a mismatch, never a price.

Comparing what was written, not a separately read price, is what makes it hold under concurrency. Findings from the
concurrent tests:

* Inserting or updating a price rule takes the club row FOR UPDATE (`price_rules_no_overlap`, 0019), and so does
  `set_club_base_prices`; a reservation holds the club row FOR SHARE. Such a change therefore runs either wholly before
  the reservation (it sees the new price → `price_changed`) or after it commits (booked at the accepted price; the change
  applies to later quotes). Q7c, Q16a, Q16b.
* **Deleting** a price rule takes no club lock. Removing a court's own price while a reservation is mid-way changes the
  price it computes; the comparison catches it (Q7a/b).
* A payment-mode switch committed while the call waits on the club row makes the reservation function refuse
  (`wrong_payment_mode`); that also answers `price_changed` with the new model (Q5c).

## An existing hold is never repriced

`hold_slot` freezes the court price and fee on the booking and the amounts on the payment. `confirm_payment` refuses
any other total (`amount_mismatch`); an attempt (`start_payment_attempt`) asks for the payment's recorded total and
`record_attempt_result` treats any other amount as `wrong_amount`. A price or fee change applies to new reservations
only (Q17, Q18a–e).

## Website

`src/lib/reserve.ts`: `loadQuote` (the panel's price, fee, model and total all come from the quote; the separate
`clubs.payment_mode` read is gone from the Courts sheet), `reserveQuoted` (sends back the object it was given),
`priceChangedText`. `BookSheet` (Courts) and `PlayerGrid` (club page): on `price_changed` the new quote replaces the
shown one, a notice says "The price changed to $X (it was $Y). Nothing was booked. Check the new price and tap Reserve
to accept it.", the button reads "Accept the new price and reserve", and the notice belongs to that selection only.

**Deployment order: 0130 before the website.** A website meeting a database without 0130 (PostgREST `PGRST202`)
fails closed — "Booking is being updated. Try again in a few minutes." — and books nothing. It falls back to the
unquoted functions only with `NEXT_PUBLIC_UNQUOTED_BOOKING=1`, set deliberately (e.g. 0130 rolled back while this
website is live). Same pattern as #325's `NEXT_PUBLIC_DESK_LEGACY_BOOKING`.

`hold_slot` and `book_at_desk` are unchanged, so builds that call them (the website before this change, app builds
before Aux moves to `reserve_quoted`) keep working after 0130 — but keep the defect until they move.

## Undo

`supabase/rollback/0130_down.sql`: drops the five functions; stores nothing, loses nothing. Roll the website back first
(or set the flag). `price_undo.sh` proves bookings survive, the previous functions work, and re-apply works.

## Evidence (local, this branch)

| suite | result |
|---|---|
| `supabase/tests/price/price.sh` (Q1–Q19, records read back after each, real concurrent sessions) | 54/54 |
| `price_controls.sh` (no comparison → Q2a, Q7a, Q15a fail; no undo → Q2b, Q7b fail) | 5/5 caught |
| `price_undo.sh` | 5/5 |
| `run.sh` (I6 updated: `booking_quote` is public like `quote_price`) | 404/404 |
| vitest (incl. `reserve.test.ts`, `BookSheet.price`, `PlayerGrid.price`, updated race/offline/details/payment/demo) | 2174 passed |
| website stage-compat `HEAD:0130:0126` | 0 missing, 0 refused |
| browser journeys (`web_e2e/run.sh`, WITH_CONTROL=1): `price_acceptance.mjs` 11/11; staff_calendar 19, player_booking 29, games 20, read_rules 12, admin_layout 3; all five controls caught (player_booking's now revokes `reserve_quoted`; price_acceptance's removes the server comparison → Q2a fails) | PASS |
