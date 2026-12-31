# A club leaving MatchSlot: proposal (Campaign IV, WS20)

Proposal only; nothing is built. Part A is engineering, which can be decided and built once Part B's answers are
known. Part B is legal and contractual: Paul decides it with advice, not engineering. I am not a lawyer.

## Part A — engineering (what the system would do, in order)

| # | Step | Mechanism (existing unless marked NEW) | Proof that would be required |
|---|---|---|---|
| A1 | Notice given; the export window opens | The owner downloads reports and CSVs (`club_period_report`, payments CSV). Owner-only beyond 93 days, per period | Existing read tests |
| A2 | New bookings stop | `admin_set_club_published(club, false, reason)`: hidden; no reservation, no desk booking (B5) | setup_races, matrix_races X10 |
| A3 | Upcoming bookings cancelled, players told | `club_cancel_booking` per booking, club cause: nothing owed, any payment owed back (refund due); the notice path tells players | cancel_cause.sh |
| A4 | Money settled | Refunds due paid by the owner (`owner_money_entry` refund); open drawers closed (orphaned drawers: D-1 in OPERATIONS) | reconcile.sh after settlement: zero refund due |
| A5 | Desk access ends | Every membership removed (owner last; NEW: the `club_keeps_an_owner` rule needs an explicit departure path, because today a club must keep an owner) | NEW test |
| A6 | Personal data reduced | Notes erased at once; walk-in names and phones replaced as for a removal (NEW: a club-wide variant of `club_remove_guest_details`, MatchSlot only, no reason code from the club); ledger reasons redacted | privacy.sh-style proofs: amounts unchanged |
| A7 | Club marked departed | NEW `clubs.departed_at` (like `fixture_retired_at`): excluded from every read, permanent (a `fixture_retired_permanently`-style guard) | dfx090 R5–R8-style scan |
| A8 | Records kept for the period, then deleted or anonymised further | NEW scheduled job, MatchSlot-run, logged | NEW |

The model is the fixture retirement (`supabase/fixtures/dfx-090-club/retire.sql`, Campaign IV WS6). It already proves
the hardest part: removing every role, hiding the club from every read, and keeping amounts byte-identical while text is
redacted.

Estimated build: A5–A7 about one working session with tests; A8 depends on B3.

## Part B — legal and contractual (Paul, with advice)

| # | Question | Why it matters to the build |
|---|---|---|
| B1 | Notice period, and who may end the agreement | A1 window length |
| B2 | Who owns the desk records: the club, MatchSlot as processor, or both? | Whether the club may demand deletion or a full export, and what MatchSlot may keep |
| B3 | How long accounting records must be kept in Lebanon (and for any non-Lebanese player) | A8 period |
| B4 | Refunds owed to players when a club leaves: whose obligation? | A4: whether MatchSlot may close a departure with refunds still due |
| B5 | What MatchSlot may keep for its own accounts (platform fees, disputes) | What A8 deletes |
| B6 | Player notification wording and channel | A3 message |
| B7 | Access by the former owner after departure (reports for audit) | Whether a read-only "departed owner" role is needed (NEW) |

**Recommendation.** Answer B1–B4 before the first contract is signed. The pilot can start without Part A built,
provided the contract says departures are handled by MatchSlot manually within the notice period.
