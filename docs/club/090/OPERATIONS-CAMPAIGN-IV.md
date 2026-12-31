# MatchSlot 0.9.0 — operations package (Campaign IV: WS15, WS16, WS22, WS23, WS26, WS27)

Draft. Every claim below was checked on a local build of `club/090-campaign4` unless it is marked as a recommendation
or a question for Paul. Nothing was configured anywhere.

## WS15 — the cash drawer, end to end

| Step | Who | Function | Refusals |
|---|---|---|---|
| Open with a float | the member (rank ≥ 1) | `open_cash_session(club, float)` | `bad_amount`; a second open drawer for the same member → `session_already_open` (unique index `one_open_session`; matrix_races X12) |
| Take cash | the member, into their own open drawer | `record_reception_payment(…, 'cash', …)` | `no_open_session`; the drawer is re-checked after the booking lock, so a close racing a payment either counts it or refuses it (money_races R2a/R2b) |
| Void | the recorder, within 24 h, while the drawer is open | `void_reception_payment` | `already_voided`, `refunded_ask_owner`, `too_late_ask_owner`, `session_closed_ask_owner` |
| Refund cash | the owner, naming the drawer the cash leaves | `owner_money_entry(…, 'refund', …, session)` | `session_required`, `bad_session`, `more_than_refund_due` |
| Close | the member who opened it | `close_cash_session(session, counted, note)` | `note_required` when counted ≠ expected; `session_closed` |
| Day summary | receptionist: today; manager and owner: 93 club days | `club_staff_close`, `club_staff_close_check` | `outside_money_window` |

**Invariant.** expected = float + cash payments + cash voids − cash refunds that name the drawer. Checked as invariant
I5 in every sustained run, by reconcile.sh R6, and by money_races S3.

### Gaps found (decisions for Paul; nothing was changed)

**D-1. An orphaned drawer.**
- What happens:
  1. A receptionist is removed or demoted while their drawer is open.
  2. Nobody can close it any more: `close_cash_session` accepts only the member who opened it, and the owner gets
     `not_found`. This was reproduced on club090 with 0144.
  3. The cash in it is still in every day total, but the drawer is never reconciled.
- Options:
  - (a) Procedure only: "close your drawer before you leave; the owner removes a member only after that".
  - (b) Engineering: removal and demotion refuse while that member has an open drawer (`drawer_open`). This is small
    and safe.
  - (c) Engineering: an owner-only "close on their behalf" with the counted amount and a note, logged.
- **Recommendation:** (b) for the pilot.

**D-2. A drawer left open overnight.**
- Payments keep their own times, so day totals are right. The drawer, however, spans two days.
- Decide whether each day needs its own drawer:
  - if yes: a reminder at closing time, or a refusal of a first payment on a later day;
  - if no: nothing to do.

**D-3. Pay-ins and pay-outs.** The float is fixed when the drawer opens, and there is no petty-cash movement. Cash taken
out for change or expenses therefore shows up as a difference with a note. Decide whether that is acceptable for the
pilot.

## WS16 — operational exceptions (what the system does today; policy gaps listed, not invented)

| Situation | What happens now | Gap |
|---|---|---|
| Court out of order with bookings on it | The manager blocks it (a block cannot be placed over a booking: B4); the club cancels the bookings first (`club_cancel_booking`, club cause: nothing owed, any payment owed back) | Policy for offering a move instead: the reschedule proposal exists (0149); whether the desk must offer one first is Paul's call |
| Power or internet cut at the desk | Nothing can be recorded; cash taken offline must be entered later. Payments carry the time they are recorded, not when they were received | **E-1:** no "received at" date for late entry. Late entries land on the day they are typed. Decide: allow an owner-entered "received on" date, or accept |
| Customer disputes a charge | The owner makes a correction: a refund, waiver or adjustment with a reason; append-only; the reason comes from the list once the customer has been removed | none |
| Card terminal declined after it was recorded as paid | The receptionist voids within 24 h, or the owner corrects later | none |
| Wrong booking paid | Void, then pay the right one. The void's reason is free text (or from the list after removal) | none |
| Customer arrives late | Late arrival (0146): money never changes (`money_would_change`) | none |
| No-show | Marked no-show: owes (RM7). Waiver at the owner's discretion | Whether no-shows owe in the pilot is in DECISIONS (RM7): confirm |
| Double booking discovered by a person | Impossible in the database (B1). A person's report means two different courts or times: check the desk history (0152) | none |
| Staff member leaves | Removal; their open drawer is orphaned | D-1 |
| Owner unreachable | Managers see 93 days of money but cannot refund, waive or adjust (owner only) | **E-2:** decide whether a manager may refund cash in the owner's absence. Today: no |
| Club wants to leave MatchSlot | See WS20 (`CLUB-DEPARTURE-PROPOSAL.md`) | legal items there |
| A checked-in booking cancelled by the club | Allowed today (matrix_races X5b): the cancellation applies; `arrived_at` stays; club cause → nothing owed, any payment owed back | **E-3:** decide whether a booking marked arrived may still be cancelled (e.g. a court failure mid-session) or must be closed differently |
| Clock change night (DST) | Days follow Beirut local time; the money window is proven at both DST nights (money_window_time.sh); bookings across the change follow `timestamptz` | none found |

## WS22 — backup failure scenarios and a restore into an isolated environment

**What exists.**
- `.github/workflows/db-backup.yml` is started by hand:
  1. It dumps roles, schema, data and exact grants.
  2. It counts and fingerprints the source, read-only.
  3. It restores into a throwaway local Supabase on the runner and checks that every count and fingerprint is equal.
  4. Only then does it encrypt (AES-256) and keep the dump as a run artifact.
- Live backups need Paul's approval on GitHub (the `live-backup` environment).
- `supabase/tests/club090/backup_restore.sh` rehearses the 0.9.0 tables locally.

| Scenario | Detection | Response |
|---|---|---|
| The backup run fails before the restore check | The run is red; no artifact is kept | Rerun. Nothing was written to the source |
| Counts or fingerprints differ after the trial restore | The run is red: "every count and fingerprint must match" | Do not keep the dump. Investigate (usually a write during the dump: rerun in a quiet window) |
| Passphrase lost | — | The kept artifacts cannot be opened. Keep the passphrase in two places Paul controls |
| Artifact expired (`keep_days`, default 30) | — | Plan retention (below) |
| Source damaged (a bad migration or a mistaken delete) | Health checks or the desk | **Never restore over live.** Restore into a NEW project, compare, then move only the data that is needed (runbook line 64) |
| Supabase project unavailable | Status page | Wait. A restore into a new project is the fallback; DNS and keys then change (Vercel environment) |

**Restore into an isolated environment (procedure; each step needs Paul).**
1. Create a new Supabase project in the same region. **Never reuse staging or live.**
2. Download the artifact and decrypt it on Paul's machine (`gpg --decrypt`).
3. Restore roles, then schema and data, then grants, as `db-backup.yml` does on the runner.
4. Run `supabase/tools/health/health.sh` (read-only) and compare the counts with those the backup run logged.
5. Only then decide what to copy back, table by table, in one transaction, with a rollback script.

**RTO and RPO (estimates, to be confirmed by a timed rehearsal on staging).**

| | Value | Basis |
|---|---|---|
| RPO | Time since the last kept backup | Backups are manual, so with no schedule the RPO is unbounded |
| RTO | About 1–2 hours to a verified isolated copy | The restore step on the runner takes minutes at pilot size; project creation, decryption and checks add the rest |

**Recommendations for the pilot.**
- A daily backup run before the pilot opens and after each club day. This stays manual and is approved by Paul, which
  gives an RPO of at most 1 day.
- `keep_days` of 30 or more.
- Check in the dashboard whether the Supabase plan adds automatic daily backups or point-in-time recovery. Not verified
  here.

## WS23 — migration interruption (result)

`supabase/tests/club090/migration_interrupt.sh`: 30 checks, PASS.
- **Method.** Each of the 14 proposed files (0136–0149) runs in one transaction and is killed after its last statement,
  before COMMIT. The schema and data are then exactly as before. The file is then applied for real.
- **End state.** Identical to an uninterrupted build.
- **Transaction safety.** No file contains a statement that cannot run in a transaction.
- **Control.** `CONTROL=commit` (a file with its own BEGIN/COMMIT) is caught.

**Defect found and fixed.** 0144 had its own BEGIN/COMMIT.
- `staging-db.yml` applies each file and its `staging_meta.applied` record in one `psql -1` transaction.
- 0144's COMMIT ended that transaction early, so the record was written outside it. An interruption between the two
  would leave 0144 applied but unrecorded, and the settle step (which reads the first txid) would misjudge it.
- 0144 no longer has BEGIN or COMMIT, and its sha256 in the promotion manifest changes accordingly.

## WS26 — monitoring and a triage guide

**What is already watched (0.8.0):**
- website errors, through the scrubbed monitoring (`src/lib/monitoring.ts`: an allowlist; no query strings, no bodies,
  no free error text);
- the deletion retry worker and its alerts;
- the push and notice outboxes, which count failures;
- read-only health checks (`supabase/tools/health`).

**0.9.0 additions (proposal: a read-only health query each, run with the existing health job):**

| Check | Query (read-only) | Alarm |
|---|---|---|
| H-090-1 open drawers older than 18 h | `cash_sessions where closed_at is null and opened_at < now() - interval '18 hours'` | Tell the club (D-2) |
| H-090-2 orphaned drawer | Open drawer whose opener is no longer staff | Owner action (D-1) |
| H-090-3 booking money conservation | `conservation.sql` I1–I5 in read-only mode, one club | Any row: stop money writes at that club, page Main |
| H-090-4 ledger reasons outside the list on removed bookings | Should be impossible (trigger); any row means the trigger is missing | Page Main |
| H-090-5 fixture visible | `clubs where fixture_generation is not null and fixture_retired_at is null and active` on live | Should be none on live |
| H-090-6 access-log volume per admin per day | `club_access_log where action = 'admin_access'` | Unusual admin reading |

**Triage order.**
1. Money: conservation or reconciliation.
2. Bookings: overlaps can't happen, so look at reports of a "missing booking" through the desk history.
3. Access: unexpected `forbidden` spikes in the monitoring counts.
4. Everything else.

At every step, first look at **what changed last** (migrations recorded in `staging_meta.applied`, the Vercel deploy,
OTA).

## WS27 — GitHub and Vercel protections (recommendations only; nothing changed)

**Read today** (`gh api`, read-only):
- `main`, `int/pilot-26nov-staging` and `club/090-integrated` have **no classic branch protection**.
- Rulesets and environment rules could not be read through this session's proxy (403), so they are not verified.

**Recommendations:**

| Item | Recommendation | Why |
|---|---|---|
| `main`, `int/pilot-26nov-staging` | Require a pull request; require the checks `Database checks`, `Website checks` and `Workflow checks`; block force pushes and deletion | A protected merge stays Paul's act; a red check cannot be merged by mistake |
| `club/090-integrated`, `cand/*` | Block force pushes and deletion | Candidates are evidence; history must not move |
| Environments `live-backup`, `staging-backup`, staging apply | Required reviewer: Paul; deployment branches: `main` (live) and the reviewed staging branch | Already the design per `db-backup.yml`; confirm in Settings |
| Vercel | Production deploys only from `main`; preview deployments protected (already: the bypass header in deployed_accept); keep "Ignored build step" for `[no-deploy]` | Nothing from a draft reaches production |
| Secrets | Live secrets only in environments, never repository-wide | Already the stated design; confirm |
| Actions | "Require approval for all outside collaborators"; allow only the actions the workflows pin | Public repository |
