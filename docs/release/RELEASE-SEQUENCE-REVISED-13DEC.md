# 0.9.0 release sequence, corrected (13 Dec, Main)

**Correction.** The earlier sequence put the scope freeze before two decisions that change code: the lost-response
mechanism and the approved visual changes. Both now come **before** the freeze. Nothing in this document is authorized
by it; every operational step is a separate act of Paul's.

## Sequence

| # | Step | Who | Depends on | Changes code? | Est. effort |
|---|---|---|---|---|---|
| 1 | Backend security convergence: #461 (`879f8ae5`, my_clubs bar, coach C-1–C-3) reviewed; Aux confirms its my_clubs journey 10/10 and the native coach screen | Main, Aux, reviewer | — | backend (done) | 0.5 day review |
| 2 | **Lost-response mechanism**: the new one in the candidate only if proven staging-only and synthetic-only; the old one removed (decision accepted 13 Dec) | Aux (app), Main (checks) | 1 | app | 0.5–1 day |
| 3 | **Visual direction**: Paul approves real screenshots (current vs A/B on the canvas, MATCHi references he supplies); then the approved token-level changes (hairlines, weights, radii, nested cards, Home brand block, sports icons) on website and app, one shared design system | Paul, then Main + Aux | 1 | web + app | approval: Paul; build ~4 days (assessment table: 0.5 + 0.5 + 1 + 0.5 + 1.5) |
| 4 | Final backend + mobile candidate: one backend commit (manifest, fingerprint), Aux re-attests on it | Main, Aux | 2, 3 | — | 1 day |
| 5 | Final CI on the candidate (all jobs; stage-compat failure only by design) | CI | 4 | — | hours |
| 6 | **Scope freeze** (candidate commit named) | Paul | 5 | — | — |
| 7 | Protected backup configuration (screenshot, rulesets, environment branches; `BACKUP-READINESS-FINAL-13DEC.md` §2) | Paul | — (any time before 8) | settings | 0.5 day |
| 8 | Authorized staging backup, verified | Paul (run + approval) | 7 | — | 1 hour |
| 9 | Staging migrations 0136–0149, **one at a time**, each pinned to the reviewed promotion commit (`expected_sha`), preflight and postcheck | Paul (each run), Main (reads results) | 6, 8 | — | 1 day |
| 10 | Staging website deploy of the frozen commit | Paul | 9 | — | 0.5 day |
| 11 | Device fixture loading (`dfx-090-club.1`) | Paul | 9 | — | 0.5 day |
| 12 | Native staging builds (Android, iOS) of the frozen app | Paul (EAS) | 6, 9 | — | 1 day incl. queues |
| 13 | Physical acceptance on phones (acceptance matrix; push/badge qualification; coach scenario) | Paul, Aux, Main | 10–12 | fixes only if a defect is found (then back to 4) | 2 days |
| 14 | Production readiness: fresh live backup (< 12 h), live migration groups 1–7 with their decisions (L1, S1), production website, store builds and review | Paul | 13 | — | 3–5 days + store review (Apple 1–3 days) |

## Realistic schedule (replaces the 14 Dec freeze / 18 Dec pilot targets)

| | With the visual refinement in 0.9.0 | Without it (visual in 0.9.1) |
|---|---|---|
| Visual approval by Paul | Tue 15 Dec | — |
| Freeze (step 6) | **Fri 18 Dec** at the earliest | **Tue 15 Dec** at the earliest |
| Staging promoted, website, fixtures, builds (7–12) | 19–21 Dec | 16–17 Dec |
| Physical acceptance (13) | 21–23 Dec | 17–19 Dec |
| Production ready (14) | ~28–30 Dec | ~22–23 Dec |
| Controlled pilot | **~30 Dec to early January** | **~23 Dec** |

The holiday period (24–26 Dec, 31 Dec–1 Jan) makes the left column likely to slip into January. Each date assumes no
defect sends the candidate back to step 4.

## Next individually authorized operational step

The repository-secrets screenshot (`docs/ops/REPO-SECRETS-SCREENSHOT-090.md` on #453): read only, names and dates, no
setting changed. It is needed before step 7 and does not depend on the freeze.
