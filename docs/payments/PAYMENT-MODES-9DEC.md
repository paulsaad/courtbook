# Payment modes: free-pilot configuration matrix (WS25) and proposal (WS26), 9 Dec

Status: proposal and local tests only. No real payment exists anywhere. No club's mode is changed remotely. The
approved product policy (pilot at the desk, no online fee until a real provider is integrated) is not changed.

## The three modes as built (0105, 0130, 0132, 0133)

| Mode | Who may set it | What a player is quoted (`booking_quote`) | What a reservation does | Online money |
|---|---|---|---|---|
| `at_desk` | admin | court price; platform fee **0**; online 0; at club = price | `book_at_desk_core`: confirmed at once, no payment row | none |
| `simulated` | admin, **demo clubs only** (`simulated_demo_only`) | price + fee, all online | `hold_slot_core`: a pending hold and a simulated payment | simulated, never real |
| `fee_online` | admin; a **real** club only with a real provider configured (`payments_not_configured`) **and** only once the legacy door is closed (`legacy_booking_open`, 0133) | price at the club; the service fee online | fee > 0: a pending hold and a fee-only payment, subject to 0132 rule P; fee = 0: confirmed at once, no payment | the fee only |

A mode change (`set_club_payment_mode`) expires every pending hold of that club first. An attempt still open on such
a hold stays open; if it succeeds, the charge is recorded and owed back (0105, then 0132's states).

## WS25. Free-pilot configuration matrix

The pilot runs a mix:
- real clubs at the desk;
- demo clubs, simulated, for testing;
- possibly a real club at `fee_online` with fee 0, as a dry run of the online path that charges nothing.

`supabase/tests/payments/free_pilot_matrix.sh` runs every cell on one database, at the same time.

| # | Case | Expected |
|---|---|---|
| FP1 | Real club at the desk: quote | fee 0, online 0, at club = price, mode `at_desk` |
| FP2 | … reserve with that quote | `booked`, confirmed, **no payment row**, no attempt |
| FP3 | Demo club simulated: quote and reserve | `held`, a pending payment for price + fee |
| FP4a | Real club `fee_online` with fee 0, provider still `simulated` | `payments_not_configured`: a real club online needs a real provider configured, **even at fee 0** |
| FP4 | … with a provider configured (no provider is called at fee 0) | quote fee 0; `booked`, confirmed, no payment row |
| FP5 | … a player with an **unresolved** online attempt elsewhere can still book there (rule P applies only to fee > 0) | `booked` |
| FP6 | Demo `fee_online` with fee > 0, same player with an unresolved attempt | `other_payment_unresolved` |
| FP7 | Real club: an admin tries `simulated` | `simulated_demo_only` |
| FP8 | Real club: an admin tries `fee_online` while the provider is `simulated` | `payments_not_configured` |
| FP9 | Real club: `fee_online` with the door open (0133), provider configured | `legacy_booking_open` |
| FP10 | A quote taken before an admin switches the club's mode, then reserved | `price_changed` with the new quote; nothing recorded |
| FP11 | The switch expires the club's pending holds and no other club's | count matches; other clubs untouched |
| FP12 | Staff and players cannot change a mode | `forbidden` |
| FP13 | Independent finance check after the whole matrix | 0 violations (FC1–FC15) |
| FP14 | Every quote's total = court price + platform fee, and online + at club = total, for every mode | 0 mismatches |

## WS26. Proposal

**Pilot (now): every real club `at_desk`, no MatchSlot fee. Demo clubs `simulated` for tests only.**
- This is the approved model.
- No money moves through MatchSlot.
- Rule P, the 24 h window and the provider questions do not touch a pilot player.

**Before any club takes a fee online, in order:**
1. The legacy door closed on that environment (switch, then 0136).
2. 0132 on the environment. On live this needs decision **L1** (`LIVE-STEPS-9DEC.md`).
3. **D1** decided (the 24 h rule's answer after the window).
4. A real provider integrated and reviewed. Whish is not accessed tonight.
5. The provider guarantees A/B/C confirmed in writing (`PAYMENT-STATE-REVIEW-9DEC.md`).
6. One club first, with fee > 0, after a fee-0 `fee_online` rehearsal (FP4, FP5) on staging.

**How a club is moved (admin, one call):**
- Expect its pending holds to expire.
- Tell the club first: players holding a slot lose it.
- Do it at a quiet hour. The tests show nothing else changes.

**Not proposed:**
- Court price paid online (`court_and_fee` for real clubs).
- Per-court or per-time modes.
- Player-chosen payment.

Each would be a product decision, and none is needed for the pilot.

**Decisions for Paul:**
- **PM1:** confirm "all real clubs at the desk, no fee" for the pilot (already the approved model; a confirmation only).
- **PM2:** whether a fee-0 `fee_online` rehearsal on staging is wanted before the first paid club.
  - It needs the real provider's configuration on staging (FP4a), even though nothing is charged at fee 0.
  - So it comes after the provider integration, not before.
