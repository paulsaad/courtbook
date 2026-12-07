# Main engineering campaign, 7 Dec 2026: status of every section (§1–§31)

**Nothing was merged, deployed, migrated, enabled or reconfigured.**
- #314 is unchanged at `449909b6` (`ref/cand-080-449909b6`).
- All work is on isolated branches, draft PRs, and local or disposable databases.

**Evidence classes:**
- **V**: verified implementation (local tests; CI on the PR).
- **P**: prototype on a disposable database.
- **D**: design proposal.
- **L**: local integration.
- **S**: staging behaviour, **not verified** (nothing was deployed).
- **Dev**: needs a physical device.

**Priority:** P0 correctness/security/launch-blocking · P1 pilot · P2 next release · P3 later.

## Release allocation summary

| Release | Contents | State |
|---|---|---|
| **0.8.0** | candidate 2 **#326** (`cand/080-2`, code `8f8088f3`): #315 tests, **optional** P-316 (#316), P-318 (#318), **optional** P-323 (#323) | ready for independent review; **Paul decides P-316 and P-323** |
| **0.8.x desk** | #325 walk-in request ids (0128) | review → approval (P1, before a real club uses the desk) |
| **0.9 performance** | #327 availability API (0129) | review → approval; Aux adopts it with a `PGRST202` fallback |
| **0.9 / C1 club roles** | #321 prototype → migrations 0128+/0129+ (renumbered at integration) + website | needs matrix approval (D1–D6) |
| **C2 reception money** | #335 prototype | needs RM0, then RM1–RM10 |
| **Payments (Whish)** | provider-dependent items in `docs/payments/WHISH-READINESS.md` | blocked on Whish's written answers |

**Migration number plan** (all provisional until integration): **0127** cutoff (P-323) · **0128** desk request ids · **0129** availability · roles `expand`/`enforce` next · reception money after that.

**Each number is assigned when its PR is integrated, in that order. Two drafts may currently claim the same number; the integrator renumbers.**

## Section register

| § | Workstream | Status | Prio | PR / commit | Base | Tests / evidence | Approval needed |
|---|---|---|---|---|---|---|---|
| 1 | Baseline, dependency graph | **V** | — | this file §"Dependency graph" | — | heads and bases checked on GitHub | — |
| 2 | Immediate walk-in confirmation | **V** | P1 | #316, in #326 as OPTIONAL `14eb04f8` | `cand/080` | `confirmations/immediate.sh`: 14 scenarios green; `CONTROL=grace` fails | **Paul** (policy) |
| 3 | Cancellation-cutoff protection | **V** | P0 (before real online court money) | #323 `8813c8f2`, in #326 as OPTIONAL `8f8088f3` | `cand/080` | `cutoff_snapshot.sh` 31/31 (`CONTROL=norecord` fails 13); `cutoff_snapshot_undo.sh` 7/7 | **Paul** (policy) |
| 4 | Walk-in idempotency | **V** | P1 | #325 `085eacd9` | `cand/080` | `desk/walkin_requests.sh` (7 reproductions + 17 checks; `CONTROL=noledger` fails 14); vitest 5 component + 7 unit tests | review, Paul |
| 5 | Candidate 2 | **V + L** | — | #326 | `cand/080` | run.sh 404/0; 56 CI suites; vitest 2,177; **Aux harness 28/28 on its exact schema**; optional reverts green | review |
| 6 | Availability performance | **V** | P1 | #327 `58673116` | `cand/080` | `availability/availability.sh` 18/18 (equivalence; `CONTROL=drift` caught); `perf-results.md` at 1–500 clubs | review |
| 7 | Server/native contract | **V** (fixtures from a local database) | P1 | #328 `668d2b24` | `cand/080-2` | `docs/contract/fixtures/make.sh` | — |
| 8 | Club management design | **D + P** | P1 | #287 `b0e4f6f3`, #321 `e218e053` | `cand/080` | `club_roles/test.sh`: 130/130, races 23/23, 5 controls | **Paul**: matrix, D1–D6 |
| 9 | Invitation security | **P** | P1 | #321 | — | I1–I25b | with §8 |
| 10 | Role changes, ownership transfer | **P** | P1 | #321 | — | T1–T17c, R1–R3, O5 | with §8 |
| 11 | Staff audit trail | **P** | P1 | #321 | — | L1–L7, A3, A4, R16 | retention (24 months proposed) |
| 12 | Reception workflow | **D + P** | P1 | #335 `RECEPTION-AND-MONEY.md` §12 | `proto/club-roles` | inventory | RM0 |
| 13 | Daily financial reporting | **P** | P1 if RM0 = yes | #335 | — | `reception_money/test.sh`: 51/51, races 4/4, control caught | **Paul**: RM0–RM10 |
| 14 | Club financial dashboard | **P** (static page, synthetic data) | P1 if RM0 = yes | #335 `docs/club/finance-dashboard/` | — | screenshots at 1280 / 820 / 390 px | layout review |
| 15 | Launch without online payment | **V** (exists) + **D** (fee options) | P1 | §15 below | — | `payments/optional.sh` (CI) | **Paul**: fee option |
| 16 | Payment-provider simulator | **V** partial + **D** gaps | P2 | §16 below | — | `FakeGateway` + provider contract tests (CI) | — |
| 17 | Whish readiness | **D** | P1 before payments | `docs/payments/WHISH-READINESS.md` (questionnaire §2) | — | — | Paul sends the questions |
| 18 | Payment security and concurrency | **V** (existing suites) | P0 | §18 below | — | M12 suites green on candidate 2 | — |
| 19 | Sports catalogue | **V** (0100) + **D** | P2 | §19 below | — | run.sh 106e/106g; `sports` suites | — |
| 20 | Pilot club onboarding | **V** (readiness, publish guard) + **D** | P1 | §20 below | — | `club_readiness`, `clubs_publish_guard` (run.sh) | — |
| 21 | Bulk configuration | **D** (+ existing `set_club_base_prices`) | P2 | §21 below | — | — | — |
| 22 | Website feature inventory | **D** (routes classified) | P1 | §22 below | — | — | — |
| 23 | Responsive quality | **V** partial (layout CI) | P2 | `web-layout.yml`; the dashboard prototype | — | — | — |
| 24 | Authorization review | **V** (existing + new negative tests) | P0 | §24 below | — | `security`, M1, roles prototype | — |
| 25 | Worker resilience | **V** (0123 recovery; deletion and notice retry) + **D** | P1 | §25 below | — | c0123, `immediate.sh`, `m86/worker_check.sh` | — |
| 26 | Monitoring | **V** partial (`/api/health`, health functions) + **D** | P1 | §26 below | — | — | — |
| 27 | Backup and DR | **D** + workflow present, **S** | P1 | §27 below | — | undo rehearsals (0123, 0124, 0127) | — |
| 28 | Cost control | **D** (estimates) | P2 | §28 below | — | — | — |
| 29 | Launch pack | **D** | P1 | §29 below | — | — | every gate is Paul's |
| 30 | Owner workload | **D** + scripts that exist | P2 | §30 below | — | — | — |
| 31 | Final evidence | this register + the handover in the project | — | — | — | — | — |

## Second assignment, 7 Dec (WS1–WS12): what was built, and its state

**Status classes.**
- **IT**: implemented and tested (local; CI green on the PR).
- **Partial**: some parts implemented and tested, some only designed.
- **Design**: written, not built.
- **Blocked**: waits on an exact external dependency.

Nothing was merged, migrated remotely, deployed, configured externally, published or activated. #314 is still at `449909b6`; #326 is still at `cba52661`.

| WS | Workstream | State | PR, head | Base | Evidence | Defects demonstrated → fixed | Still needs |
|---|---|---|---|---|---|---|---|
| 1 | Payment simulator | **IT** | #338 `1144a8f5` | `cand/080` | `payments/simulator/sim.sh`: 24 scenarios. After **every** scenario, the finance check and a provider-ledger audit; then a strict settled audit (money balances). `controls.sh`: `noguard` and `norefundcheck` both caught | none in 0105–0114 | Whish's real states and refund path (**Blocked**: questionnaire 8–15) |
| 2 | Availability on the website | **IT** | #339 `2eb23f7a` | #327 | `availability/integration.sh` 41 checks: pages over 10/50/100/500 clubs, filters, hours, holds, blocks, prices, publication, demo; **B15: 192 grid attempts book exactly what the reads show free**. Journey `courts_list` C1–C5. `web_measure.sh`: at 500 clubs the page goes from 4,888 KB to 165 KB | **offset paging missed or repeated a club** across a publication change → keyset cursor (`CONTROL=offset` caught) | Paul: listing clubs with nothing free; Aux: adopt the cursor (#328 updated) |
| 3 | Walk-in idempotency | **IT** | #325 `5ace2303` | `cand/080` | Journey `walkin_ids` J1–J10 with database assertions: refresh, reopen, second tab, moved, cancelled, never sent, staff removed, double click, expiry. vitest 189 (staff) | **the id was lost on refresh or reopen** → stored before sending; **a missing RPC silently fell back** → refuses unless `NEXT_PUBLIC_DESK_LEGACY_BOOKING=1` | approval; release before the pilot |
| 4 | Read-only finance check | **IT** | #338 | `cand/080` | `supabase/tools/finance_check.{sql,sh}` FC01–FC09; fixtures N1–N2 (clean), P01–P09b (each corruption named), R1–R4 (read-only, unchanged tables, exit codes, local only) | — | running it against staging or production: Paul |
| 5 | Synthetic data generator | **IT** | #340 `4dedd6aa` | #338 | small / busy / stress presets; deterministic checksum; S1–S9 (finance check clean on generated money, refuses non-local, staging-named, hosted or real-looking databases) | — | — |
| 6 | Club onboarding rehearsal | **IT** + docs | #343 `be12bc04` | `cand/080` | Journey `club_onboarding` O1–O11: create → checklist → publish (refused before, by the page and the database) → visitor → player books → new desk sees it. Form, templates, staff guide | none found | choosing and contacting a club: Paul |
| 7 | Roles and money review package | **P** + **Design** | #335 `24c88509` (and #321) | `proto/club-roles` | `conservation.sh`: 600 random operations, C1–C7 every 50; 8 seeds pass; `CONTROL=before` fails. test.sql 54/54 | **outstanding ignored refunds, and refund due ignored credits; a payment partly refunded could be voided** → one balance; void refused (prototype only) | Paul: D1–D6, RM0–RM10; no production migration until then |
| 8 | Route review | **IT** | #347 `7bcac8a2` | `cand/080` | Journey `route_access`: 38 routes × 6 people against a reviewed matrix, private pages checked for leaks; 18 API routes not signed in (never 200, database unchanged). 265/265. Role-escalation control caught | none (4 findings, no leak) | — |
| 9 | Health checks, backup/restore | **IT** (local) | #341 `757fb315` | #340 | `ops/health.sh`: H0 clean, H1–H11 injected failures caught, read-only, local only. `ops/backup_restore.sh`: dump and restore of the busy dataset; schema, RLS, effective grants, rows, money, markers, constraints, triggers, sequences identical; exclusion and RLS still enforced | an owner-only ACL comes back as the default ACL (same effect; noted) | any remote restore drill: **Blocked** on Paul's approval and a throwaway project |
| 10 | Google Cloud read-only check | **IT** (offline) | #344 `463e123d` | `cand/080` | One Cloud Shell paste. `ro()` refuses any non-read verb. Offline test with a fake `gcloud` (T1–T9). #306 and #312 untouched | — | Paul runs it and sends the report |
| 11 | Performance, accessibility, responsive | **IT** | #348 `d4ae74b4` | `cand/080` | Journey `a11y_responsive`: 15 pages × 3 widths, axe WCAG 2.1 AA, overflow, names, screenshots. 135/135, **0 violations** | **24 serious violations** (contrast, ARIA, keyboard, label in name) → fixed | a manual screen-reader pass on a phone |
| 12 | Launch readiness | **Design** (docs) | #349 | `cand/080` | Whish questionnaire (20), dependencies P1–P12, onboarding, training, support, incidents, critical path, M-Pilot-1 | — | Paul sends the questionnaire, chooses a club, approves releases |

**Merge-order notes for whoever integrates:**
- #348 (labels in `DayCalendar.tsx`, `TabBar.tsx`) and #325 (walk-in path in `DayCalendar.tsx`) touch the same file in different places. Expect a small conflict.
- #338 → #340 → #341 are stacked, as are #327 → #339.
- `ci-suites.txt` and `web_e2e/run.sh` gain lines in several PRs. Keep all of them.

## Dependency graph (§1)

```
int/pilot-26nov-staging f701c52e (staging at 0122)
 └─ #314 cand/080 449909b6 (0123–0126)  FROZEN
     ├─ #315 test/080-integrated 29489296 (tests only) ───────────┐
     ├─ #316 proposal (on feat/0123) — applied as P-316 ───────────┤
     ├─ #318 read rules (on feat/web-read-rules) — applied ────────┤
     ├─ #323 fix/booking-cutoff-snapshot 8813c8f2 (0127) ──────────┼─► #326 cand/080-2 8f8088f3 (+ manifest cba52661)
     ├─ #325 fix/walkin-request-id 085eacd9 (0128, website)        │        └─ #328 docs/contract-v1 (contract + fixtures)
     ├─ #327 feat/availability-api 58673116 (0129)                 │
     ├─ #319 proto/walkin-request-id (superseded by #325)          │
     └─ #321 proto/club-roles e218e053 ── #335 proto/reception-money
 #287 club/management-proposal b0e4f6f3 (docs; base int b3d63405)
 Aux #324 cand/080-app-4 279d2663 (base cand/080-app-3; mobile only; interfaces checked: harness 28/28 on #326)
```

**Overlaps and conflicts:**
- `supabase/tests/ci-suites.txt` is touched by #315, P-316, P-323, #325 and #327. In #326 the lines are kept apart so each optional commit reverts cleanly (checked).
- `m1_0123_scenarios.sql` needed one change to stay valid with P-323 (`29489296`).
- `run.sh` I6 (anon allowlist) changes in #327.
- No two PRs edit the same function, **except** `club_day_slots`: #327 rebuilds it; 0100's search clause is kept, and run.sh 106e passes.

## §15 Launch without online payment

**It exists today.** Clubs in `at_desk` mode book with `book_at_desk`:
- confirmed at once, with **no hold** (holds exist only for an online payment);
- no payment row;
- the confirmation says "Pay $X at the club".

**Online stays possible.** `simulated` (demo) and `fee_online` (the fee paid online, the court at the club) remain, switched by the admin-only `set_club_payment_mode`. `NATIVE_PAYMENTS` is off by default.

| Item | Today | Gap |
|---|---|---|
| Cancellation | free before the cutoff; no money moves | — |
| No-show | `mark_no_show` | money owed: #335 (RM7) |
| Outstanding payments | not tracked | #335 if RM0 = yes |
| Customer wording | "Pay at the club"; cancellation line per mode (`cancellation.ts`) | — |
| Platform fee | **not collected** for desk bookings (`fee_usd = 0`) | a decision (below) |
| Reporting | `payments_summary` covers online money only | #335 |
| Moving to online later | per club, by admin; existing bookings keep their mode (wording is by payment row) | — |

**How MatchSlot earns when the player pays the club.** **Paul decides.** No billing arrangement is assumed.

| Option | How | Pro | Con |
|---|---|---|---|
| A. Booking fee online, court at the club (`fee_online`, exists) | the player pays $1 online to confirm | no invoicing; the money is collected | needs a provider (Whish); payment friction |
| B. Monthly invoice to the club per booking played | counts from the report (#335) | no player friction | collection risk; needs a contract; disputes |
| C. Flat monthly subscription per club | outside the product | simple | the club pays even when quiet |
| D. Free pilot | nothing | adoption | no revenue signal (roadmap §1.5) |

**Recommendation:** D for the first 4–8 weeks, then A once Whish is live. B only with a written agreement.

## §16 Simulator

**What exists:**
- `simulatedProvider`: the demo clubs, instant success, nothing collected.
- `FakeGateway` (`src/lib/payments/testing/fakeGateway.ts`, test-only), whose knobs cover:
  - success and refusal (declined);
  - a timeout before or after the page is created (lost response);
  - lost or forged callbacks;
  - status `pending` / `succeeded` / `failed` / `expired` / `unknown`;
  - delayed provider lists;
  - charges missing from the status, or with another amount or currency (reconciliation mismatch);
  - status and list outages.
- In the database: late payment after the hold expired (`record_attempt_result` → `late` → owed back; `cutoff_snapshot.sh` L15), and the slot taken meanwhile (`adversarial_m12`).

**Gaps (P2; payments are off):**
- duplicate and out-of-order callbacks as explicit knobs (today covered only because the status call decides, not the callback);
- user cancellation on the page (modelled as `failed`/`expired`);
- refund success, failure and duplicate. Refunds are **manual**: `refund()` answers "recorded by hand", and duplicate refunds are refused by the `fee_charges` state.

**Isolation from production:**
- `FakeGateway` lives under `testing/` and is not imported by any route.
- `simulated` is accepted only for demo clubs (`payments_not_configured` otherwise; database rule 0105).
- `/api/pay/simulate` refuses non-simulated payments.
- **To add:** a bundle check that no production route imports `testing/`. One `grep` in `web-checks`; a small PR.

**For Aux:** the local database harness and contract fixtures (#328) already exercise the demo flow. Native payments stay off.

## §17 Whish

`docs/payments/WHISH-READINESS.md` §1 classifies each capability (confirmed / unconfirmed) and §2 is the **questionnaire** to send as one list:
- callback authentication;
- refunds;
- settlement reports;
- currency;
- the charge list and its delay;
- sandbox;
- merchant onboarding;
- support.

Nothing was invented, and no contact was made. The adapter stays provider-neutral (`provider.ts`).

## §18 Payment security register (existing reproducible suites, green on candidate 2)

| Threat | Covered by |
|---|---|
| Double charging, duplicate callbacks, client retry after timeout | `fees_callbacks.sh`, `idempotency_limits.sh`, `adversarial_m12.sh` |
| Double booking | the exclusion constraint; `booking_races.sh`, `booking_races_fee.sh`, `stress_m12.sh` |
| Price or currency tampering | the server quotes; `confirm_payment` → `amount_mismatch`; the attempt result checks the currency (run.sh payments section, `m12_checks.sh`) |
| Booking-id or payment-id substitution, unauthorized status access | M1 owner-only; `role_matrix_m12.sh`; harness checks (B cannot read A's payment) |
| Unauthorized refunds | `mark_refunded` owner rank (roles prototype R11, M6); `platform_fault_owed.sh` |
| Late payment, payment during cancellation, booking expiry during payment | `payment_gaps_m12.sh`, `cutoff_snapshot.sh` L15 |
| Concurrent refund requests | the `fee_charges` disposition state machine (`reconciliation.sh`) |
| Staff cancellation racing confirmation | c0123 C11, `immediate.sh` I9 |
| Account deletion during payment | `deletion_lock_order.sh`, `closed_account_booking.sh` |

**No new P0 finding in this campaign beyond F1** (#323, P0 before real online court money).

## §19 Sports catalogue

**Done (0100):**
- the `sports` table with a stable `code`, `name_en` and aliases;
- `active` controlled by the admin (`/admin/sports`);
- alphabetical by name;
- table tennis present but inactive ("ping pong" alias);
- inactive sports are kept in history (refused only for new choices: `sport_inactive`);
- unknown codes are refused (`unknown_sport`).

**App:** reads the table (`mobile/lib/sports.ts`, with a readable fallback name), so **a new ordinary sport needs no rebuild**. Icons need a fallback icon in the app (Aux to confirm).

**Missing (P2):**
- club-specific supported sports are derived from courts, with no explicit list;
- localization (`name_ar`);
- an icon key column.

## §20 Onboarding

**Exists:**
- the admin creates the club;
- `club_readiness` lists missing configuration;
- `clubs_publish_guard` keeps an incomplete club unpublished;
- staff are added by an admin today, and by invitation in #321.

**Synthetic clubs** with multiple sports and different grids, hours and prices: `supabase/tests/availability/synthetic.sql` (any number).

**The flow to build (D):** create → assign owner (`admin_set_club_owner`) → info, contact, location → sports and courts → hours and prices → closures → staff invitations → policies → payment mode (admin) → readiness → publish (admin).

## §21 Bulk configuration (D)

**Exists:** `set_club_base_prices(club, base, peaks, replace)` applies a schedule to every court.

**Proposed, smallest first:**
1. copy one court's hours and prices to others;
2. create N courts at once;
3. CSV import of courts and prices with a preview (validate, then apply in one transaction, with errors per line);
4. readiness shown before publishing.

## §22 Website inventory (routes)

| Area | Routes | Classification |
|---|---|---|
| Auth | `/login`, `/age`, `/details` | complete and tested |
| Profile | `/profile`, `/profile/blocked`, `/levels` | complete; levels page implemented but unverified by its own test |
| Discovery, booking | `/courts`, `/club/[slug]`, `/club/[slug]/info`, `/pay/[id]`, `/pay/return` | complete and tested (journeys); availability payload addressed by #327 |
| History, cancellation | `/bookings`, `/bookings/[id]`, `/me` | complete and tested (cutoff display updated by P-323) |
| Matchmaking, chat | `/play`, `/matches/[id]`, `/club/[slug]/matches`, `/messages` | complete and tested (read rules: P-318) |
| Notifications | `/notifications` | complete and tested |
| Coaches | `/coaches`, `/coaches/[id]`, `/coach`, `/club/[slug]/coaches` | implemented; coach discovery verified end to end by Aux (#313) |
| Favourites | — | **deferred** (draft `docs/favourites`) |
| Account deletion | `/delete-account`, `/account-closed` | complete and tested |
| Legal, support | `/privacy`, `/terms`, `/support` | complete |
| Reporting and blocking | `/admin/reports`, `/profile/blocked` | complete and tested |
| Staff | `/staff`, `/staff/[slug]`, `/staff/[slug]/settings`, `/staff/[slug]/payments` | complete; **partial for multi-club** (first club only) and roles (#321) |
| Club management | settings | partial (roles, invitations, transfer: #321) |
| Platform admin | `/admin/*` | complete; usability items recorded 6 Dec |

## §24 Authorization (summary)

**Existing coverage:**
- `security.sh` (API);
- `privileges` (grants);
- M1 suites (cross-user);
- run.sh I6 (anon allowlist) and I9 (privacy).

**New in this campaign:**
- the roles prototype's negative tests: cross-club, escalation, revocation, admin audit;
- the availability privacy checks (A7, A7b);
- walk-in request-id reuse (W4);
- money cross-club (F14).

**Open findings:**
- `is_staff_of` lets admins in silently, and a removed member's in-flight statement can commit. Both are fixed by the role migration (#321); severity medium; prerequisite: staff or admin account.
- Direct table writes on courts and prices have no audit (D6).
- `club_payouts` has a duplicate policy (S5).

## §25 Workers

| Worker | Resilience shown |
|---|---|
| Booking confirmation recovery (0123) | bounded batch; skip-locked; per-booking back-off; missed recorded; worker down or delayed; duplicates; burst (`immediate.sh`) |
| Notice delivery (0119/0121) | retry and escalation; per-row failure never blocks others (`notifications/retry.sh`) |
| Deletion retry | `m86/worker_check.sh`; heartbeat |
| Push (0124) | sender off; `push.sh` |
| Payment reconciliation | `reconciliation.sh`; backlog alert (`refund_backlog.sh`) |
| Photo cleanup | `photo_races.sh` |

**Thresholds** (proposal):
- worker heartbeat older than 30 min;
- `owed_now > 0` for 15 min;
- `notice` waiting longer than 30 min (`WAIT_ALERT_MINUTES`);
- refund backlog older than 48 h.

## §26 Monitoring

**Exists:**
- `/api/health` and `/api/health/m1`;
- `booking_confirmation_health`;
- `payment_reconciliation_health`, `payment_refund_backlog`;
- the admin monitoring page;
- Sentry rules prepared (`docs/release`).

**Incident triage (plain words):**
1. Bookings failing (players see errors): **now**.
2. Payments mismatch or refunds overdue: **today**.
3. Confirmations or push delayed: within hours. Bookings stay correct; recovery catches up.
4. Photo screening down: uploads are refused safely, so it can wait.

## §27 Backup and DR

- `.github/workflows/db-backup.yml`: staging and live, started by hand on `main`, with a passphrase.
- **A restore has not been verified by me on any remote environment.**
- Local rehearsals: migration undo for 0123, 0124 and 0127, and M1 forward-fix.
- **Proposed RPO 24 h** (daily backup; Supabase point-in-time recovery would reduce it, plan-dependent) **and RTO 4 h**.
- **Compromised staff account:** remove the member (immediate, logged, #321), then the owner reviews the access log.

## §28 Cost (estimates, not guarantees)

**Assumptions:** 40 bookings/day/club, 3 app opens per booking, the Courts list loaded 10×/day/active player.

| Clubs | DB load driver | Before #327 (Courts list egress/day) | After #327 |
|---|---|---|---|
| 5 | negligible | ~0.2 GB | ~2 MB |
| 25 | low | ~4.5 GB | ~55 MB |
| 100 | moderate | ~74 GB | ~0.45 GB |
| 500 | high | ~1.9 TB (infeasible) | ~2.2 GB |

**What grows faster than the business:**
- the full-slot Courts list, quadratic in clubs × players (fixed by #327);
- per-tile pricing (fixed by #327);
- Vision photo screening, per upload (capped by quota);
- push sends, per event.

**Safeguards that exist:** booking caps (`max_upcoming_bookings`), photo daily capacity, and bounded worker batches.

**Missing:** a request-rate limit at the edge (Vercel/Supabase, plan-dependent; needs Paul).

## §29 Launch pack (outline; every sensitive step is a separate approval gate)

1. Release inventory = this register.
2. Migration order: 0123–0126 (+0127 if approved) → later releases in the order above.
3. Environment and external configuration: `docs/release`, `CONFIGURATION.md`.
4. Flag defaults: `NATIVE_PAYMENTS` off, push off, photo uploads paused.
5. Deployment sequence: migrations before the website (0127). Smoke tests: `/api/health`, desk booking, player booking, cancel.
6. Rollback: undo files plus `0126_forward_fix.md`.
7. Pilot onboarding: §20.
8. Daily operations: the drawer close (if RM0 = yes), the health page.
9. Incidents: §26.
10. Known limitations: multi-club menu, no phone search, payments off.
11. Go/no-go: candidate approved; staging applied with postchecks green; device acceptance passed; owner decisions recorded.

## §30 Paul's workload: automation candidates (read-only, no authority added)

1. One `release-status` script: PR heads, CI state, migration level of staging (read-only), and pending decisions, as one report.
2. A readiness check per club before publishing (`club_readiness` exists; add a CLI).
3. Device-checklist generator from the candidate's change list.
4. A weekly money reconciliation report (#335 report + `payment_reconciliation_health`).
5. A guided onboarding form (§20) instead of SQL by an admin.
