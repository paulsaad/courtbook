# Operational health checks and the local backup/restore rehearsal (campaign WS9)

## Health checks

```
PSQL="sudo -u postgres psql" DB=courtbook_test bash supabase/tools/health/health.sh
```

The checks are in `supabase/tools/health/health.sql`, followed by the read-only finance check.

**What it touches.**
- **Read-only.** Everything runs in a `READ ONLY` transaction. It creates nothing, not even temporary objects (test H12).
- **Local databases only** (H13).

**Exit codes.**

| Exit | Meaning |
|---|---|
| 0 | Nothing failing (warnings allowed) |
| 1 | Something failing |
| 2 | Could not run |

**Statuses.**

| Status | Meaning |
|---|---|
| FAIL | Wrong now: act today |
| WARN | Late or unusual: look at it |
| n/a | The feature is not in this database |

| Area | Check | FAIL when | WARN when | Reuses |
|---|---|---|---|---|
| migrations | newest applied; no gap | a migration is missing below an applied one | — | markers 0105–0129 |
| bookings | double booked; booked over a block; future bookings on inactive courts | overlap; booking over a block | inactive court | — |
| cleanup | expired holds not yet ended; old desk request ids (0128) | — | > 500; > 10,000 | — |
| finance | refunds overdue (7 days); attempts unresolved over 48 h; open reconciliation issues; records consistent | finance check errors | any | `payment_refund_backlog`, `payment_reconciliation_health`, `finance_check.sql` |
| confirmations | owed now; missed in 7 days; backing off | a missed confirmation | owed, backing off | `booking_confirmation_health` |
| notices | waiting over 15 min; escalated, unresolved | escalated, unresolved | waiting | — |
| push | unsent over 2 min; failed in 24 h; events waiting; devices | — | any unsent or failed; > 5,000 waiting | `push_health` |
| deletions | older than 24 h; stuck after retries; worker last run | stuck (3+ failures, overdue) | waiting; worker idle while work waits | — |
| screening | photos waiting over 24 h | — | any | — |

**Push and photo uploads are not enabled anywhere.** Their checks report the queues only.

**Failure injection** (`supabase/tests/ops/health.sh`, in CI):
- **H0:** synthetic busy data (WS5) shows nothing failing.
- **H1–H11:** each failure is injected inside a rolled-back transaction, and the right check reports it at the right level:
  - H1: a double booking;
  - H2: a booking over a block;
  - H3: an inactive court with future bookings;
  - H4: a migration gap;
  - H5: a missed confirmation;
  - H6: an escalated notice;
  - H7: a stuck deletion;
  - H8: an old deletion request;
  - H9: an old photo awaiting screening;
  - H10: an overdue refund;
  - H11: a confirmation owed.
- **H12:** the checks are read-only.
- **H13:** only local databases are accepted.

**Not run anywhere but locally.** Running these against staging or production is Paul's separate decision. Against staging it would be the same read-only script, with a read-only role.

## Backup and restore rehearsal (local only)

```
PSQL="sudo -u postgres psql" bash supabase/tests/ops/backup_restore.sh
```

**Source.** A synthetic busy database on this machine. `pg_dump -Fc` writes it to a file, and `pg_restore --exit-on-error` restores it into a new database. Result on 7 Dec: a 1.7 MB dump, 0.2 s to dump, 1.7 s to restore, no error.

**The restored database is then compared with the source.**

| Check | Result |
|---|---|
| R1 schema: 2,159 objects (functions, policies, columns, grants, constraints, triggers) by definition hash | identical |
| R2 row-level security enabled and forced on the same tables | identical |
| R3 effective privileges on tables, sequences, columns, functions and schemas (who may do what) | identical |
| R4 every public and auth table: row count and content hash | identical |
| R5 the generator's checksum | identical |
| R6 money totals by disposition; the finance check on the restored copy | identical; 0 errors |
| R7 migration markers | identical |
| R8 every constraint validated; every trigger in the same state | yes |
| R9 sequences resume where they were | yes |
| R10 a double booking is refused (exclusion constraint live) | yes |
| R11 row-level security after restore: a player reads only their own bookings; a visitor reads no payment | yes |
| R12 operational health of the restored copy | 0 failing |

**Control:** `CONTROL=nodata` restores the schema only. R4, R5, R6, R7, R9, R10 and R11 then fail.

**One finding, harmless.** Tables whose grants were revoked down to the owner carry an explicit owner-only ACL in the source; `pg_dump` writes no grant for them, so the restored copy has the default ACL. Effective privileges are identical, which R3 compares. Comparing raw ACL text would wrongly report a difference.

### What this does not cover (Supabase)

**No remote backup was read or restored.** None is authorized. On Supabase:
- the `auth`, `storage` and `extensions` schemas are owned by Supabase roles;
- roles are not in a database dump;
- point-in-time recovery and daily backups depend on the plan, which is **not verified**.

**What a real restore drill would need**, each step needing Paul's approval:
1. A throwaway Supabase project.
2. A restore of a production backup into it, using Supabase's own restore. Never into production.
3. This rehearsal's comparisons, run read-only against both.
4. Deletion of the throwaway project.

The checks above are written to be reused for that unchanged.
