# #441 final delivery and release register (Main, 13 Dec; review of #441 at 84c9c0d6, WS1–WS10)

**Not authorized by this document:**
- merge;
- scope freeze;
- migration promotion;
- deployment;
- staging writes;
- fixture retirement or removal;
- push activation;
- any production operation.

Every row in §6 needs Paul's own authorization.

## 1. Final backend

- **Branch and head:** #441 `club/090-c5`, the head that contains this document (the drafts are as at `b65541aafe87295d3a78b0aa1b50a84205836721`; the last code commit is `2bb79359`; every later commit changes tests or docs only).
- **Manifest:** `docs/club/090/backend-manifest-090.json`. `attest.py verify` PASS: 14 files, base 0135, stage s8, 0144 last.
- **Schema `local_build`:** `bf891d4ddf74de03feca33454adcbdbd`.

| Draft → proposed migration | sha256 (first 16) | Changed since 84c9c0d6 |
|---|---|---|
| 0140 → 0136 club_roles | 27630f6a6e13f8b4 | |
| 0141 → 0137 club_money | 4832cba1c7265f6a | |
| 0142 → 0138 club_portal_reads | 35aed70fd3c79af6 | |
| 0143 → 0139 club_desk | 94ec49c1bea5a293 | |
| 0150 → 0140 first_owner | 341b88c2f42b5679 | |
| 0145 → 0141 booking_notes | f83a1fb9762ea30a | |
| 0146 → 0142 late_arrival | 213f1795b0efa98d | |
| 0147 → 0143 staff_close | f072ba514603265c | |
| 0148 → 0144 shorten_booking | ea2453cb5dd8a97e | |
| 0149 → 0145 reschedule_proposals | 2849b392b7d3ac68 | |
| 0151 → 0146 club_customers | da3156a53b905782 | **yes** (one phone rule: `phone_digits_match`) |
| 0152 → 0147 desk_history | 6b5305202b3e99df | |
| 0153 → 0148 club_onboarding | be6ded94124af252 | |
| 0144 → 0149 internal_helper_grants | 1be5a2eaa711f020 | **yes** (`phone_digits_match` revoked from clients; 18 internal) |

**Native contract 1.1.0:** PASS (82 operations, 83 signatures). No signature the app calls changed.

## 2. What changed since 84c9c0d6 (WS1)

- **Open private pages** (`useAccessGuard`): every customers and every-date answer carries the account's opaque tag and its rank now.
  - Another account, a lost membership or a changed rank wipes what is shown (the day list too) and says why.
  - A changed rank renders the page again, so the manager-only control follows the latest rank.
  - The same check runs with no click: on opening (including a router-cache back/forward), on a bfcache restore, on return to the tab or focus, and every minute. Offline checks change nothing.
  - Requests are numbered. A late, overlapping or superseded answer is dropped.
- **Planted defects cannot silently fail** (`lib/mutate.sh`).
  - Every mutation proves it is in place, or the suite stops with exit 3 (`CONTROL NOT APPLIED`).
  - All 30 club090 suites with controls are converted. `controls/run.sh` counts a control only with the APPLIED line and the named failures.
  - The helper surfaced three stale controls (`test.sh` blockfree and utcday; `customers` substring). blockfree is fixed. utcday is retired: the same defect is planted at exact instants by `money_window_time` utc. substring led to the 0151 single-rule change.
- **Database enforcement audit** (`db_enforcement.sh`):
  - every function an app user may call with a club's records (127), called with Cedars' ids by anon, a player and another club's staff: refused, nothing, or public by design (listed with reasons);
  - 18 readable tables: no private Cedars row;
  - the P2 functions as access is removed or demoted mid-session;
  - controls `nogate` and `openrls` are caught.
- **Customer search:** the performance change is kept. No schema change was made for margin.

## 3. Qualification

All runs are local unless marked CI. Nothing ran on staging.

- **Full matrix at `b65541aa`** (the final drafts):
  - **52 of 52** club090 suites pass, including:
    - `customers_equivalence`;
    - `db_enforcement`;
    - `mutate_selftest` (15);
    - `perf_scale` (full customer list 236 ms; budget 300);
    - `portal` **143/143**.
  - Core `run.sh` with all 14 drafts in reviewed order: **407/0**.
  - Helper grants, strict and inventory: PASS.
  - Two blocks did not run in that matrix because of the hour (they need a booking of today): `decisions` E3 and `matrix_races` X5.
- **After the hour fix (`446447fa`):** `decisions` **30/30** and `matrix_races` **21/21**, run at 22:00 Beirut (a scratch-only noon zone for those blocks).
- **Controls** (`controls/run.sh` at `b65541aa`): **58 of 60 CAUGHT**, each with proof that it applied.
  - The other 2 (`decisions` noguard, replayfirst) were not exercised because of the hour. After the hour fix both are caught: noguard → E3a, E3b, E3d; replayfirst → E3h, E3i, E3j, E3k.
  - `matrix_races` nolock is caught (X1, X2b, X4a).
  - Also: `db_enforcement` nogate and openrls; `badge_ws7` nosession; WS6 audit 20 of 20.
- **Website** (at the last code commit):
  - vitest **199 files, 2410 passed**, 1 skipped (the existing `skipIf`);
  - tsc clean;
  - eslint 0 errors (10 warnings, all from before).
- **Open private pages:**
  - unit G1–G9 and H1–H6: 14 of 15 fail on `84c9c0d6`'s views, as they should; G9 is the no-change case;
  - portal P2-R2, R4 and R5 fail on `84c9c0d6`'s website.
- **Push and badge (server half):**
  - `push.sh` 124/124;
  - `push_off.sh` 30/30;
  - `p801.sh` 21/21;
  - `push_controls`: all caught;
  - `badge_ws7.sh` 9/9, with `CONTROL=nosession` caught.
- **0.8.0 line PRs:**
  - #450: tests 18/18;
  - #451: vitest 189 files, 2300 passed.
- **#446:**
  - CI green;
  - `backup-tls` PASS, `backup-compare` PASS, `credential-environments` OK, `backup-restore-precheck` all pass.
- **CI on #441:** see the PR comment for the head that contains this document.

## 4. Intentional compatibility failures

- **CI `stage-compat` (website) fails by design.** The CI database is at 0135, the recorded staging stage, while the #441 website calls the 0.9.0 functions. The report says, for example, `MISSING at this stage: 60`, and `REGRESSION … 0`. No call that works at 0135 is refused. It turns green only when staging is at the 0.9.0 stage (register B5/B6).
- **The hour:** `decisions` E3 and `matrix_races` X5 used to say NOT RUN late in the Beirut day. They no longer depend on the hour (`446447fa`); see §3.

## 5. Outstanding blockers

| # | Blocker | Owner | Unblocked by |
|---|---|---|---|
| X1 | **0.8.0 date rollover** ("Today 11" on 12 Dec until restart): release blocker | Aux (fixed on `fix/080-date-rollover`, p7) | build/OTA authorization, retest D1–D4 |
| X2 | **0.8.0 fixture database verification**: not yet run | Paul runs WS6 step 1; Main reviews | the CSVs |
| X3 | 0.8.0 fixtures still loaded; **retire today** | Paul | WS6 steps 2–6 |
| X4 | Price-change test (B-3/B-4) blocked: no staff sign-in on the staging website | Paul | #450 merge + env + deploy, or defer to 0.9.0 |
| X5 | Interrupted-reservation recovery inconclusive (8.1–8.2) | Aux/Paul | a forced lost-answer run |
| X6 | TalkBack / VoiceOver not done (11.1) | Paul | device session |
| X7 | Legal: L-MAP1 store declarations, L-MAP2 notice and transfers, L-MAP3 terms and continuity | Paul / legal | written opinion |
| X8 | iOS Push capability (build #22 failed); needed for icon badges by push | Paul (Apple), Aux | profile with Push, new build |
| X9 | Backups: `db-backup-staging` still carries the 30 Nov workflow (`3314da82`), not the hardened one (`75e32f99`); live-backup credential not confirmed; no daily schedule | Paul | §6 R-rows |
| X10 | 0.9.0: scope freeze, promotion, staging stage, fixtures, builds | Paul | §6 rows A–C, only after X3 |

## 6. Release authorization register (supersedes the order of `STAGING-AUTHORIZATION-REGISTER-090.md` for today)

The rows run in order; stop at the first difference.

**0.8.0, today (WS6)**

1. `device_fixtures_check` (read-only) + `fixture_audit_080.sql` + `fixture_census_080.sql` (before): Paul runs them, Main reviews.
2. `device_fixtures_retire`. Phrase: `retire device fixture accounts on staging`.
3. Wait 65 minutes from the printed time.
4. `device_fixtures_check`: "retired: 5 of 5".
5. `device_fixtures_remove`. Phrase: `remove device fixtures on staging`.
6. `device_fixtures_check` (0 0 0 0, state none, links none) + census (after); Main compares.

**Repository (each a reviewed merge by Paul)**

- **R1** #446 (hardened backup workflow on `main`): CI green.
  - Local: `backup-tls.py` PASS, `backup-compare.py` PASS, `credential-environments.py` OK (13 workflows), `backup-restore-precheck.sh` all pass.
  - No schedule. Live runs only when started by hand on `main`, in `live-backup`.
- **R2** after R1: bring `db-backup-staging` to `main`'s workflow (a push to that branch runs its own copy of the workflow). Then a staging backup (register B1).
- **R3** #450 (staging-only test-account sign-in), if the price-change test is wanted on 0.8.0: merge, set `STAGING_TEST_ACCOUNT_LOGIN=on` on the staging website only, deploy staging-web.
- **R4** #451 (0.8.0 website: no online payment offered while off), with Aux's `fix/080-payment-wording`.
- **R5** Aux's `fix/080-date-rollover`: build or OTA, as Aux's register says.

**Paul's checks (settings this assistant cannot read)**

- **P1 Environments.** Settings → Environments:
  - `staging-db`: deployment branches limited to `int/pilot-26nov-staging` and required reviewer Paul.
  - `staging-backup`: `main` and `db-backup-staging` only.
  - `live-backup`: `main` only, required reviewer Paul.
  - `eas-live`: as set on 12 Dec.
- **P2 Live backup credential.** `live-backup` → Environment secrets: `LIVE_DB_URL` and `BACKUP_PASSPHRASE` present.
  - They must not appear under repository secrets. `credential-environments.py` refuses that in the workflow; the setting is Paul's.
  - If `LIVE_DB_URL` is missing, follow the one-time setup in the live backup doc (Session pooler string, password manager first).

**0.9.0** (`STAGING-AUTHORIZATION-REGISTER-090.md` A–C, with these heads):
- A3/A4: #441 at the head that contains this document and Aux's p7 after its re-attestation (bf891d4d). Scope freeze.
- A5: promotion PR exactly as the manifest says.
- B: staging to s8, one file per run.
- C: `dfx-090-club.1` fixtures.
- **None before row 6 above is verified.**

**Live:** section D of that register (from 0093; L1 open). Unchanged.

**Never (not in any register):**
- online payments, push or billing activated without their own decision;
- a fixture on live;
- an edit to an applied migration;
- a restore over live.

## 7. Aux

Aux was informed on #449 (comments 7658504794 and 7658262840) of:
- the backend (0151 `da3156a5`, 0144 `1be5a2ea`, `local_build` `bf891d4d`);
- the website changes;
- the WS4 database confirmation;
- WS5 and WS8.

Aux re-attests p7 from scratch.
