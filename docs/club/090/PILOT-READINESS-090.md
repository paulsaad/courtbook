# 0.9.0 production pilot — readiness register (Main side; campaign III, WS25). Nothing here is executed.

**Target:** controlled production pilot on 18 December, subject to every gate below.

**Native side:** Aux keeps its register in `docs/native/READINESS-AND-DECISIONS-090.md` on #401 (identity, signing, store, OTA, device acceptance). This register covers the database, the website and the release sequence.

**Status words:** ready · open (work remains) · blocked (waits on something named).

| Area | Status | Evidence | What is left | Paul's authorization |
|---|---|---|---|---|
| Production database identity | ready (0.8.0) | staging-db workflow refuses a wrong marker or host; read-only preflight R2 (#386); `F-RO1` | the production run of the same checks | yes: each production workflow run |
| 0.8.0 on staging (S1, fixtures, sign-off) | open | runbook + checklist (`docs/release/OPERATOR-*-080*`) | runbook steps 0–15 | yes: #393, #419 merges; S1 phrase; fixture phrases |
| 0.9.0 migrations (0140–0153, 0144 last) | open | `MIGRATION-SEQUENCE-090.md`; every intermediate stage checked against the 0.8.0 and 0.9.0 clients | independent review; move the drafts into `supabase/migrations` (not authorized) | yes: each stage on staging, then production |
| Booking safety | ready | exclusion constraint; contention 91/91; core suite with all drafts; `court_rebooked` (WS11) | — | — |
| Financial integrity | ready (local) | conservation (randomized, multiple seeds, planted defects caught), `money_examples` (hand-calculated) 25/25, `money_races`, `payment_idem`, `desk_history` | review of the admin money restriction | — |
| Club isolation | ready (local) | `access_matrix` 560/560, `adversarial_inputs` 30/30, customer and history reads answer `not_found` outside the club | — | — |
| Owner assignment | ready (code) | 0150 + 0153 (`first_owner` 29/29, `onboarding` N5/N5b) | assign the real owners, one per club, with reasons | **yes**: each owner |
| Initial club onboarding | ready (code) | 0153 + website; `onboarding` 24/24, portal journeys | onboard the first club (`ONBOARDING-FIRST-LEBANESE-CLUB.md`) | **yes**: approval and publication of each club |
| Authentication | ready (0.8.0) | candidate 9 suites; device B1 | — | — |
| Profile photos | ready (0.8.0) | photo suites | — | — |
| Account deletion | ready (0.8.0); 0.9.0 customers fixed | deletion suites; `customers` C21 (a closed account is not a customer) | — | — |
| Monitoring | open | 0.8.0 health checks and deletion monitoring; website errors not reported to a service | decide the live error reporting (Aux: Sentry is staging only) | yes: the decision |
| Backup | open | #411 (floor check), restore comparison scripts | WS21/WS22 not completed in campaign III (see the report) | yes: each staging or production backup run |
| Verified recovery | open | local restore rehearsals from earlier campaigns | 0.9.0 restore rehearsal (WS22) | — |
| Website deployment | blocked | stage-compat: the 0.9.0 website (`769ba38e`) is 0/0/0 at s7 and s8, missing functions before s7 | migrations applied and recorded first | **yes**: deployment |
| Native release compatibility | blocked | stage-compat: Aux's app `a048fabb` is 0/0/0 from s6 on (it already calls 0151 and 0152) | EAS build after the stage is recorded | **yes**: EAS build, store submission |
| Online payments | ready (off) | `payment_mode` = `at_desk` for real clubs; no provider configured; Whish hosts `[]`; build and OTA guards refuse `NATIVE_PAYMENTS` | — | yes: never without a separate decision |
| Push notifications | ready (off) | server `push_delivery` off: registration refused (`push_off.sh` 30/30); the build guard blocks `EXPO_PUBLIC_PUSH` | — | yes: never without a separate decision |
| App-store distribution | external | Apple and Google accounts and reviews; store texts for club mode (Aux §B) | review times are outside our control | yes: submission |

## Every authorization Paul will be asked for, in order

1. Merges of #393 and #419 (0.8.0 records).
2. S1 on staging (phrase).
3. Fixture load, retire and remove on staging (phrases).
4. 0.8.0 staging sign-off.
5. Answers to the five pilot decisions (`PILOT-DECISIONS-090.md`).
6. Scope freeze of the proposed candidate.
7. Each 0.9.0 migration stage on staging, then on production (one approval per stage).
8. Each first owner (reason per club).
9. Approval and publication of each pilot club.
10. Website deployment.
11. EAS build and store submission (Aux).
12. The live error-reporting decision.
