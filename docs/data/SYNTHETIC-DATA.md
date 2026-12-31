# Synthetic data generator (campaign WS5)

```
PSQL="sudo -u postgres psql" bash supabase/tests/run.sh                                   # courtbook_test, once
PSQL="sudo -u postgres psql" bash supabase/tools/synth/generate.sh small|busy|stress [db] [seed] [base date]
```

It writes into a **local scratch database**: by default `courtbook_synth`, a copy of `courtbook_test`. The base date defaults to tomorrow.

| Preset | Clubs | Courts | Players | Staff | Coaches | Days | Bookings | Payments / charges | Games / players / messages / notifications | Time |
|---|---|---|---|---|---|---|---|---|---|---|
| small | 3 | 12 | 40 | 6 | 3 | 7 | ~105 | 4 / 3 | 10 / 20 / 40 / 28 | < 1 s |
| busy | 20 | 120 | 400 | 60 | 20 | 14 | ~5,000 | 40 / 36 | 120 / 239 / 1,200 / 329 | ~7 s |
| stress | 500 | 3,000 | 5,000 | 1,000 | 100 | 7 | ~47,000 | 300 / 239 | 2,000 / 4,000 / 20,000 / 5,500 | ~3.5 min |

**Also generated:** prices (day and evening), opening hours (06:30–09:00 to 21:00–23:30), 30- or 60-minute grids, cutoffs from 3 to 24 h, blocks, cancelled desk bookings, approval-only games, pending join requests, and towns across Lebanon.

## Rules it obeys

- **Real schema, triggers on.** Rows go in through the real schema with every trigger on: slot validation, blocks, age checks, chat membership, the confirmation ledger, notices. Notifications come from the triggers, not from the generator.
- **Money through the real functions.** It uses `hold_slot`, `start_payment_attempt`, `record_attempt_result` and `release_hold`, so **the read-only finance check finds nothing in it** (`supabase/tests/synth/synth.sh` S4).
- **Fee clubs are demo clubs**, because simulated money is only allowed there (0105). The simulated provider collects nothing.
- **Recognisable as synthetic.**
  - Ids are derived from `md5('synth:<kind>:<n>')` and start with `5ee`.
  - Names are "Synth Club 0001", "Synth Player 00001", and so on.
  - Phones are in `+961 79 9…`, a range of its own.
  - No emails.

## Deterministic

The same preset, seed and base date give the same rows. `checksum.sql` prints a count and an md5 per table, plus one overall checksum; S1 and S2 compare two runs, and S1 also shows that a different seed gives different data.

**Exceptions.** Database-generated ids and `now()` stamps are not compared.

**The base date must be in the future.** A start already past at generation time is left out.

## Refused (exit 2) whatever is asked

- A server that is not this machine.
- A database not named `courtbook_…`, or one whose name mentions staging, production, prod or live.
- A database with Supabase's hosted roles (`supabase_admin`, `supabase_auth_admin`): a real project.
- A database holding more than 50 accounts outside the test ranges.

Tests S7–S9 show these refusals.

## Used by

| Use | Status |
|---|---|
| Finance-check fixtures (S4) | In use |
| Backup and restore rehearsal (WS9, busy) | In use |
| Operational health checks (WS9) | In use |
| Local onboarding rehearsal (WS6) | In use |
| Availability measurements | `supabase/tests/availability/synthetic.sql` remains the fixture for the 0129 equivalence tests (#327/#339). This generator's `stress` preset gives the same club count, with players, games and money besides |
