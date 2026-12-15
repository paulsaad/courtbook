# MatchSlot 0.9.0: consolidated release register (WS8, 13 Dec)

**Nothing in this register is authorized by it.** Each row in §6 is one act that needs Paul's own authorization, in the
order given; stop at the first difference. No merge, promotion, database write, deployment, backup activation, push
activation or production change has been made by Main.

## 1. Exact commits

| What | Branch | Commit | State |
|---|---|---|---|
| Reviewed 0.9.0 backend baseline | #441 `club/090-c5` | `6c1b7da5ecd16070fe664cd9948bf312e9d29806` | preserved; drafts as at `b65541aa` |
| Readiness tools, workflow steps, docs (this register) | `prep/090-readiness` (from `6c1b7da5`) | the head that contains this register | pushed; no PR |
| **Integration rehearsal: the above + int** | `prep/090-readiness-int` | that head merged into the integration (draft #455, not for merge) | the tree a promotion PR would start from (§3, I-1) |
| 0.8.0 line | `int/pilot-26nov-staging` | `e7209cba` | staging is at 0135 |
| 0.8.0 website: staging-only test sign-in | #450 | `a7b409b8` | CI green, draft |
| 0.8.0 website: no online payment offered while off | #451 | `adbb8f4e` | CI green, draft |
| 0.8.0 app: date rollover and payment wording (Aux) | `build/080-c9` (#448 merged 12 Dec 20:33 UTC) | `31002d48` | OTA prepared by Aux, not published |
| 0.8.0 installed builds | Android #21 `0455223e` from `b4a7498d`; iOS (Push capability missing) | — | preserved |
| Backup hardening (main line) | #446 `ops/main-backup-hardening` | `db1ab72d` | CI green, draft |
| Daily staging backup (inactive) and alert | #453 `ops/backup-daily-prep` (on #446) | `953e4f02` | CI green, draft |
| 0.9.0 app (Aux) | #449 `cand/090-app-p7` | `e79a6256` | **Aux to re-attest on `6c1b7da5`'s drafts** |
| Frozen candidate 9 | `cand-080-app-9` | `56e79127` | preserved |

## 2. Migrations (manifest `docs/club/090/backend-manifest-090.json`, `attest.py verify` PASS)

Base: staging 0135, live 0093.

| Migration | Draft | sha256 (first 16) |
|---|---|---|
| 0136 club_roles | 0140 | `27630f6a6e13f8b4` |
| 0137 club_money | 0141 | `4832cba1c7265f6a` |
| 0138 club_portal_reads | 0142 | `35aed70fd3c79af6` |
| 0139 club_desk | 0143 | `94ec49c1bea5a293` |
| 0140 first_owner | 0150 | `341b88c2f42b5679` |
| 0141 booking_notes | 0145 | `f83a1fb9762ea30a` |
| 0142 late_arrival | 0146 | `213f1795b0efa98d` |
| 0143 staff_close | 0147 | `f072ba514603265c` |
| 0144 shorten_booking | 0148 | `ea2453cb5dd8a97e` |
| 0145 reschedule_proposals | 0149 | `2849b392b7d3ac68` |
| 0146 club_customers | 0151 | `da3156a53b905782` |
| 0147 desk_history | 0152 | `6b5305202b3e99df` |
| 0148 club_onboarding | 0153 | `be6ded94124af252` |
| 0149 internal_helper_grants | 0144 | `1be5a2eaa711f020` |

**Schema fingerprints** (`supabase/tools/attest/schema_fingerprint.sql`, local PostgreSQL 16):

| Point | Value |
|---|---|
| at 0093 | `c101665c8e591aacb90d788048f4f897` |
| at 0135 | `f0eef8cd610598d938bb738f6dc5f11b` |
| at 0149 (= manifest `local_build`) | `bf891d4ddf74de03feca33454adcbdbd` |

The 0149 value is reached by the staging path (with data, on a disposable cluster), the live path from 0093, and a straight build alike.

## 3. Evidence (local unless marked; all at the heads above)

| Area | Evidence | Result |
|---|---|---|
| **Promotion, staging path** | `.github/tests/staging-promotion-090.sh`: staging-db.yml's own apply step, one run per file, refusals G1–G5, interruptions I1–I3, 0.8.0 checks after every stage | **43/43**, three times: with #430's, #431's and **int's** verify suites (smoke 58/30, 59/31, **62/34** at every stage) |
| Promotion tool | `promote_090.sh promote` + `verify` on a scratch tree; `release_set.sh` | VERIFIED; RELEASE SET PASS |
| Interruptions, staging files | `migration_interrupt.sh` | 30/30 |
| **Production path from 0093** | `live_sequence_090.sh` (48 steps); `live_interrupt_090.sh` (each step killed before COMMIT, then applied) | PASS; **97/97** |
| 0.8.0 clients at every per-file stage | stage-compat: website `e7209cba`, `56e79127`; app `b4a7498d`, `31002d48` (p0136–p0149) | 0 missing / 0 regressions / 0 refused at every stage |
| 0.9.0 app at 0149 | stage-compat `e79a6256` (p7's own manual map) | 0 / 0 / 0 |
| Full club090 matrix | `matrix_wt.sh` on the integration head `e3f4a28d` (route matrix included) | **53/53 suites**; core 407/0; helper grants 4/4, strict 5/5, inventory PASS |
| Core suite at 0.9.0, doors closed | `run.sh` with the 14 files, `LEGACY_CLOSED=1` | 407/0 |
| Push at 0.9.0 | push 124, push_off 30, p801 21, controls 9 caught, badge 9, undo 11 | all pass |
| Website routes × roles | `route_matrix.sh` (441 answers) | 10/10 |
| Session revocation | `session_revocation.sh` | 7/7 (V1 documents the token limit) |
| Customer search under load | `supabase/tests/perf/customers_load.sh` | pilot-size data: PASS at 2 and 8 readers; scaled data (85,000 bookings) on 2 cores: no error, desk writes ≤ 172 ms p95, searches exceed 600 ms p95 from 2 readers + 2 writers (F-P1) |
| Restore with independent verification | `restore_rehearsal_090.sh` | PASS; 2 controls caught |
| Backup workflow (main line) | backup-tls (5 new checks), compare, credential-environments, cases | all pass; schedule-control and gate-control caught |
| Fixtures | `staging-club-fixture-090.sh` 22/22 (R7 coexistence, T2b census); `dfx090.sh` 29/29 | PASS |
| 0.8.0 fixtures on staging (WS6) | run #354 + audit (39 OK, 10 INFO, 0 CHECK) + census | reviewed 12 Dec; retirement may proceed |
| Deliberate-breakage controls | `controls/run.sh` on the integration tree | **59 of 59 CAUGHT**, each proven applied (decisions noguard/replayfirst included: the hour no longer matters) |
| Integration CI (#455) | draft PR, base int, not for merge | at `29957c55`: browser-journeys, database-regression, web ×2, checks, credentials, layout, stage-compat ×1 **green**; website stage-compat fails by design (MISSING 60, REGRESSION 0). The first two runs failed on F-T1 and F-T2, both fixed |

## 4. Findings of this campaign

| # | Finding | Severity | Status |
|---|---|---|---|
| **I-1** | #441's line is 15 commits behind int: #410 device fixtures with retire, #433 post-S1 verify, #419. The promotion PR must start from the integration of the two, not from #441 alone. Rehearsed: two conflicts (`staging-db.yml` options; `m1_0126_verify_cases.sh`), resolved by keeping int's side and adding the 0.9.0 club fixture actions. The drafts are byte for byte unchanged and no numbered migration changed. On the integrated tree: promotion rehearsal 43/43 with int's suites, and the matrix (§3) | blocker for A5 (procedure) | resolved in `prep/090-readiness-int`; needs Paul's review |
| **N1** | Number 0136: the staged legacy restrict and 0.9.0's club roles. Recommended: 0.9.0 keeps 0136–0149; the restrict takes the next free number in its own PR | decision | Paul |
| **F-W1 (corrected)** | My first note said int's verify suites still used the closed doors. **Wrong:** #433 (merged 11 Dec) fixed them on int. Only the #441 line lacked them, which I-1 resolves | — | corrected |
| **F-P1** | Customer search is CPU-bound (≈200–300 ms per call on 85,000 bookings on this machine). Concurrent searches beyond the core count multiply latency. Pilot-size data passes easily | capacity, not a defect | no schema change (Paul's instruction). Watch on live; the plans are in perf_scale |
| **F-S1** | A signed-out (revoked) session's access token keeps working until it expires (Supabase JWT, 1 h default). The database does not look sessions up except for push. Membership removal acts at once; **account closing does not, for club powers (F-R1, 13 Dec)** | design limit | documented. Staff departures use removal; the fixture retirement already waits 65 min |
| **F-B1** | A `pg_dump`/`pg_restore` copy shows a NULL ACL where the source had the owner-default text. The rights are identical; the attest fingerprint differs on restored copies | method | compare restored copies by effective privileges |
| **F-B2** | `db-backup-staging` is not protected, but its push runs a workflow holding the staging backup secrets | security | proposal for Paul's settings (BACKUP-OPERATIONS-090.md §7) |
| **O-W1** | A platform admin sees customer phones on the 0.8.0 desk calendar (logged), as D-A1 decides | observation | Paul may decide otherwise |
| **F-T2** | CI `database-regression` on #455 failed at first: int's `migrations/sequence.sh` (G) forbade any step numbered 0136 in staging-db.yml, a rule written while 0136 meant the staged legacy restrict. Updated with the promotion (N1): 0136 may have a step only if the 0.9.0 steps apply the manifest's file byte for byte, and the restrict's sha256 is not in the manifest and the restrict is not in the folder. 61/61 locally; control: without the byte check, G fails | test rule (N1) | updated on `prep/090-readiness`; follows N1 |
| **F-T1** | The browser journey `price_acceptance` failed every Sunday (Beirut): it books six days ahead, and courtbook_test keeps a core-suite Saturday rule for Padel 1 (10:00–12:00, $25), so the sheet rightly showed $25. It is pre-existing: reproduced on #441 `6c1b7da5` as well as on the integration. Fixed in the test, which now picks a time whose quote is the club-wide price it set; expectations unchanged; 11/11 on a Saturday | test defect (CI) | fixed on `prep/090-readiness`; int and its PRs (#450, #451) are still exposed on Sundays |
| **WS1 (13 Dec)** | 0.8.0 census: `push_events` real rows 17 → 0 and `deletion_worker` changed between the census before retire and after remove. The remove's in-transaction check proves no real row changed during the remove; the change between censuses is explained by the 1-day retention of push marks (verify run #350's marks, 23 h old at the first census) and the worker heartbeat; reproduced locally (19/19) | P0 gate | **explained, not fully proven**: two read-only checks (census-v2 doc); census v2 + comparison script for future campaigns |
| **F-R1 (13 Dec) — corrected in #458** | A club member whose **account closure has started** keeps club powers (customer lists with phones, money reports, payments, drawers, invitations) until the access token expires (≤ ~1 h 15 min): 35 of 59 club paths. 40 of 86 tables lack 0086's lockout trigger, every 0.9.0 club table among them | security | **implemented in #458** (draft 0140/0153); closing → 0 of 59 paths; reachable before only through an admin's `add_club_staff` of a closing account (0086 refuses a staff member's closure request) |
| **R-2 (13 Dec) — corrected in #458** | A **platform-suspended** account keeps every club power (45 of 59 paths) | security | **implemented in #458**: suspended → 0 of 59 paths, also through the API with an unchanged token; lifting the suspension restores powers |
| **F-A1 (13 Dec) — corrected in #458** | An admin reads full customer lists with phones (`club_customers`, `club_find_bookings`, `club_booking_contacts`, `club_recent_guests`) without a database record; the desk calendar's reads are recorded | privacy/audit | **implemented in #458** (draft 0151): recorded in `admin_support_access`, phones masked to 3 digits, walk-in keys opaque, for an admin who is not a member; members unchanged |
| **F-B3 / F-B4 (13 Dec)** | The repository is **public**: kept (encrypted) backups are downloadable by any GitHub user; the environments' branch policies were never read (403 here) — whether another branch can reach backup or staging secrets is unknown | security | Paul reads three screenshots; click-by-click in `docs/ops/BACKUP-SECURITY-AND-GATE-090.md` (on #453) |
| **F-B5 (13 Dec)** | `db-backup.yml` had no `permissions:` (token got the repository default) | security | fixed on #453 (`8a1f72b0`) |
| **X8 limit (13 Dec)** | A file and the manifest edited together on a branch pass the byte check: the defence is approving only the reviewed commit and the environment's branch policy | process | stated in the morning procedure |
| **X12 / X13 (13 Dec)** | Two simultaneous runs of one step: one applies, the loser reports "could not be determined" (safe, imprecise). An extra client table grant before a step is not detected by the per-step checks | observation | process: workflow concurrency group already serialises runs; `check` before 0136 |
| **G-17a (13 Dec) — separate proposal** | An outage longer than 2 h: walk-ins played meanwhile cannot be entered afterwards (`walk_in_too_old`), so their cash cannot reach the ledger through the product | pilot gap | proposal `proposal/090-late-walk-in` `c6028c07` (`staff_book_late`, test 14/14); NOT in the release set unless Paul approves it separately |
| **P-1 (13 Dec)** | Push activation alerts the last 24 h of unread notices/messages at once | activation | measure with the read-only count before activating |
| **F-T1 (13 Dec, closed)** | The price journey is now day-independent (rules table, Q0, own bookings cancelled), qualified 20/20; every branch with blob `009aa2d4` still fails on Beirut Sundays until it takes blob `33338cc6` | test | canonical fix on #457; Aux informed |
| I3 control | My first 0149 drift control planted a function without a client grant, so 0149 rightly accepted it. Fixed to grant it; the refusal is now proven | test defect | fixed |
| V3b control | My first effective-privilege check errored on both databases and compared two empty strings. Fixed; empty comparisons now fail | test defect | fixed |

## 5. Blockers (before 0.9.0 can reach staging)

| # | Blocker | Owner |
|---|---|---|
| X1 | 0.8.0 date rollover: fix merged on `build/080-c9` (`31002d48`); OTA publication and the D1–D4 retest | Paul, Aux |
| X2/X3 | 0.8.0 fixtures: retire → 65 min → remove → verify (WS6). Every 0.9.0 preflight refuses until this is done | Paul (Main reviews the after census) |
| X4 | Scope freeze (A4); N1 | Paul |
| X5 | Promotion PR from the integration (I-1), then A6 (Aux `numbered: true`), then CI | Paul review |
| X6 | Aux re-attests p7 on the final drafts (`6c1b7da5`, unchanged since `b65541aa`) | Aux |
| X7 | Verified staging backup before B4 (`db-backup-staging` still on the old workflow; #446 not merged) | Paul |
| X8 | Legal: L-MAP1–3, PD-P2/PD-P3 | Paul / legal |
| X9 | iOS Push capability (only for push, not for 0.9.0) | Paul, Aux |
| X10 | TalkBack / VoiceOver (11.1); interrupted-reservation device check 8.1–8.2 | Paul, Aux |

## 6. Authorization gates, in order (each a separate act)

**0.8.0 closure (today)**
1. `device_fixtures_retire`, phrase `retire device fixture accounts on staging`.
2. Read-only during the wait: `confirmations_080.sql`.
3. After 65 min: `device_fixtures_check` shows "retired: 5 of 5".
4. `device_fixtures_remove`, phrase `remove device fixtures on staging`.
5. `device_fixtures_check` (0 0 0 0, none, links none) and `fixture_census_080.sql` → CSV to Main → Main confirms.

**Repository**
- **R1:** #446 merge (main).
- **R2:** #453, after reviewing that the daily backup stays inactive.
- **R3:** `db-backup-staging` brought to main's workflow (a PR; its merge runs the staging rehearsal); protection added (F-B2).
- **R4:** #450 (if the website price-change test is wanted on 0.8.0), with `STAGING_TEST_ACCOUNT_LOGIN=on` only on staging-web.
- **R5:** #451.

**0.9.0, repository**
- **A4:** scope freeze, and N1 decided.
- **A5:** the promotion PR cut from `prep/090-readiness-int`. On that branch: `promote_090.sh promote`, `verify`, release set, CI.
- **A6:** Aux, `numbered: true`.

**0.9.0, staging** (PROMOTION-SEQUENCE-090.md §3)
- **B1:** a verified staging backup (kept, `keep_staging`).
- **B2:** the read-only fingerprint at 0135 (calibration: `f0eef8cd…` locally).
- **B3:** `check`.
- **B4:** `apply` 0136 … 0148, one run each, with each file's phrase (`apply <n> <name> on staging`).
- **B5:** `apply` 0149.
- **B6:** fingerprint at 0149 (`bf891d4d…` locally).
- **B7:** the 0.8.0 phones.
- **B8:** staging-web at the 0.9.0 head.

**0.9.0, fixtures** (FIXTURE-CAMPAIGN-090.md §3)
- **C0:** census before.
- **C1:** check.
- **C2:** load g1.
- **C3:** device sessions.
- **C4:** retire.
- **C5:** census after.

**Push (any time after B, separately)**
- `push_inactive_check.sql` first;
- then PUSH-ACTIVATION-ROLLBACK-090.md §3.

**Live:** register D (from 0093; L1 decision; live-db.yml to main and extended; a verified live backup; the fingerprint at 0093 = `c101665c…`).

## 7. Rollback and recovery, per area

| Area | If something goes wrong |
|---|---|
| A 0.9.0 migration | Forward only. Stop at the stage reached: 0.8.0 clients keep working at every stage (proved). A fix is a new reviewed file (0150 or later). Lost values come from the pre-B4 backup, restored to a scratch project (PROMOTION-SEQUENCE-090.md §5) |
| A refused 0149 | Nothing applied. Compare the named functions with the repository; never widen the list on staging |
| Staging website | staging-web back to its previous commit (protected branch: a reviewed revert) |
| 0.9.0 fixtures | retire (one transaction); recover for a half-made load; the census proves everything else is identical |
| 0.8.0 fixtures | retire → 65 min → remove (one transaction; refuses on any link or new session) |
| Push | `push_delivery = off` (owner, one statement); next claim gets nothing; then `PUSH_ENABLED=0` |
| Daily backup | set the variable to anything but `on` |
| Live | never restore over live; freeze, restore to a new project, compare, decide |
