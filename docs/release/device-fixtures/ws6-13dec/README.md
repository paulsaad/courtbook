# WS6 (13 Dec): 0.8.0 device fixtures, read-only verification and retirement

- `fixture_audit_080.sql`: ONE read-only SELECT for the staging SQL editor.
  - 49 checks: ownership, overlaps, prices, states, cancellations, games, money, push and links.
  - It prints counts only.
- `fixture_census_080.sql`: ONE read-only SELECT, run before retire and after remove; compare the two CSVs.
  - `fixture_rows` must be 0 after remove.
  - `other_rows` / `other_hash` must be unchanged.
- **Rehearsal (local only):**
  1. `setup_fx.sh` builds a copy of staging at 0135 and loads the reviewed dfx-080-c9.1 files through the workflow's own transaction.
  2. `sim_today.sql` replays the 12 Dec device actions.
  3. `audit_controls.sh` plants 20 defects. All are caught (`audit_controls_result.txt`); the clean run has 0 CHECK rows.
  4. The retire → wait → remove sequence was rehearsed with `.github/scripts/device-fixtures/*.sql`: the census before and after gives fixture rows in 13 tables before, none after, and every other row identical in all 73 tables.
- **The sequence for Paul** (each step separately authorized): `FINAL-DELIVERY-13DEC.md` §6, and Main's WS6 message of 13 Dec.
