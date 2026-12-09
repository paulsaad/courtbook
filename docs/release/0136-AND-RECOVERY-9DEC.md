# 0136 transition (WS8) and recovery decision tree (WS11), 9 Dec

Status: preparation only. Nothing is applied remotely; 0136 stays staged (`supabase/staged/`), so no workflow can
apply it. Every step below needs Paul's authorization in its own workflow run.

## WS8. From the switch to 0136 (legacy booking restrict)

**What each stage changes:**
- **0133 (expand):** the public doors `hold_slot` and `book_at_desk` follow the setting `legacy_booking`, and only the
  database owner can change that setting. Accepted-price booking (`reserve_quoted`) runs the reviewed cores whatever the
  setting says.
- **Switch** (`legacy_switch_close`, phrase "close the legacy booking doors on staging"): the setting becomes `refused`.
  It is reversible by the owner with one statement (`supabase/recovery/`).
- **0136 (restrict):** the doors are closed for good. `legacy_booking_allowed()` becomes the constant false and the
  setting row is removed. Same names, signatures and grants, so old clients get `update_required`, never "function not
  found". The undo is `0136_down.sql`.

**Gates, in order:**

| # | Gate | Evidence | Who |
|---|---|---|---|
| R1 | The switch is on in the environment, and its postcheck passed | `b080_switch_postcheck.sql` | workflow |
| R2 | Observation period with the door closed: **no supported client calls the doors**. Website B and app 0.8.0 use `reserve_quoted`; 0.7.x apps see `update_required` and the update prompt | Activity / Sentry: count of `update_required` answers falls to the expected old-app tail; no website report | Paul |
| R3 | The local matrix ran with the door closed (WS9): every suite on `courtbook_test` passes with `LEGACY_CLOSED=1` | `run_all_local.sh` summary | Main |
| R4 | 0136 moves from `supabase/staged/` to `supabase/migrations/` in its own PR. Then sequence, `release_set` and the workflow's ORDER, regex and phrase are updated in that PR. Until then, B6 in `staging-080b-steps.sh` keeps refusing 0136 | PR review | Paul + ChatGPT |
| R5 | Preflight (`supabase/live/b080_0136_preflight.sql`) | 0133 applied, 0136 not; setting `refused`; `legacy_booking_allowed()` false; `reserve_quoted` callable; cores not callable by clients; owner-only guard present; **no pending hold** | workflow |
| R6 | Apply 0136 | one transaction | workflow, phrase |
| R7 | Postcheck (`supabase/live/b080_0136_postcheck.sql`) | constant false (immutable); setting row gone; door names and grants kept; `reserve_quoted` callable | workflow |

The preflight and postcheck are tested locally in `supabase/tests/legacy/restrict_checks.sh`, through the workflow's
own runner (`.github/scripts/run-check.sh`, read-only session):
- X1: the door is open, so the preflight STOPs.
- X2: the switch is closed, so it passes.
- X3 (control): the postcheck before 0136 STOPs.
- X4: a pending hold makes the preflight STOP.
- X5: after 0136 the postcheck passes.
- X6: after 0136 the preflight STOPs.
- X7: after `0136_down` the postcheck STOPs.

**Why "no pending hold" (R5).**
- A hold made through a door before the switch is already priced and confirmed through the normal payment path; 0136
  does not touch it.
- The check makes the transition happen at a quiet moment, so no in-flight request straddles the change of
  `legacy_booking_allowed()` from stable to immutable.
- Holds expire in minutes. Wait and re-run.

**Live.** 0136 is a later release step on live, after 0133 and the switch have run there. Live first needs the L1
decision (`LIVE-STEPS-9DEC.md`: live cannot take 0.8.0 as `live-db.yml` stands).

## WS11. Recovery decision tree (staging and live)

**Rehearsed locally:**

| Test | What it proves |
|---|---|
| `live-db-interrupt.sh` I0–I4 | SQL error → nothing applied. Connection cut mid-transaction → nothing applied, re-run applies. Answer lost after commit → reported **applied**, re-run refused. Postcheck failure → applied but unverified, next step refused |
| `live-db-rehearsal.sh` | The live step order on a live-shaped database |
| `staging-080b-steps.sh` | Every 0.8.0 staging step, phrase refusals, wrong-database refusal, the switch |
| `sequence.sh` (61/61) | Each migration 0123–0135 up, down and up again on the full sequence |
| `db-backup.yml` staging rehearsal | Backup and restore drill on staging |

**Undo available per step:**

| Step | Undo | Condition |
|---|---|---|
| 0123 confirmations | `0123_down.sql` | Delivered confirmations stay as notices |
| 0124 push infrastructure | `0124_down.sql` | Devices and queue are dropped; push is inert anyway |
| 0125 M1 expand | `0125_down.sql` | **Only before** the switched website is deployed and before 0126 |
| 0126 M1 restrict | **none**: forward fix only (`0126_forward_fix.md`) | — |
| 0127–0130 | `_down.sql` each | **Keep the current, M1-switched website** (F-UD1, 9 Dec). Never the pre-M1 website after 0126. 0128: walk-ins refuse `desk_update_required` meanwhile; 0130: booking fails closed. Never `NEXT_PUBLIC_DESK_LEGACY_BOOKING` / `NEXT_PUBLIC_UNQUOTED_BOOKING` |
| 0132 payment state | `0132_down.sql` | Restores the pre-0132 functions (see its header for what stays) |
| 0133 expand | `0133_down.sql` | Removes the guard, the setting and the cores |
| 0134 lock order | `0134_down.sql` | Byte-for-byte old definitions (the deadlocks return) |
| 0135 push possession | `0135_down.sql` | Byte-for-byte old definitions |
| Switch | Owner statement back to `allowed` | Reopens the doors for old clients |
| 0136 | `0136_down.sql` | Reopens through the setting again (0133 behaviour) |
| 0117 photo screening | **none** (it would bring back pre-approval) | Pause uploads instead (`0111_pause_photo_uploads.sql`) |

**Decision tree** (each branch ends in a workflow run Paul authorizes; nothing is automatic):

1. **A step failed. What did the workflow report?**
   1. "Nothing was applied" (SQL error, or the connection was lost before commit). The schema fingerprint is unchanged.
      - Fix the cause.
      - Re-run the same step (I0, I1).
   2. "IS APPLIED" (committed, answer lost).
      - Do **not** re-run; the workflow refuses anyway (I2, I4).
      - Run the step's postcheck. If it passes, continue. If not, go to 1.3.
   3. "Applied but unverified" (postcheck failed).
      - The next step is refused.
      - Read the failing rows. If it is a check defect, fix the check in a PR and re-run the postcheck.
      - If it is a real defect, go to 2.
   4. "State could not be determined" (database unreachable after the attempt).
      - Do nothing until the database answers.
      - Then run `check`. It lists what is applied (`staging_meta.applied`; on live, the migration table) and continue at 1.2 or 1.1.
2. **The step is applied and wrong.** Is user-visible damage happening now (bookings, money, privacy)?
   1. **Yes.**
      - Stop the exposure first, without a migration:
        - roll the website back to the previous deployment (Vercel promotion) **only if that deployment is itself M1-switched** (at or after the switch commit `f8b59950`); after 0126 a pre-M1 website is never served again — otherwise fix forward with a new M1-switched build (`0126_forward_fix.md`);
        - pause the affected feature (photo uploads switch; push stays inert; the legacy switch for booking doors).
      - Then go to 2.2.
   2. **No, or once contained.** Does the step have an undo, and is its condition met (table above)?
      - Yes: apply the undo through the workflow's undo action with its phrase, then re-run the previous step's postcheck.
      - No (0126, 0117), or the condition is not met (0125 after the switch): a **forward fix** in a new migration, reviewed, with its own preflight and postcheck.
3. **Data is wrong** (rows, not schema).
   1. Run the independent finance check (`supabase/tools/finance_check.sql`) and the finance report. They show which invariant broke, and for which rows.
   2. Correct the rows with a reviewed, one-transaction recovery script under `supabase/recovery/`. Never by hand in the console.
   3. Restore from backup (`db-backup.yml`) only if the damage cannot be expressed as a correction.
      - Restoring loses every write since the backup.
      - It is the last resort, and Paul's decision.
4. **The app is involved.**
   1. An OTA can be rolled back to the previous update (per platform, as rehearsed for 0.7.0).
   2. A store build cannot be recalled.
   3. The server must keep answering old builds with named refusals (`update_required`), never crashes. Every 0.8.0 step keeps the old signatures for this reason.

**What would make this tree wrong (to re-check at each release):**
- A new step without an undo or a forward-fix note.
- A workflow step that reports success without its postcheck.
- A recovery script that is not one transaction.
- `release_set.sh` and `staging-080b-steps.sh` check the first two for 0.8.0.
