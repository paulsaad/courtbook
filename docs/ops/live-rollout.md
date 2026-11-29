# Live (production) database rollout — `Live database (production)` workflow

Status: **draft, not merged, never run.** Every run needs Paul's go and his approval at the `live-db` gate.
The workflow file is `.github/workflows/live-db.yml`. Its steps are listed in `.github/scripts/live-steps.sh`.

## What it does and does not do

| Action | Writes? | What |
|---|---|---|
| `check` | no | target, schema fingerprint summary, `live_snapshot.sql` (counts and digests, no personal data) |
| `preflight` | no | the previous step's postcheck, then the chosen step's preflight |
| `apply` | **yes** | (1) a verified live backup ≤ 12 h old, then (2) the previous step's postcheck, then (3) the step's preflight, then (4) its migrations in **one transaction** (all or none), then (5) its postcheck |
| `postcheck` | no | the chosen step's postcheck |
| `worker_check` | no | deletion retry heartbeat and open deletion records (counts) |
| `demo_switch_check` | no | what `hide_demo_clubs` currently does |

It never runs the demo seed, the smoke, cancel, api or browser suites, the tester sign-in, switches, undo scripts or payment migrations (0094–0098). It never touches staging.

The order is proven from the schema itself, because live keeps no applied-migrations record:
- each step needs the previous step's postcheck to pass;
- each step needs its own preflight to pass.

Rehearsed locally on a 0001–0077 + seed replica:
- every out-of-order apply is refused with nothing applied;
- a failure inside a step leaves the schema unchanged;
- the end state equals a straight 0001–0101 build;
- bookings, payments, accounts, clubs and blocks are unchanged.

Run it with `.github/tests/live-db-rehearsal.sh` (53 cases).

## Steps, in this order only

1. `launch1-0078-0084`
2. `0085`
3. `rc-0086-0092`
4. `0093`
5. `0099`
6. `0100`
7. `0101`

## One-time setup (Paul)

1. Settings → Environments → **New environment** `live-db`.
2. Required reviewer: `paulsaad`.
3. Deployment branches: **Selected branches → `main` only**.
4. Add **no secret yet**.

The workflow runs only from `main`. So `int` must first reach `main` with `[no-deploy]` (separate go). The production website stays on 18e4e7a, which works on every step up to 0101.

## A rollout session (B9: no live credential stays on GitHub)

1. **Backup.**
   - Add `LIVE_DB_URL` to `live-backup`.
   - Run "Database backup (verified)" on `main` with source `live`, and approve it.
   - Download both copies and check the sha256 against the run's **Kept:** line.
   - Note the run number.
2. **Credential.** Add `LIVE_DB_URL` (the Session pooler address of `lgujfbwunokobjxlvpuf`) to `live-db`.
3. **Read-only check.** Run `check` with confirm_ref `lgujfbwunokobjxlvpuf`. Expect:
   - `staging marker present (must be f): f`;
   - the snapshot recorded.
4. **Each step.** `apply`, with the step, confirm_ref, `backup_run_id` and `backup_sha256`. Approve, then read the log:
   - the previous step ok;
   - the preflight ok;
   - committed;
   - the postcheck ok.

   Stop at the first failure and report it. Nothing is undone automatically.
5. **Read-only check again.** Run `check`. The snapshot must equal the one from step 3, except the expected changes.
6. **Same day:**
   - delete `LIVE_DB_URL` from `live-db` and from `live-backup`;
   - delete the backup artifact from GitHub, after both copies are checked.

The backup proof accepts a run at most 12 hours old. A session longer than that needs a new backup.

## If a step fails

| Where | State | Next |
|---|---|---|
| guard job (branch, inputs, backup, secret placement) | nothing ran against live | fix the input; rerun |
| previous-step check or preflight | nothing applied | report; do not force |
| inside the transaction | rolled back as a whole: nothing applied | report |
| postcheck after commit | **step applied**; postcheck output in the log | stop; report; any undo is its own reviewed and approved change (rollback scripts exist only for 0093, 0099, 0100, 0101; the rest is a forward fix; the backup is the last resort) |
