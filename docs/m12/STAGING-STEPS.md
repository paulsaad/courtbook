# M12 payments on staging: the step map (wired in the workflow)

**Status (3 Dec, evening):** this PR wires the map into `staging-db.yml`. Nothing is applied.
- **Authorization:** each run takes exactly one of 0105–0110 or 0114, only with input `authorize` typed exactly `apply <number> payments on staging`. This is in addition to the `staging-db` environment approval.
- **Order (enforced, 4 Dec):** the one agreed rollout order is 0103, 0104, 0105 … 0110, 0111, 0112, 0114. The workflow's `order_check` refuses a step unless every earlier one is recorded and no later one is. So 0114 comes after 0111 and 0112.
- **Checks:** the read-only preflight (part 1) runs before applying and the postcheck (all rows) after the commit. A failed postcheck reports "IS APPLIED" and names the forward recovery.
- **Read-only actions:** `m12_preflight` and `m12_postcheck`, with `migrations` set to the one number.
- **Retired numbers:** 0094–0098 stay refused, by file, by name and when recorded.
- **Live:** this map is staging only. The live workflow gets no payment step from this PR; the live steps are a separate draft PR (`docs/m12/LIVE-STEPS.md` there).
- **Rehearsal:** `.github/tests/staging-m12-steps.sh`, run on a checkout that also has #170 and #190 (`cand/3dec-integration`). Nothing here applies anything.

## Preconditions (before step 1; all needed)
- **Order:** 0103 (#170) and 0104 (#190) applied on staging, with their own approvals. 0111 and 0112 come after 0110 and before 0114 (the enforced order).
- **Real payments stay off:** no non-demo club in `fee_online`, and no `app.payment_provider` other than `simulated`. Every preflight checks this.
- **Records first:**
  - a backup, by the staging backup procedure;
  - the counts of `payments` by kind, provider and status;
  - booking counts by status.

## Forward recovery
After any step, the new objects stay dormant as long as every club stays at the desk (or simulated at the demo club) and no real provider is configured. Every preflight checks this. So the recovery from a problem is: leave clubs at the desk (the `demo_at_desk` action), and keep `NATIVE_PAYMENTS` and the provider unset. Any undo is a separate approval; the workflow never runs one:
- `rollback/<n>_down.sql` exists for 0105–0108, 0110 and 0114, and each refuses once money exists;
- 0109 has no undo.

## Old clients
The deployed staging website (`staging-web`, `3d17d7a`) and the app built from it are checked against every stage, 0105 … 0114, by the website and app stage-compatibility checks, with stage 0102 as the reference. Any regression stops the plan.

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
