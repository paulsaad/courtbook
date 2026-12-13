# 0.9.0 release sequence (13 Dec evening, Main; supersedes the afternoon version)

Visual refinement is **in 0.9.0** (Paul, 13 Dec). Every code-affecting decision comes before the one scope freeze; no
candidate is cut before then. Nothing here is authorized by this document.

| # | Step | Owner | Depends on | State 13 Dec evening | Remaining effort |
|---|---|---|---|---|---|
| 1 | Final security corrections | Main | — | #461 (`a8a690c7`) + retired clubs `club/090-c8`; local_build `ae0d9b04…`; matrix 57/57, controls 71/71, core 407, promotion 59/59, live path 97/97 | review of c8 (hours) |
| 2 | Independent lost-response review | Main | Aux's revision | **done on `2881a8ee`** (`docs/release/ws7/LOST-RESPONSE-REVIEW-090.md`): accepted while the four files keep their blobs | re-review only if Aux changes them |
| 3 | Aux backend re-attestation | Aux | 1 | done on #461 (`7fe3137f`, revocation 11/11, coach CB-1..4); **to redo on c8** (`ae0d9b04`) | ~½ day (Aux) |
| 4 | Direction A+ screenshot approval | **Paul** (with ChatGPT) | — | PDF + ZIP delivered | Paul |
| 5 | Approved visual implementation | Main (website), Aux (app), one specification | 4 | not started (not authorized) | ~4 days each, in parallel |
| 6 | Existing feature completion | Main, Aux, Paul | decisions | photo, logos in the app, push sender schedule (plan decision), map key | 1–3 days, decision-dependent |
| 7 | Final backend/mobile convergence | Main, Aux | 3, 5, 6 | — | 1 day |
| 8 | Full CI and regression qualification | Main, Aux | 7 | — | ½–1 day |
| 9 | Independent review | ChatGPT / Paul | 8 | — | 1 day |
| 10 | **Scope freeze** | **Paul** | 9 | — | — |
| 11 | Protected backup configuration | **Paul** | — (any time) | screenshot instruction ready; gate kept | ½ day |
| 12 | Authorized staging backup | **Paul** | 11 | — | 1 h |
| 13 | Staging migrations 0136–0149, one at a time | **Paul** runs, Main checks | 10, 12 | rehearsed (59/59, Z1) | 1 day |
| 14 | Staging website deployment | **Paul** | 13 | — | ½ day |
| 15 | Fixture loading | **Paul** | 13 | — | ½ day |
| 16 | Native staging builds | **Paul** (EAS) | 10, 13 | — | 1 day |
| 17 | Physical device acceptance (incl. push and badges if activated) | Paul, Aux, Main | 14–16 | — | 2–3 days |
| 18 | Production readiness (live backup, live migrations in groups, production website, store builds) | **Paul** | 17 | — | 3–5 days + store review |
| 19 | Pilot authorization | **Paul** | 18 | — | — |

## Realistic schedule (working days; holidays 24–26 Dec and 31 Dec–1 Jan excluded)

| Milestone | Earliest | Condition |
|---|---|---|
| Visual approval (4) | Tue 15 Dec | Paul's review of the PDF |
| Visual implemented, feature decisions closed (5, 6) | Mon 21 Dec | 4 days after approval, both platforms in parallel |
| Convergence, CI, review (7–9) | Wed 23 Dec | no defect found |
| **Scope freeze (10)** | **Wed 23 Dec** | not 18 Dec: the visual work alone takes the week |
| Staging promoted, deployed, fixtures, builds (11–16) | Mon 28 Dec | backups configured before |
| Physical acceptance (17) | Wed 30 Dec | two to three phone sessions |
| Production ready (18) | ~Tue 5 Jan | live backup, live groups 1–7, store review |
| Pilot (19) | **~early-to-mid January** | Paul's authorization |

18 December is no longer a freeze date. Any defect found in 8, 9 or 17 returns to 7 without a new candidate cut before
the freeze.

## Next individually authorized operational step

The repository-secrets screenshot (`docs/ops/REPO-SECRETS-SCREENSHOT-090.md` on #453): read only, names and dates.
