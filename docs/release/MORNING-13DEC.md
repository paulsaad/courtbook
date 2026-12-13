# MatchSlot — morning document, 13 Dec (Main, after the overnight closure work)

**First objective today: settle the fixture census (two read-only queries) and accept one final release tree.**
14 Dec (scope freeze) and 18 Dec (pilot) are planning targets only. Nothing was merged, frozen, promoted, deployed,
loaded, activated or changed in any setting overnight.

## 1. Where everything stands

| Item | Exact reference | State |
|---|---|---|
| Final backend (reviewed) | #441 `6c1b7da5ecd16070fe664cd9948bf312e9d29806` · drafts as at `b65541aa` · `local_build` `bf891d4ddf74de03feca33454adcbdbd` | unchanged; preserved |
| Integration (backend + int + promotion tooling) | #455 `54a64f81d674e06026412987303c61492e99a9a5` | preserved; CI green except by-design stage-compat |
| Overnight work (on top of #455) | #457 `prep/090-overnight` (tests, tooling, docs only; no draft or migration touched) | **DO NOT MERGE** draft PR; CI at `b2e9b25d`: **all green** (browser-journeys incl. the Saturday target, database-regression) except the by-design website stage-compat (60 missing at 0135, 0 regressions) |
| Mobile candidate (Aux) | #454 p8 `6855d76c` (proposal head `6dfc206d`; attested `bf891d4d`, 82 of 83 operations) | Aux's; uses the old price journey (fails on Beirut Sundays) |
| Backup | #453 `ops/backup-daily-prep` `fb575f55` (on `953e4f02`) | schedule still commented out; nothing active |
| Others | #450 `a7b409b8`, #451 `adbb8f4e`, #453 base `953e4f02` | preserved |
| int / staging | `int/pilot-26nov-staging` `e7209cba`; staging DB **0135** (127 applied, nothing pending), doors closed, push off | run #359 |
| 0.8.0 phones | Android build 3, iPhone build 4, both with the Code Update from #448 `31002d48` (OTA #68, run 49024764595) | (you) |
| Schema fingerprints | 0135: `f0eef8cd610598d938bb738f6dc5f11b`; 0149: `bf891d4ddf74de03feca33454adcbdbd` | manifest |
| Native fingerprints (p8) | live `3b4eb563`, staging `ec72cce4` | Aux |

## 2. What the night found (decisions for you are in bold)

1. **Census (WS1): explained, not fully proven.** The 17 vanished push marks were, on all evidence, test marks from the
   11 Dec verify run, deleted by the normal 1-day cleanup that runs every 15 min; the remove's own in-transaction check
   proves it deleted nothing real. Reproduced locally. Two read-only queries close it (§4 step 1).
2. **N1:** decision sentence ready: *0.9.0 keeps 0136–0149; the parked restrict stays parked, outside every
   promotion, and gets the next free number only if you later decide to apply it.* Verified: no duplicate, no applied
   migration changed, ledger consistent. The restrict is not needed for the pilot.
3. **Saturday journey (WS3): fixed in the test only and qualified 20 of 20.** $20 stays $20; Saturdays still tested.
   Every branch except #457 still fails CI on Beirut Sundays until it takes the same file.
4. **F-R1 — a security gap: a club member whose account closure has started keeps club powers for up to about 1 h 15 min**
   (customer phones, money, payments, drawers, invitations). A six-function correction is ready and proven on a copy;
   **you decide whether it goes into the final backend** (it changes draft 0140/0153 and so the manifest; Aux must
   re-attest). Trial with it folded in: 52 of 54 suites, core 407/0, privileges PASS, closing accounts refused on all
   59 paths (the 2 failures are the trial's own method). Recommendation: **yes, before the freeze.**
5. **R-2: should a platform-suspended account keep club powers?** Today yes. Recommendation: no (money and
   customer data).
6. **F-A1: admins read full customer phone lists without a record.** Recommendation: record and mask for
   non-members.
7. **G-17a: after an outage over 2 h, walk-ins played meanwhile cannot be entered.** Decide: allow late entry until
   the club day ends, or accept paper.
8. **Backups: the repository is public**, so kept backups are downloadable as encrypted files; **which branches can reach
   the backup and staging secrets is unknown** (the settings are not readable from here). Three screenshots from you
   settle it.
9. Promotion mechanism held against 13 new attacks (55 of 55). One limit stated: a file and its manifest changed
   together on a branch would pass the byte check — **approve only the run whose commit is the one listed here.**
10. Lost-response tests for 0.9.0 can be made deterministic with a staging-only switch in the app — **a new test
    mechanism; needs your approval** (Aux would build it).

## 3. One recommended integration sequence

1. You accept or change N1, F-R1, R-2, F-A1, G-17a (§2).
2. If F-R1 (and R-2/F-A1) accepted: Main folds them into the drafts on the #441 line → new draft hashes, manifest,
   `local_build`; full matrix + core suite; CI. Otherwise skip.
3. Main brings #457's test fix and tooling onto that line (it already sits on #455).
4. Aux takes `price_acceptance.mjs` blob `33338cc6` byte for byte and integrates the final backend into the next
   candidate; re-attests.
5. Trial merge already done tonight: #455 + p8 merge with **one** conflict (`m1_0126_verify_cases.sh`, take #455's
   version); every other file equals one side; nothing reverted. Repeat on the final heads; CI.
   #450 (staging-only fixture sign-in) merges into that trial without conflict. #451 (0.8.0 website: no online payment
   offered while off) has one conflict, `src/app/club/[slug]/page.tsx`, where the 0.9.0 side already applies the same
   rule (`onlinePaymentOff`): take the 0.9.0 side, then CI. Both stay **not for merge without your authorization**;
   #451 matters only if the 0.8.0 website is redeployed before 0.9.0.
6. You freeze that one tree (scope freeze). Only then: the promotion PR (`promote_090.sh promote`, `verify`), CI, merge.
No candidate is cut for documentation only.

## 4. Morning checklist (in order; each line says who and what you should see)

| # | Who | What | You should see | Stop if |
|---|---|---|---|---|
| 1 | **you** | Supabase → staging project → SQL editor: `select last_run_at, last_counts -> 'pushRetention' from deletion_worker;` | `last_run_at` within ~30 min; a map with `events` | `last_run_at` older than 1 h (schedule stopped) |
| 2 | **you** | same editor: `select count(*) filter (where at < now() - interval '1 day 30 minutes') as overdue, count(*) as total from push_events;` | `overdue` = 0 | `overdue` > 0 |
| 3 | you (optional, before ~19:00 UTC today) | Supabase → Logs → API gateway, search `push_maintenance`, 12 Dec 18:30–20:00 UTC | one call about every 15 min | — |
| 4 | **you** | GitHub → Settings → Environments: screenshots of `staging-backup`, `live-backup`, `staging-db` (reviewers, deployment branches, secret names) | — | — |
| 5 | **you** | decisions §2: N1, F-R1, R-2, F-A1, G-17a, lost-response switch | — | — |
| 6 | Main | after 5: fold accepted corrections into the drafts, full matrix, CI | all green | any red |
| 7 | Aux | final candidate on the final backend; re-attest; the journey file | attested; CI green except by-design stage-compat | — |
| 8 | **you** | accept one final release tree (the commit Main and Aux both name) | — | the two names differ |
| 9 | you + Aux | 0.8.0 open items (date rollover at midnight, price change, screen readers) with your own staging account | — | — |

Parallel: 1–4 now; Aux's work (7) can start on the unchanged backend while 6 runs, then rebase. Sequential: 6 → 7 →
8 → promotion.

## 5. Later operations (none authorized yet; each needs your explicit go)

| Operation | Preconditions | Branch / commit | Workflow | Expected | Stop | Recovery | Evidence to send |
|---|---|---|---|---|---|---|---|
| Promotion PR merge | frozen tree; CI green; `promote_090.sh verify` | the promotion PR | — | int at the promotion commit | any red check | revert the PR (nothing applied yet) | the merge commit |
| Fresh staging backup | promotion merged | `db-backup-staging` (after protection, §2.8) | `db-backup` staging, keep ticked | restore verified, file kept | anything not verified | — | run id + sha256 |
| `check` before 0136 | backup kept | int | staging-db `check` | nothing pending except 0136–0149; schema list unchanged; fixtures none | any unexpected object | — | run id |
| 0136 … 0149, one per run | previous postcheck OK | int at the promotion commit (**approve only that commit**) | staging-db `apply`, `migrations` = one number, its phrase `apply <n> <name> on staging` | preflight OK, applied, postcheck OK | any STOP; a lost answer (run `check`, report) | forward fix (PROMOTION-SEQUENCE §5) | each run id |
| Website B to staging | 0149 postcheck OK | `staging-web` = reviewed commit | Vercel | build from that commit | build skipped or failed | staging-web back to A | your smoke on staging |
| 0.9.0 staging builds | website B up | Aux's candidate | mobile-build | builds | guard refuses | — | build numbers |
| dfx-090 fixtures | 0149 recorded (enforced) | int | staging-db `club_fixture_090_load` | 40 verify checks | any refusal | `recover` / `retire` | census v2 before/after |
| Live backup (pre-pilot gate B3) | WS8 settings done | `main` | `db-backup` live, approved | restore verified, kept | not verified | — | run id + sha256 |
| Push activation | §WS15 order; backlog count read | — | — | — | — | remove `PUSH_ENABLED` | — |

Pre-pilot gates still open: live backup (none since 20 Nov), legal pages approved before any store submission
(the app's release gate enforces it), live-db workflow extended past 0112 (register D), push stays off.

## 6. Documents

Census: `docs/release/device-fixtures/census-v2/WS1-CENSUS-DISCREPANCY.md` · N1: `docs/club/090/N1-DECISION-090.md` ·
Revocation/admin: `docs/club/090/REVOCATION-AND-ADMIN-PRIVACY-090.md` · WS6, WS12–17:
`docs/club/090/OVERNIGHT-QUALIFICATION-13DEC.md` · 0.8.0 register: `docs/release/080-ACCEPTANCE-REGISTER-13DEC.md` ·
Backups (on #453): `docs/ops/BACKUP-SECURITY-AND-GATE-090.md` · Register: `docs/club/090/RELEASE-REGISTER-090.md`.
