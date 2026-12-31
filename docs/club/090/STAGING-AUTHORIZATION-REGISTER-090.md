# 0.9.0 staging authorization register (Campaign IV, WS30)

Each row is one act. None is authorized by this document. Proceed through a row only when every earlier row it names
shows the expected output, and stop at the first difference.
- **Branches:** heads as of the Campaign IV report (comment on #439), read again before each step.
- **Phrases:** typed exactly, where a workflow asks for one.

Legend for "Writes":
- **no**: read-only.
- **yes**: changes staging.
- **repo**: changes a branch (a merge).

## A. Repository (before anything touches staging)

| # | Operation | Branch / commit | Environment | Preceding evidence | Authorization | Expected output | Failure and recovery boundary | Proceed? |
|---|---|---|---|---|---|---|---|---|
| A1 | Review and merge #438 (cleanup checked and deleted in one transaction) into `int/pilot-26nov-staging` | `test/080-web-accept-c4` head | GitHub | #438 CI green; local 37/37 + 12/12, control caught; 12 failures on `7eddb991`'s script | Paul: protected merge | int contains the successor; CI green on int | A red CI on int → revert the merge commit; nothing on staging changed | after review |
| A2 | Merge #419 (record: staging at 0135) | `f0adde84` | GitHub | DEVICE-SEQUENCE-080-C4.md step 0 | Paul | `deployed-stages.txt` says 0135 | revert; record only | yes, before B1 |
| A3 | Review #439 (Campaign IV) and fold it into #435's branch `club/090-decisions` | #439 head | GitHub | Campaign IV qualification report (#439 comment); matrix at the exact head | Paul (review), then Main merges into the draft branch | #435 head = #439 head; drafts' sha256 = `backend-manifest-090.json` | revert the fold; `914ff1b5` stays reachable (tag recommended: `pre-c4-914ff1b5`) | after review |
| A4 | **Scope freeze (14 Dec)** | #435 head after A3 | — | SCOPE-FREEZE-PROPOSAL-090.md; open decisions D-1, E-1, E-2, P-1, P-2 answered or deferred in writing | Paul | the frozen list written into the register | none (a decision) | Paul |
| A5 | Promotion PR: the 14 drafts become `supabase/migrations/0136…0149` exactly as the manifest says (moved, not edited) | new branch from #435 head | GitHub | `attest.py verify` PASS; `migration_interrupt.sh` PASS | Paul: review of the PR | `attest.py` on the PR: every sha256 equal; CI green, including stage-compat at 0149 | close the PR; drafts unchanged | after A4 |
| A6 | Aux: requirements `numbered: true` with A5's names; reviewed inventory updated (club_redact_text, 0144 without BEGIN/COMMIT) | Aux candidate | GitHub | `attest.py compare mobile/release/requirements.json` = equal | Paul (Aux's PR) | the numbered-stage guards pass with `numbered: true` | revert Aux's PR | after A5 |

## B. Staging database

| # | Operation | Branch / commit | Environment | Preceding evidence | Authorization | Expected output | Failure and recovery boundary | Proceed? |
|---|---|---|---|---|---|---|---|---|
| B0 | Finish the 0.8.0 device sequence first: fixtures load, sessions, retire, remove (S1 and its manual and automated verification are **completed**, 11 Dec; not repeated) | int | staging | DEVICE-SEQUENCE-080-C4.md (corrected 12 Dec) | per its own rows | its step 15 | its own rows | **before B1** |
| B1 | Verified staging backup | `main` workflow `db-backup.yml`, source staging, keep 30 days | staging (read) + Actions artifact | none | Paul: approve the environment | "every count and fingerprint matches"; the artifact kept | red → no artifact; rerun | yes |
| B2 | Schema fingerprint at 0135, read-only (calibration) | `supabase/tools/attest/schema_fingerprint.sql` from A5's branch | staging (read-only transaction) | B1 | Paul: approve a read-only run | the value equals the local 0135 build's value (Main computes it on the same commit). If different: compare per part before B3 | none: read-only | yes |
| B3 | `check` | A5 merged into int | staging (read) | B2 | Paul | 0136…0149 pending, in order; nothing else pending | stop | yes |
| B4 | `apply` 0136…0148 (13 files), one at a time, each with its record in one transaction | int | staging | B3 | Paul: approve each run; `migrations` = the exact numbers | each file recorded in `staging_meta.applied`; the existing 0.8.0 checks pass after each (`verify`) | a failed file rolls back with its record (WS23 proof); fix forward by a new PR; never edit an applied file | one by one |
| B5 | `apply` 0149 (internal helper grants: the final hardening) | int | staging | B4 all recorded; `verify` green | Paul | closing check passes: exactly the 268 reviewed client functions (265 before Paul's decisions of 12 Dec: +4 new, −1 old signature) | the file refuses as a whole (strict); nothing applied. If it names unexpected functions, they exist on staging but not in the repository: stop and report, never widen the list on staging | yes |
| B6 | Schema fingerprint at 0149, read-only | as B2 | staging | B5 | Paul | equals the manifest's reference (`backend-manifest-090.json`) if B2 matched | investigate per part; no write | yes |
| B7 | 0.8.0 phones after 0.9.0 | installed builds | staging, phones | B6; local proof: 0.8.0 app calls valid at every stage s2–s8 (WS25) | Paul | the 0.8.0 phones still book and cancel; legacy doors stay closed | stop; the migrations stay (they are additive for 0.8.0); report | yes |
| B8 | Staging website at the 0.9.0 head | staging-web | Vercel staging | B6 | Paul | the staff workspace answers; deployed_accept, if authorized, its own temporary clubs | roll staging-web back to the previous commit | after B6 |

## C. 0.9.0 club fixtures and devices (staging)

| # | Operation | Branch / commit | Environment | Preceding evidence | Authorization | Expected output | Failure and recovery boundary | Proceed? |
|---|---|---|---|---|---|---|---|---|
| C1 | Review the staging workflow for `dfx-090-club.1` (built 12 Dec: `staging-db.yml` actions `club_fixture_090_*`, `.github/scripts/club-fixture-090.sh`) | #439 successor | GitHub | rehearsal `.github/tests/staging-club-fixture-090.sh` 20/20; `dfx090.sh` 29/29 | Paul: review | load, verify, retire, revoke and recover on staging through the workflow, identity and environment checks as for 0.8.0 | none until run | review |
| C2 | Load `dfx-090-club.1` g1 (`club_fixture_090_load`, evidence `g1 <session start>`) | C1 | staging | B8, C1 | Paul: phrase `load club fixture dfx-090-club.1 on staging` | verify 40/40 | the load is one transaction; a failure after the sign-ins → `club_fixture_090_recover`; after a load → retire | after C1 |
| C3 | Club-mode device sessions (Aux's DEVICE-ACCEPTANCE-090) | Aux candidate build (EAS, separately authorized) | staging, phones | C2 | Paul | Aux's rows | stop at the first difference | yes |
| C4 | Retire g1 (same day; `club_fixture_090_retire`, evidence `g1`) | C1 | staging | C3 | Paul: phrase `retire club fixture dfx-090-club.1 on staging` | "retired: 2 clubs hidden, 9 accounts closed and deleted"; ledger byte-identical apart from the authorized redaction (WS6) | refuses whole on any other change | yes |

## D. Live: not before every row above (corrected 12 Dec, Paul's priority 4)

**Correction.** The previous version of this section assumed live at 0135, as staging will be. It is not. The last
recorded live stage is **0093** (`.github/tests/website-stage-compat/deployed-stages.txt`: `live=0093`), and nothing
shows that live received any staging migration after it. `live-db.yml` is not on `main` and has never run (GitHub lists
no live database workflow). The live sequence, its open decision (L1) and its evidence are in
`LIVE-MIGRATION-SEQUENCE-090.md`. None of it is authorized.

| # | Operation | Preceding evidence | Authorization |
|---|---|---|---|
| D0 | Paul decides L1 (0105–0110 and 0114 on live, inert; or live stays 0.7.x) | LIVE-STEPS-9DEC.md §1 | Paul |
| D1 | Live backup (verified, under 12 hours old), then the live schema fingerprint compared with a local **0093** build (read-only). A difference stops everything | staging B1–B8, C4 | Paul (live-backup environment) |
| D2 | The live workflow on `main`: its reviewed step list extended past 0112, each step with its file's sha256, its own live phrase, live preflight and postcheck (a PR; reviewed) | D0 | Paul: review |
| D3 | Apply on live, one file per run, in the order of LIVE-MIGRATION-SEQUENCE-090.md: 0099–0104, (0105–0110 per L1), 0111, 0112, (0114 per L1), 0115–0119, 0121–0130, 0132–0135, then 0136–0149 | D1, D2 | Paul, per file |
| D4 | Live website and app releases matching each stage (stage-compat at the live stage) | D3; Aux's live build guards | Paul |
| D5 | The first club, per ONBOARDING-REHEARSAL-C4.md's checklist (a real owner assignment) | D4 | Paul |

**Never** (none of these is in this register):
- online payments, push, or billing activated;
- a fixture on live;
- an edit to an applied migration;
- a restore over live.
