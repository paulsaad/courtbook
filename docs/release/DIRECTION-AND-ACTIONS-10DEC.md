# 0.8.0 product direction (as prepared) and the minimal operational action list (qualification §6, §9, 10 Dec)

## §6. Product direction: what the code does, pending Paul's approval

| Reviewer recommendation | State in the integration (`int/080-q`) | Evidence |
|---|---|---|
| Free pilot; players pay at the club; MatchSlot fee zero | Every real club is `at_desk`: fee 0, nothing online, no payment row. A real club cannot leave the desk for online payments while the legacy door is open (0133), nor without a configured provider (0105) | `free_pilot_matrix.sh` FP1–FP2, FP7–FP9; `live_expand.sh` A1–A2, A5 |
| Whish remains disabled | No provider is configured anywhere. `getProvider` refuses Whish without its charge-level coverage, and `start_payment_attempt` refuses a real club with the simulated provider. No credential exists | `coverage.test.ts`; FP4a |
| Unknown same-payment attempts stay blocked until authoritative resolution | 0132 rule S: a payment with an unresolved attempt (starting, open, or CourtBook's own timeout) starts no other attempt, at any age. The website and app answer `payment_in_progress`, never a final state (review #357 C) | `d1_window.sh`; `review357.mjs` C1–C2; `payRoutes.test.ts` |
| Other online payments may become available after 24 h, with an administrator alert and continued reconciliation | 0132 rule P: after 24 h on the database clock the player may pay for **another** booking. **Prepared 10 Dec:** the reconciliation run reports `overdue_attempts` at 24 h (was 48), which the sweep reports to the administrators. The attempt keeps being asked about until the provider answers. Refunds owed back keep their 48 h alert | `reconcile.test.ts` "D1 (c)"; `gateway.mjs` G3 |
| Ordinary profile images are allowed (animals, logos, cars, sports), under the moderation policy | Approved earlier. `MODERATION.md` (the retired 0111 pre-approval rules, which declined animals and logos) is now marked superseded, and `POLICY-COVERAGE.md` and the moderator guide are current. Uploads stay paused | `READINESS-9DEC.md` R8 |
| Club roles and reception accounting separate from 0.8.0 | `proto/club-roles` and `club/reception-reporting` (#366) stay separate. Nothing of them is in `int/080-q` | the branch list |

## §9. Remaining operational decisions: the minimal action list

| # | Topic | Who | Action | When | Done when |
|---|---|---|---|---|---|
| O1 | Legacy restriction observation (R2) | Paul | After S1 on staging, watch for one week: Sentry `update_required` from 0.7.x builds, and any website report. Then decide 0136 for staging | after S1 | a week with no unexpected caller |
| O2 | Administrator emergency intervention (E) | Paul | Choose: (a) E1–E9 with the roles migration (recommended), or (b) until then, record by hand each admin desk change other than cancellations, which are already recorded | before the first real club's staff accounts | the choice is written down |
| O3 | Pilot club reception money (RM0) | Paul, with the club | One question to the club: will it record payments in MatchSlot? If no, nothing is built. If yes, RM1–RM10 come back as their own campaign, separate from 0.8.0 | before the club's go-live | the club's answer |
| O4 | Worker scheduling (W1) | Paul | Push: none needed while delivery is off. At push activation: check that the Vercel plan allows a one-minute schedule, otherwise use Supabase `pg_cron` + `pg_net`. Payments sweep: none needed while no provider is configured | at push or payment activation | the plan is checked |
| O5 | Google Cloud verification (G-1, G-2, R1–R7) | Paul | (1) Decide the staging photo project. (2) Lower Vision quotas in each project. (3) Deploy the cut-off in dry run (#364), synthetic tests, then arm. (4) Narrow federation per `GCP-ISOLATION-10DEC.md`. (5) The read-only verification of §"Verification". Uploads stay paused until all are done | before photo uploads | the checklist rows are ticked |

Nothing in this list is development work for 0.8.0.
