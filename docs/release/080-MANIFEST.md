# 0.8.0 integrated candidate: migration manifest and staging release procedure (Main, 7 Dec; §12, §32, §33)

**Prepared only. Nothing here has been applied, deployed or published.** Each numbered step needs its own
authorization from Paul (his phrase in the workflow, or his "go" for a deploy). Production is out of scope.

Candidate branch `cand/080` (draft PR #313 or the next number; see the PR). It combines:
- #299, 0123 (booking confirmations);
- #307, 0124 (push infrastructure and sender, inert);
- #310 (website read rules);
- #311 (D9 admin);
- #294, M1 (0125 expand, 0126 restrict).

M1 keeps its own review (Paul, 6 Dec): it joins the candidate here only for the integrated regression. It is released in
its own stages E, S, R (plan §8.1).

## 1. Migrations (in this order; staging is at 0122, live at 0093)
| # | File | Undo | Preflight | Postcheck | Workflow phrase (staging-db.yml) |
|---|---|---|---|---|---|
| 0123 | `0123_booking_confirmations.sql` | `rollback/0123_down.sql` | `live/confirmations_0123_preflight.sql` | `…_postcheck.sql` | `apply 0123 booking confirmations on staging` |
| 0124 | `0124_push_infrastructure.sql` | `rollback/0124_down.sql` (refuses if a device was seen in the last day; keeps the role) | `live/push_0124_preflight.sql` | `…_postcheck.sql` | `apply 0124 push infrastructure on staging` |
| 0125 | `0125_m1_expand.sql` | `rollback/0125_down.sql` (**only while the switch is not deployed**) | `live/m1_0125_preflight.sql` | `…_postcheck.sql` | `apply 0125 m1 expand on staging` |
| 0126 | `0126_m1_restrict.sql` | none: forward-only (plan §8.1 R) | `live/m1_0126_preflight.sql` (includes the served-website check) | `…_postcheck.sql` | `apply 0126 m1 restrict on staging` |

The workflow enforces the order `… 0122 0123 0124 0125 0126`: no step can be skipped or run after a later one.

**Content hashes (sha256) at the candidate head.** Paul and the workflow compare these before applying. A different
hash means a different file: stop.

| File | sha256 |
|---|---|
| `supabase/migrations/0123_booking_confirmations.sql` | `31ad51c0a647d6efab9d64274d6baf94c240306d136ed4bffa708c1d42f90636` |
| `supabase/migrations/0124_push_infrastructure.sql` | `255ea3798ecfe4dfee649dfb56233e18b3b9b9cd9ad01c9daf8486dae434f3fd` |
| `supabase/migrations/0125_m1_expand.sql` | `364c0798c5d3cd9bd90337af3d3b12a28ed624f70df5c6d2bb9fcd1620dbdfce` |
| `supabase/migrations/0126_m1_restrict.sql` | `fa973f52861563b1d41966c1b97ad07caa1eb72fc012e850659b85cd950173d6` |
| `supabase/rollback/0123_down.sql` | `98f38bf7e3b033252800a3501d47d85894b64f0b12abf39021e77c85c4cfff5e` |
| `supabase/rollback/0124_down.sql` | `d44450c47cfc9c952e954b9b796280bf11a80ec157a4ddcb06e027906ccd177a` |
| `supabase/rollback/0125_down.sql` | `a32cc7a158dd64f0e06effc4d37864a470fd403707f2125adb3033f98b0d37fa` |
| `supabase/live/confirmations_0123_postcheck.sql` | `398de7ccd334baebfe186aa7a933601c01955300ff497dab175440b98659fe2a` |
| `supabase/live/confirmations_0123_preflight.sql` | `ba06d0a2f6f36a9574a3f65f4d3e539c252864b4f3c088007903f8d0bb412ccd` |
| `supabase/live/push_0124_postcheck.sql` | `ae14bd11836598279cbcf9d90e7c5d599f31b164818bc7e3f654f0672c0aed5e` |
| `supabase/live/push_0124_preflight.sql` | `e871c6bb3aeb4928836a3033ca5f31f8d3c7f4d0a39f53c398a6950a0ccc03a1` |
| `supabase/live/m1_0125_postcheck.sql` | `7c321e826d9ab2cbe359ed5ffd7afa2a01c40bdeb29770ba6be24b74dc97321d` |
| `supabase/live/m1_0125_preflight.sql` | `d1e6b21fcf6ef04d2a2f23389c9aa9bd4b67f2b18975b5870739250461d49f9d` |
| `supabase/live/m1_0126_postcheck.sql` | `86e87ba90ea02c6e899155379554c438fd295c9be0d3e1a924c2ef326a57eba5` |
| `supabase/live/m1_0126_preflight.sql` | `ea25cf79a7575b6ed5296ea09627d13b3c8cc050d16e10090281b9f5219a71f6` |
| `supabase/live/m1_0126_probes.sql` | `e788cd3331549f297374009697f14ff604cbf3ea71f1fbabfd1f181d3f588b70` |

## 2. Staging release procedure (each step separately authorized)
| Step | What | Who | Gate to pass before the next step | Undo |
|---|---|---|---|---|
| 0 | Backup verified (`db-backup.yml`), restore rehearsal current | Paul runs, Main checks | backup listed, restore test of the day green | — |
| 1 | **0123** apply | Paul's phrase, Main watches | postcheck all OK; `booking_confirmation_health` owed 0 | `0123_down.sql` |
| 2 | **0124** apply | Paul's phrase | postcheck Q1–Q8 OK; `push_sender` has exactly 7 functions; sender **not** scheduled, `PUSH_ENABLED` unset | `0124_down.sql` |
| 3 | **0125** (M1 expand) apply | Paul's phrase | postcheck OK; stage-compat of the **deployed** staging website at 0125 = 0 regressions | `0125_down.sql` (only before step 4) |
| 4 | **Website deploy** of the candidate (M1 switch, read rules, D9, the inert sender) | Paul's "go" | tree evidence T1–T6; `deployed_accept` with the candidate commit; `/api/health/m1` answers `switched`; Paul's visual check of D9 | redeploy the previous website (0125 stays) |
| 5 | **0126** (M1 restrict) apply | Paul's phrase | the preflight re-checks that the served website answers `switched` 3 times from one deployment; postcheck OK; staff calendar and admin fault lookup on staging | **none** (forward-only): a defect is fixed forward |
| 6 | App 0.8.0 (Aux) | Paul | Aux's native procedure; device acceptance (plan §10) | Aux's rollback |
| 7 | Push activation (credential, `EXPO_ACCESS_TOKEN`, `PUSH_ENABLED`, schedule) | Paul | only after 6; one test device first | unset `PUSH_ENABLED` |

**Stop conditions at every step:**
- any preflight row not OK;
- any postcheck row not OK;
- a hash mismatch;
- CI not green at the exact commit;
- the website serving staging is not the commit expected.

Stop, record, and ask. Never "try again with a change".

## 3. Evidence for this candidate
Recorded in the candidate PR and in Main's 7 Dec morning handover (section C):
- the full CI suite list run sequentially on a fresh `courtbook_test`;
- vitest and `tsc`;
- the Chrome journeys with their controls.
