# M12 payments on staging: the step map (PREPARED, NOT ACTIVE)

**Status:** the staging workflow still refuses 0105–0110 and 0114, by name and when recorded (`staging-db.yml`). This map becomes active only with a separate PR that Paul approves. That PR replaces the refusal with the steps below and adds a step test like `staging-050-steps.sh`. Nothing here applies anything.

## Preconditions (before step 1; all needed)
- **Order:** 0103 (#170) and 0104 (#190) applied on staging, with their own approvals. 0111 (#198) may come before or after; it touches no payment object.
- **Real payments stay off:** no non-demo club in `fee_online`, and no `app.payment_provider` other than `simulated`. Every preflight checks this.
- **Records first:**
  - a backup, by the staging backup procedure;
  - the counts of `payments` by kind, provider and status;
  - booking counts by status.

## Steps: one migration per run, in order
Each step is: preflight (read only; every part-1 row must be ok), then apply in one transaction, then postcheck (read only; every row must be ok). A failed preflight means nothing is applied. A failed postcheck means stop and report: the migration is committed, and any undo needs a separate approval.

| Step | Migration | Preflight | Postcheck | Undo (separate approval; staging only) |
|---|---|---|---|---|
| 1 | 0105 fee-online payments | `m12_1_0105_preflight.sql` | `m12_1_0105_postcheck.sql` | `rollback/0105_down.sql` (refuses once fee money exists) |
| 2 | 0106 reconciliation | `m12_2_0106_preflight.sql` | `m12_2_0106_postcheck.sql` | `rollback/0106_down.sql` (refuses with a watermark or an issue) |
| 3 | 0107 fee in whole cents | `m12_3_0107_preflight.sql` | `m12_3_0107_postcheck.sql` | `rollback/0107_down.sql` |
| 4 | 0108 closing accounts | `m12_4_0108_preflight.sql` | `m12_4_0108_postcheck.sql` | `rollback/0108_down.sql` |
| 5 | 0109 late charges, release answer, club-cancel actor | `m12_5_0109_preflight.sql` | `m12_5_0109_postcheck.sql` | **none: forward only** (it adds columns and labels existing attempts) |
| 6 | 0110 the court price is never online | `m12_6_0110_preflight.sql` | `m12_6_0110_postcheck.sql` | `rollback/0110_down.sql` (test and recovery only) |
| 7 | 0114 MatchSlot fault; money owed back visible | `m12_7_0114_preflight.sql` | `m12_7_0114_postcheck.sql` | `rollback/0114_down.sql` (refuses once a fault record exists) |

**Rehearsed locally on every run of CI:**
- `supabase/tests/payments/m12_checks.sh`: each preflight passes before its migration and refuses after it; each postcheck fails before and passes after; 0114's undo restores the exact schema and refuses with a fault record.
- `rollback_0105.sh` and `rollback_0106.sh`: the same for 0105 and 0106 with data.

## After the last step (read only)
- The counts recorded before are unchanged, except for anything created by the functional runs.
- No pending fee hold without an attempt.
- `fee_refunds_due()` is empty, unless a test created it.

## Still decided separately (not in this map)
- Switching any club to `fee_online`.
- Configuring a real provider. **Nothing Whish-specific is implemented** until written provider confirmation exists.
