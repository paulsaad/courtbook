# 0.8.0 on staging — the remaining operator runbook (prepared 11 Dec; NOTHING here is authorized or run)

For Paul. Each step says what to do, what you should see, and what to do if you see something else.
Main prepares; Paul authorizes and clicks. A step is never started until the step before it shows its expected result.

**Where everything happens.** GitHub → repository `paulsaad/courtbook` → **Actions** → workflow **"Staging database"**
→ **Run workflow**. Always choose branch **`int/pilot-26nov-staging`** unless a step says otherwise. After you click
**Run workflow**, GitHub asks for the **`staging` environment approval**: approve it only for the step you meant to run.

**Typing a phrase.** Some steps need an exact phrase in the **authorize** box. Copy it from this page. A phrase that differs
by one character makes the workflow stop and change nothing.

**Never.** Never run `apply`, `undo_*`, `pilot_0093_rollback`, `reset_demo`, or any step not listed here. Never reopen the
legacy doors by hand. If anything looks wrong, stop and tell Main and Aux with the time and the run number.

| | |
|---|---|
| Staging database | **0135** (last read from the database: run #345, 10 Dec 09:47 UTC: 127 applied, 0001…0135, nothing pending) |
| Integration branch | `int/pilot-26nov-staging` = `27951a1359a0010de7713a875ca3b34c4ba3684f` (tree `9bfcbf011514698baf51f7e4421298152e68f870`) |
| Installed apps | Android #21 and iOS #23, from build commit `b4a7498df46df0557fe6e8f8bc06a185ef26690d` (candidate 9 `56e79127847d7f3d6504a0e668ee46352c349baa`) |
| Fixture commit | `2af15931f593f79720d3358810aa8d707ce14002` (`dfx-080-c9.1`, confirmed by Aux on #392) |
| Push, payments | off, off |
| Legacy doors | OPEN |

---

## Step 1 — Confirm the #410 merge (Main; read only)
- **Authorization:** none (reading GitHub). **Writes:** nothing. **Target:** GitHub only.
- **Main checks:** `int/pilot-26nov-staging` is still `27951a13…`, its tree `9bfcbf01…`; #410 shows "merged"; #394 is closed
  as superseded; the fixture list `.github/scripts/device-fixtures/files.sha256` has the line `# ref 2af15931f593f79720d3358810aa8d707ce14002`.
- **Expected:** all four true. **Failure:** int has moved. **Recovery:** Main re-checks what moved and whether it touches
  `.github/scripts/device-fixtures`, `staging-db.yml` or `supabase/`; nothing below runs until Main re-confirms.
- **Next step safe?** Yes, when all four are true.

## Step 2 — Fixture check (read only)
- **Authorization:** Paul's go in chat + the `staging` approval. No phrase. **Writes:** nothing.
- **Run:** action **`device_fixtures_check`**; leave every other box empty.
- **Expected:** `fixture state: none` and `fixture rows now (accounts clubs bookings games): 0 0 0 0`.
- **Failure:** `PART WAY …` or a non-zero count: something is left from an earlier attempt. **Recovery:** stop; Main reads
  the log. (Removal exists, but needs its own phrase and is never run without Main's reading.)
- **Next step safe?** Yes, when the state is `none`.

## Step 3 — B1–B7 evidence (done)
- **Done 11 Dec on Paul's device evidence** (register §16a): B1–B7 on both phones, staff calendar included, plus 9 additional
  checks. **Nothing to run.** If either phone was reinstalled or changed since, repeat B1–B7 first.

## Step 4 — S1 prerequisites (Main reads; read-only run)
- **Authorization:** Paul's go + `staging` approval. **Writes:** nothing.
- **Run:** action **`check`** (connect and report).
- **Expected:** connection OK; staging marker present; `migrations applied: 127 0001_init.sql … 0135_push_token_possession.sql`; nothing pending.
- **Also required before S1 (Main confirms in writing):**
  1. no 0.7.x app is in use by anyone except test phones (0.7.x answers `update_required` after S1);
  2. Step 2 showed `none`;
  3. the reviewed S1 files are unchanged on int: `supabase/recovery/b080_legacy_switch_close.sql`,
     `supabase/live/b080_switch_preflight.sql`, `supabase/live/b080_switch_postcheck.sql`.
- **Failure:** anything other than 0135, or a pending migration. **Recovery:** stop; nothing changes; Main investigates.
- **Next step safe?** Only after Main's written "S1 prerequisites met".

## Step 5 — S1 authorization phrase (Paul)
Paul writes in chat: **"I authorize S1 on staging: close the legacy booking doors."** Then, in the workflow form:

## Step 6 — S1: close the legacy doors (WRITE)
- **Run:** branch `int/pilot-26nov-staging`; action **`legacy_switch_close`**; authorize **`close the legacy booking doors on staging`**.
- **What it does:** a read-only preflight (0133 applied, door open, `reserve_quoted` present); then ONE statement in one
  transaction: `app_settings.legacy_booking` from `allowed` to `refused`; then a read-only postcheck.
- **Expected (last line):** `legacy booking doors closed on staging`.
- **Failure conditions and what they mean:**
  - `needs authorize exactly …`, `not the staging database`, `switch preflight failed`, `the switch statement failed` → **nothing changed**. Stop and report.
  - `the switch did not leave exactly one closed setting` or `switch postcheck failed` → the door **may** be closed. **Do not reopen by hand.** Stop; Main investigates with a read-only check.
- **Recovery:** there is no reopen action in this workflow. Reopening is a separate, reviewed decision (`docs/release/LEGACY-BOOKING-0133.md` §recovery) and never part of this runbook.
- **Next step safe?** Only after Step 7 passes.

## Step 7 — After S1 (read only + Paul's phones)
- **Run (read only):** action **`verify`** with `confirm_ref` as Main gives it (api, smoke and cancel in one run; throwaway records, removed after).
- **Expected:** api, smoke and cancel all OK. (Before #393 is merged, smoke S4 and cancel L only work between 11:00 and 19:00 Beirut. Run this inside that window.)
- **Paul, on both phones (0.8.0):** book a court at the demo club, see it in My bookings and on the staff calendar, cancel it; the website books and cancels; a walk-in from the staff calendar works.
- **Failure:** 0.8.0 or the website cannot book → stop; report the time. The doors stay closed; the fix is forward, not reopening.
- **Next step safe?** Yes, when all of it passes.

## Step 8 — Fixture load authorization (Paul)
Only after Step 7. Paul writes in chat: **"I authorize loading the device fixtures from 2af15931 on staging."**

## Step 9 — Load the fixtures (WRITE)
- **When:** 06:00–20:00 Beirut, right before the device sitting.
- **Run:** action **`device_fixtures_load`**; authorize **`load device fixtures on staging`**; evidence
  **`2af15931f593f79720d3358810aa8d707ce14002`** (all 40 characters).
- **What it does:** checks the evidence equals the reviewed commit and every file matches the reviewed list; creates the five
  fixture accounts; loads the synthetic data in ONE transaction; checks every real row is unchanged.
- **Expected:** `device fixtures load: done (accounts clubs bookings games: before 0 0 0 0, after …)` and `fixture state: loaded`.
- **Failure:** "the load transaction failed and was rolled back" → no fixture data written; the accounts made before it may
  exist. **Recovery:** Step 13 (retire) → Step 14 (remove), both safe to repeat.
- **Next step safe?** Yes, when `loaded`.

## Step 10 — Device sessions (Paul)
Aux's device guide for candidate 9 (Device Alpha on the Galaxy A17, Device Bravo on the iPhone 11). Push stays off.
Record each session's result and time. **Stop** at a crash, a payment screen, a notification prompt, or a second booking from one tap.

## Step 11 — Retire the fixture accounts (WRITE), the same day
- **Run:** action **`device_fixtures_retire`**; authorize **`retire device fixture accounts on staging`**.
- **What it does:** measures the sign-in token lifetime (must be ≤ 3600 s), then in one transaction bans the five fixture
  accounts and deletes their sessions and refresh tokens.
- **Expected:** `device fixtures retire: done` and a line telling the earliest UTC time removal is allowed.
- **Failure:** nothing changed (one transaction). **Recovery:** run it again; it is safe to repeat.

## Step 12 — Wait for token expiry
At least **65 minutes** after Step 11 (the earliest time is printed by Step 11). Removal before that is refused and changes nothing.
If a retired account signs in again, its wait restarts from that moment.

## Step 13 — Remove the fixtures (WRITE)
- **Run:** action **`device_fixtures_remove`**; authorize **`remove device fixtures on staging`**.
- **What it does:** in one transaction, deletes every fixture row and the five accounts.
- **Expected:** `device fixtures remove: done (… after 0 0 0 0)`; `fixture state: none`.
- **Failure:** "refused before the token wait has passed" → wait and repeat. "fixture rows remain" → stop; report.

## Step 14 — Real-data check (read only)
- **Run:** action **`device_fixtures_check`** again, then **`check`**.
- **Expected:** fixture state `none`; still 0135; nothing pending. The load and remove logs both report every real row unchanged.

## Step 15 — Staging sign-off (Paul)
Paul writes: **"0.8.0 accepted on staging."** Main records it in the register (rows 17–20) with every run number.
This does not authorize anything on production.

---

| Step | Authorization | Writes? | Phrase |
|---|---|---|---|
| 1 | none | no | — |
| 2 | go + staging approval | no | — |
| 4 | go + staging approval | no | — |
| 6 | Paul's S1 sentence + staging approval | **yes** | `close the legacy booking doors on staging` |
| 7 | go + staging approval | throwaway rows only, removed after | — |
| 9 | Paul's fixture sentence + staging approval | **yes** | `load device fixtures on staging` + evidence `2af15931…` |
| 11 | go + staging approval | **yes** | `retire device fixture accounts on staging` |
| 13 | go + staging approval | **yes** | `remove device fixtures on staging` |
| 14 | go + staging approval | no | — |
