# 0.8.0 → production: what still stands in the way, and in what order (Main, night 9→10 Dec; C7)

Nothing here is applied, merged or authorized. This consolidates the open items. The detailed plans stay where they are:
- `080-RELEASE-8DEC.md`: the order and the forbidden intermediate states;
- `LIVE-STEPS-9DEC.md`: the live path and decision L1;
- `0136-AND-RECOVERY-9DEC.md`: 0136 and recovery;
- `AUTHORIZATION-REGISTER-8DEC.md` (on `docs/080-final-register`): every row and follow-up.

## 1. Where things stand (10 Dec, 00:00 UTC)

| | |
|---|---|
| Staging | 0123–0135 applied (rows 1–13). Website `staging-web` `62c3fefb` (M1 switched). Push OFF, online payments OFF, legacy doors `allowed` |
| Row 14 | **Open.** The full `verify` must run inside 11:00–19:00 Beirut, because the old smoke S4 and cancel L checks depend on the time of day. The register has the inputs |
| Production | `main` `b3640276`, live database at 0112, untouched |
| Candidate | `cand/080-app-8` `56c55b2f` (frozen) |

## 2. Blockers before production, and where each is answered

| # | Item | Mandatory for | State | Where |
|---|---|---|---|---|
| P1 | Row 14 verification on staging | any live step | **DONE 10 Dec** (#345, run 48518120996: api 54/54, smoke 58/58 with S4, cancel 30/30, clean-ups ok) | register row 14 |
| P2 | F-TW1: smoke S4 and cancel L independent of the time of day; `m1_0126_verify_cases` setup failed late in the evening (CI) | production | **fixed in draft #393** (`8f145d16`, CI green, last run at night in Beirut; 18-instant clock matrix, 7 mutants caught; synchronized clock sweep of all 72 CI suites, 72/72 at two instants, §5) | #393 |
| P3 | F-RO1: read-only sessions depend on PGOPTIONS, which the pooler ignores | production (separate review) | **fixed in draft #398** (`37a6ddd3`): `ro-psql`, one read-only repeatable-read transaction per session, proven by `ro-prove.sh` before the first read; 28/28 incl. a real transaction-mode pooler (pgbouncer), controls | #398 |
| P4 | F-LB1: the live backup proof forwards the GitHub token on the log redirect | the first live migration | **fixed in draft #398**: the same download as staging (#387); 65/65, the old script fails the test | #398 |
| P5 | F-QP1: `booking_quote` prices off-grid lengths | production | **draft 0137 in #399** (needs its own number after 0136, review and authorization); 15/15 | #399 |
| P6 | F-UD1: the rollback guidance must stay M1-compatible | production | **draft #395** (`e4d6278e`) | #395 |
| P7 | L-1: `live-db.yml` has no steps above 0112, and 0115/0118/0130/0132 need the payment schema | any live 0.8.0 step | **decision L1 (Paul)**: (a) allow 0105–0110 and 0114 as inert live steps (recommended), or (b) keep live at 0.7.x | `LIVE-STEPS-9DEC.md` §1, §4 |
| P8 | S1 (legacy door refused) on staging, a week of observation, then 0136 | before 0136 anywhere | after row 14 and B8 | `080-RELEASE-8DEC.md` §3; O1 |
| P9 | Device fixtures for the 0.8.0 release, candidate 9 (`dfx-080-c9.1`, `fx/080-device-fixtures-c9` `2af15931`: whish only on the local database, is_demo explicit) | staging device acceptance | **draft #394** (`4cb6346c`; 102/102 locally incl. the retire restart, sign-ins during retire/remove (W1–W8), the fee club unable to take real fees (P1–P5b); app-check 5/5 with candidate 9's app code); awaiting Aux's confirmation of the fixture commit and independent review; merge and each load/retire/remove need their own authorization | #394, #392 |
| P10 | F-LC1: a late provider success after 24 h, end to end with a real provider | **only** before online payments are switched on, not before the 0.8.0 pay-at-club release | the protocol is in §3; the local proof exists | §3 |
| P11 | F-BK1/F-BK2: snapshot-consistent backup verification; inputs shown at the start of a run | separate from 0.8.0 (the reviewer rejected the before/after workaround) | **built in draft #403** (`2e26ea86`, stacked on #398): dump and fingerprint from one exported snapshot; 15/15 with a writer every 20 ms; needs an authorized staging backup run to prove the CLI image path | §4, #403 |

The release order once P1–P9 are settled is the one in `080-RELEASE-8DEC.md` §3: on live, the A, B and S steps follow staging acceptance, with live phrases. With L1 (a), the order is `0105`…`0110`, `0114`, then `0115`–`0135`, then S1, then 0136. Each step needs its own verified live backup from the last 12 hours (P4 must be merged first).

## 3. F-LC1 protocol: a provider success that arrives after the 24-hour window

This is proven locally in `supabase/tests/payments/d1_window.sh` E1–E8 and X2. A success after the window is:
- recorded once, as `refund_due`;
- never confirms a booking;
- never erases a refund obligation;
- kept in the reconciliation sweep.

Before online payments are switched on, it must also hold with the real provider, in the provider's **test mode**, on staging. The following needs its own authorization: provider test credentials, and a staging club on `fee_online` after S1.

1. **Set-up.** A test player. Booking A is held and its payment attempt is started at the provider. Make the provider not answer, or simulate a timeout: the attempt ends `unknown_timeout`.
2. **Wait for the window.** At 24 h, the player pays booking B normally. Expect B to be `confirmed` and paid. A stays `unresolved` and stays in `attempts_to_check`. Reconciliation health shows it overdue.
3. **Late success.** After the 24 h window, and after A's hold has ended, the provider confirms A's charge. Expect all of the following:
   - one `fee_charges` row for that provider reference, `refund_due`;
   - A's payment is `refund_due`;
   - A's booking is **not** revived;
   - B is unchanged.
4. **Replay.** The same provider callback is delivered twice more, plus a stale `pending`. Expect still one charge, and the dispositions unchanged.
5. **Finance.** The finance check and reconciliation health list the refund once. The administrators are alerted, using the 24 h overdue report and the 48 h refund alert.
6. **Refund.** The refund is executed at the provider and recorded once. A second recording is refused or is a no-op. The player is told, through the notification and the payment page.
7. **Pass condition.** Every expectation above holds. The provider's dashboard shows exactly one charge and one refund for A's reference.

Record the run ids and provider references in the register. A failure blocks the activation of online payments only; it does not block the pay-at-club release.

## 4. F-BK1 / F-BK2: design for snapshot-consistent backup verification (built in #403, 10 Dec)

**Problem (backup run 23).** The worker wrote a heartbeat between the dump and the source fingerprint. The comparison then saw a difference that no backup error caused. The reviewer rejected accepting before/after brackets.

**Design.**
1. A **holder session** opens `begin isolation level repeatable read, read only` on the source and calls `select pg_export_snapshot()`. It stays open, idle, for the rest of the run.
2. The **dump** uses that snapshot: `pg_dump --snapshot=<id>`. The schema and data dumps both use the same snapshot. The roles dump has no snapshot: it is catalogue-level and role changes are rare, so it is checked separately.
3. The **source fingerprint** (`db-snapshot.sql`, `db-security-*.sql`) runs in a session that does `set transaction snapshot '<id>'` inside its own read-only repeatable-read transaction. With #398, this is one `ro-psql` session with a first statement, `set transaction snapshot`.
4. The holder closes only after both have finished. Any difference between the restored copy and the fingerprint is then a real backup defect. No write window remains.

**Open points, to check before building:**
- `supabase db dump` does not pass `--snapshot`. Either call `pg_dump` directly with the CLI's own exclusions (taken from `supabase db dump --dry-run`, pinned to the CLI version), or add the option upstream.
- An exported snapshot only works on the **same server**, through a session-mode connection. The pooler in transaction mode cannot keep the holder's transaction, so the backup must use the session-mode port. That needs to be stated in the workflow and proven, as R2b does.
- Supabase may limit how long an idle transaction can stay open (`idle_in_transaction_session_timeout`). The run must finish inside it, or set it for the holder session.

**F-BK2.** Add `run-name: Backup ${{ inputs.source }} (keep_staging=${{ inputs.keep_staging }})` and an early log line that says whether anything will be kept. Then a run that will keep nothing is visible before it starts. This is a small workflow change. It needs the same review as any `db-backup.yml` change.

## 5. Clock sweep (method note)

On the night of 9–10 Dec, the full CI database suite list ran against a local server whose clock started at 20:30 UTC (22:30 Beirut): 62 suites passed and 10 failed. The 10 failures are not evidence of hour-dependence. Those suites compare the **client's** clock (node `Date.now()`, the shell) with the database's, and only the server's clock was shifted. For example, apple R1 measured a "2-minute backoff" as −127 minutes.

Done on 10 Dec (#393, `supabase/tests/clock/synced_sweep.sh`): the server and every client (psql, node, `date`) on one
shifted clock, all 72 CI suites. Results: 72/72 from 21:58 UTC (crossing midnight in Beirut) and 72/72 from 05:30 UTC
(07:30 Beirut). The earlier failures were the harness's own (node halves on the real cluster; `sudo` dropping the fake
clock; and a forward offset stops PostgreSQL's timers firing on time, so only past instants are used).
