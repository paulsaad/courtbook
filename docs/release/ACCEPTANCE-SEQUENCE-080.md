# 0.8.0 staging: the remaining acceptance sequence (prepared 10 Dec night; NOTHING here is authorized or run)

Prepared by Main while Paul was away. Each step needs Paul's own go, in order. "Phrase" is the exact text typed
into the workflow's `authorize` field (the GitHub environment approval alone is never enough where a phrase is named).
A step that has no phrase still needs Paul's explicit go in chat and the `staging` environment approval.

## Where things stand (checked against GitHub, 10 Dec 20:05 UTC; #394 row updated 21:20 UTC)

| Item | Commit / run | State |
|---|---|---|
| Frozen candidate 9 (`cand/080-app-9`) | `56e79127847d7f3d6504a0e668ee46352c349baa` (tree `267255fd`, mobile tree `ad9636fe`) | reviewed, frozen; manifest `manifest-080-c9.json` at `app/080-p0j` `efac2105`, Main's verify PASS |
| Original build commit (preserved, `build/080-c9-r1`) | `9a9dc854a9f8d345dde633a1ee0c06b303d26af9` = candidate 9 + `deployed-stages.txt` `staging=0135` | runs #19 (`48587140877`) and #20 (`48587149305`) **failed at unit tests**; nothing built |
| Defect | `mobile/__tests__/firebaseConfig.test.ts` inherited `APP_VARIANT` from the build environment | fixed by #406 (test file only) |
| **Approved build commit** (`build/080-c9`) | **`b4a7498df46df0557fe6e8f8bc06a185ef26690d`** = `9a9dc854` + #406 | fingerprint `f9a193d7…` = candidate 9's; independently checked (Main, #406 comment 7594779667) |
| Android #21 | run `48601529312`, EAS `0455223e-eaad-4920-8e6b-b62853484846`, versionCode 3 | **SUCCESS**; installed on the Galaxy A17 (Paul) |
| iOS #22 | run `48601556472`, EAS `8982c1b1-d7ce-4fcc-8b7c-e205c8eed6cb` | **FAILED at Xcode**: the staging ad hoc profile (3 Dec) lacked Push Notifications (`aps-environment`), which 0.8.0's `expo-notifications` plugin adds; a non-interactive build cannot sync capabilities |
| Apple correction (Paul, independently reviewed) | App ID `app.matchslot.mobile.staging`: Push Notifications enabled; new ad hoc profile (Push + Sign In with Apple) | same distribution certificate (expires 13 Nov 2027); iPhone 11 kept; nothing revoked; no code change |
| iOS #23 | run `48631115206` at `b4a7498d` | **SUCCESS**; installed on the iPhone 11 (Paul) |
| Fixture commit (NOT an app commit) | `fx/080-device-fixtures-c9` `2af15931f593f79720d3358810aa8d707ce14002`, version `dfx-080-c9.1` | pinned by #410 (merged; #394 superseded); **Aux confirmed it on #392 at 20:23 UTC** (selftest 29/29, app-check 5/5, verify 13/13) |
| Staging database | 0135, push delivery off, payments off, legacy doors OPEN | unchanged since row 14 |
| Device acceptance (rows 15–16) | Android #21 + iOS #23 installed | **B1–B7 passed on both phones** (Paul, recorded 11 Dec; register §16a) |
| Website on staging | `staging-web` `62c3fefb` | unchanged |
| `int/pilot-26nov-staging` | **`27951a13`** (#410 merged 22:39 UTC, tree `9bfcbf01`) | fixture check/load/**retire**/remove now present; #394 superseded |

Three different things, never to be confused: the **candidate** (`56e79127`, what was reviewed), the **build commit**
(`b4a7498d`, what EAS built: the candidate + a stage record + one test file; `mobile/` app code identical), and the
**fixture commit** (`2af15931`, SQL test data only, never installed on a phone).

## The sequence

### 1. Formal B1–B7 device acceptance (register row 16; doors still OPEN)
- **DONE (Paul's device evidence, recorded 11 Dec):** B1–B7 passed on both phones, the staff calendar included, plus 9 additional checks (versions, no push prompt on either phone, availability agrees with the website, staff calendar shows bookings and released slots, Android↔iPhone both ways). Register §16a.
- **Prerequisites:** rows 15 ticked (both phones show the 0.8.0 staging app, P1–P5 of Aux's `DEVICE-SESSIONS-CORE-080.md`);
  staging at 0135; `paul.tester@courtbook.test` signs in (`tester` action passed on row 14); demo club at the desk.
- **Action (Paul, each phone):** B1 open, 0.8.0, sign in · B2 no notification prompt, no in-app payment · B3 demo club
  and free courts agree with the club page · B4 book: price shown, confirmed once · B5 in My bookings and on the website
  staff calendar · B6 cancel: slot free again · B7 game: create, see under club and chat; leave or cancel.
- **Expected:** all seven on both phones. Write the booking times down (for step 5).
- **Failure / stop:** any B fails, a crash, a payment screen, a notification prompt, a second booking from one tap.
  Stop; nothing on staging changes; report to Main and Aux with the time.
- **Authorization:** none (no write beyond Paul's own test booking). Paul records "B1–B7 passed on both phones".

### 2. Fixture infrastructure approval and verification
- **DONE 10 Dec 22:39 UTC:** #410 merged instead of #394 (`27951a13`, tree `9bfcbf01`, Vercel ignored). What remains of this step is the read-only `device_fixtures_check` (its own go).
- **Prerequisites:** Aux confirms the exact fixture commit `2af15931f593f79720d3358810aa8d707ce14002` (on #392 or #394);
  #394 head still `4cb6346ceaeeaade8f59134f72cf48c709780f87`; int still `dd4b627c` (expected merge tree `e413412d`).
- **Action (Main):** mark #394 ready; merge alone with the head SHA pinned and a `[no-deploy]` title; check the merge
  commit's parents and tree; post-merge CI on int; both Vercel projects "Canceled by Ignored Build Step".
  Then (separate go, read only) run `staging-db` action `device_fixtures_check` from int.
- **Expected:** merge tree `e413412d…`; CI green; `fixture state: none`; `fixture accounts retired: 0 of 0`;
  `push_delivery=off`, `legacy_booking=allowed`; `links to real rows: none`.
- **Failure:** any gate differs → do not merge, report. `device_fixtures_check` shows anything but `none` → stop.
- **Authorization:** given conditionally by Paul (10 Dec): "merge #394 alone once Aux confirms 2af15931". Every
  condition was met at 20:23 UTC (Aux's confirmation; head `4cb6346c` unchanged; merge tree `e413412d` re-verified at
  21:20 UTC against int `dd4b627c`). **Held:** Paul's later campaign instruction (10 Dec evening) forbids any protected
  branch merge while he is away, and is the more recent and more restrictive. Paul: "merge #394" releases it.
  The read-only check needs Paul's go: **"run device_fixtures_check on staging"** (no phrase; environment approval).

### 3. S1 prerequisites
- **Prerequisites to confirm (Main reports each, read only):** step 1 passed; `staging-db` `check` reports the expected
  project ref and 0135; `test_conflicts` shows nothing unexpected on the demo courts; nobody is mid-booking with a 0.7.x
  app that matters (staging only has test accounts); a kept staging backup at most 12 h old (`db-backup`, staging,
  `keep_staging`), its run id and sha256 written down.
- **Expected:** all confirmed in one short report.
- **Failure:** project ref differs; not at 0135; no backup → take one first (its own go).
- **Authorization:** the backup needs **"take a kept staging backup"**; the read-only checks need Paul's go only.

### 4. S1 execution (register row 17)
- **Action:** `staging-db`, branch `int/pilot-26nov-staging`, action **`legacy_switch_close`**, authorize
  **`close the legacy booking doors on staging`**. The run does its read-only preflight, then the change in one
  transaction, then its postcheck.
- **Expected:** preflight and postcheck all `ok`; `legacy_booking = refused`; 0.7.x calls `hold_slot` / `book_at_desk`
  answer `update_required`; `reserve_quoted` unaffected.
- **Failure:** any preflight row not ok → nothing is changed, stop. Interrupted: follow the `txid_status` rule
  (committed → postcheck only, never re-run; aborted → re-run with the same phrase; unknown → stop, Main reads read-only).
  Reopening the doors is never done by this workflow (a separate reviewed decision).

### 5. Post-S1 verification
- **Action:** `staging-db` action **`verify`** (api, smoke and cancel in one run), `confirm_ref` = the project ref;
  then Paul repeats B4–B6 on both phones (0.8.0 still books and cancels); the website staff calendar books a walk-in.
- **Expected:** api 54/54, smoke and cancel all ok (as row 14); the bookings from step 1 still readable and cancellable.
- **Failure:** any failed check; a 0.8.0 booking refused. Stop and report; do not load fixtures.
- **Authorization:** Paul's go **"run verify on staging after S1"** (no phrase; needs `confirm_ref`).

### 6. Fixture load authorization (register row 18)
- **Prerequisites:** steps 2, 4, 5 done; the sitting is planned within the next hours (load just before it).
- **Action:** `staging-db` (from int, now with #394), action **`device_fixtures_load`**, authorize
  **`load device fixtures on staging`**, evidence **`2af15931f593f79720d3358810aa8d707ce14002`**.
- **Expected:** `device fixtures load: done (accounts clubs bookings games: before 0 0 0 0, after 5 2 …)`;
  `state: loaded`; end-load checks pass (clubs not demo, no payment rows, a Device Fee Club fee booking refused
  `payments_not_configured`, session provider unchanged).
- **Failure (each refuses and changes nothing):** wrong identity or project; evidence not the pinned commit; any file's
  sha256 differs; staging markers missing; push on; legacy doors open; provider not `simulated`; an id/email pair
  collides with a real account; any real row would change. A `PART WAY` state → run `device_fixtures_remove` (its own
  phrase) or load again.

### 7. Full device acceptance
- **Action (Paul, Aux's campaign stage 5):** Device Alpha on the Galaxy A17, Device Bravo on the iPhone 11, the scripted
  sessions on the synthetic states (bookings, games, join requests, chat, notifications, account switching, the
  payments-disabled check at Device Fee Club).
- **Expected:** every session passes; no payment possible; no push.
- **Failure:** record the session, time and screen; the fixtures stay loaded only until step 8.
- **Authorization:** none beyond step 6 (no workflow run).

### 8. Fixture retirement (register row 20a)
- **Action:** `staging-db` action **`device_fixtures_retire`**, authorize **`retire device fixture accounts on staging`**.
- **Expected:** `retired: 5 fixture account(s); remove possible from <time> UTC`; sessions and refresh tokens deleted
  in the same transaction as the ban; a sign-in racing it waits on the lock and is then refused or removed.
- **Failure:** fewer than 5 → stop; retiring again is safe (it restarts the wait if a new session appeared).

### 9. Token-expiry waiting requirement
- **Rule:** remove only after `remove possible from <time>` (token life ≤ 3600 s + 300 s margin = 65 minutes).
  A session or refresh token created after retirement **restarts** the wait (retire again). Check with
  `device_fixtures_check`: `fixture accounts retired: 5 of 5`.
- **Failure:** remove before the time is refused by the database (nothing changes).

### 10. Fixture removal and integrity verification (register row 20)
- **Action:** `staging-db` action **`device_fixtures_remove`**, authorize **`remove device fixtures on staging`**;
  then `device_fixtures_check`.
- **Expected:** `device fixtures remove: done (… after 0 0 0 0)`; `state: none`; no fixture session or refresh token;
  every real row unchanged (the closure check before and after).
- **Failure:** refused (wait not over, session found, a real row reachable) → nothing removed; retire again, wait, retry.

### 11. Final 0.8.0 staging sign-off
- **Prerequisites:** steps 1–10 passed; a week's observation (row 21) may run after.
- **Action:** Main writes the sign-off record in the register (candidate, build commit, both EAS builds, every run id,
  fixture commit, S1 run); Paul signs off.
- **Phrase in chat:** **"0.8.0 staging accepted"**. This does not authorize anything on production.

## The Database column of Aux's device guide

`docs/release/device-acceptance-c9-db.sql`: one read-only file (READ ONLY transaction, rolled back) with the query for
every row of `DEVICE-ACCEPTANCE-CAMPAIGN-C9.md` that has a Database entry (B4–B7, S2.4, S3–S5, S7, S8, S9/S10, S11,
S13.4), the two no-duplicates checks, the S11.3 links (`matchslot-staging://booking/<id>` and `…://game/<id>` of
"Device private game"; ids exist only after the load, so Main gives them then), and the no-real-row checks. Checked to
run without error locally; it needs Paul's go to run on staging (read only).

## Follow-ups found while preparing (recorded, not changed)
- **F-FX1 (cosmetic):** #394's `evidence` input description still says "the FULL native commit"; since dfx-080-c9.1 it
  is the reviewed **fixture** commit. Changing it now would move the reviewed head; fix after the merge, separately.
- **F-BR1:** `deployed-stages.txt` on int still says `staging=0122`; only the build branch carries `0135`. Correct the
  record on int in its own reviewed change before the next build from int.
