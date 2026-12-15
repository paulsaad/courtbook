# MatchSlot 0.9.0 — final drafts and numbered revisions (Main, 14 Dec, late)

**Not frozen. Nothing merged into a shared branch, applied, deployed, backed up, built or activated.**

## The revisions

| | Commit | Tree | PR |
|---|---|---|---|
| Final drafts revision `rc/090-rc2-final` | `77630b7ceb15fae0589c2de3dd16bf2e7dab1190` | `a99b9977da7374b086b905b5df6eee8725686067` | #490 |
| **Final numbered revision** `rc/090-rc2-final-numbered` | **`acea69821886aff1b7549e8133524cdecde8dfe5`** | **`cab72975bdf71d4aab810282029fead5fc9f9649`** | #491 |

- `77630b7c` is **one** merge commit on rc2 `30a6695d`, with parents Main #485 `644103e4` and Aux `723ae580`. Its tree
  equals Aux's independent rehearsal tree `a99b9977`.
- `acea6982` is one commit on it, holding promotion records 1–3 (16 paths). Its tree equals Aux's independent rehearsal of
  the promotion, `cab72975`.
- **References kept unchanged:** RC1 #484 `3e72d115`; rc2 #486 `30a6695d`; earlier numbered #487 `63ae9add`. Trials #488
  and #489 are closed.
- Trees: src `c7df44b1`; `mobile/` `55b23d14` (drafts) / `22fdc33b` (numbered); migrations `d6095cd4` (numbered);
  manifest `4760ef80`.

**Open, blocks freeze:** 2 of 16 of Aux's `release-manifest.nodetest.mjs` tests assert the drafts state. Mobile checks on
`acea6982` fail at that step, and the rest of that job did not run in CI. Asked on #486. The fix changes only an Aux test,
so it needs one new merge (from `30a6695d` with `644103e4` and Aux's new head) and a regenerated numbered revision; the
expected file changes are that test and the contract's mobile tree.

## 4. Release contract, inventory, hashes, fingerprints

| Check | Result |
|---|---|
| `CONTRACT_REF=723ae580 release-verify.sh 77630b7c drafts --integrated` | PASS (contract blob = reviewed; P12 table = manifest; digest literal; mobile, drafts, migrations, manifest, requirements, src) |
| `CONTRACT_REF=723ae580 release-verify.sh acea6982 numbered --integrated` | PASS |
| `post-freeze-check.sh 77630b7c acea6982` | PASS: 16 paths, all from the promotion; the tree is recomputed from the drafts revision alone |
| Migration inventory, numbered tree | 141 files, `0001_init.sql` … `0149_internal_helper_grants.sql`; no duplicate number; no draft left; 0136–0149 contiguous, 14 files |
| Historical migrations 0001–0135 | 127 files, identical by name and blob to int `e7209cba` (the history applied on staging); digest `9d690edf56c022ce` |
| 0136–0149 | sha256 of each = the manifest, in order (14 of 14) |
| Database fingerprint, built from each revision's own files | drafts `ae0d9b04…` (127 + 14 drafts); numbered `ae0d9b04…` (141 files) |
| Native fingerprints (`release-manifest.mjs generate`, lockfile-exact `npm ci`, numbered tree) | staging `8bc51445fe839a8fd6442c7787a03dbb27db6462`, pilot `76f56534835646eca7f6b8658f8260a99fa7c37a` = contract |
| Lost-response files and context | UNCHANGED |

## 5. The release checker protects the requirements file and the historical migrations independently

`scripts/release/release-verify.sh` reads the contract only from `CONTRACT_REF`, an immutable reviewed commit, and refuses
a candidate whose contract blob differs. It then compares:
- the requirements sha256 (L47–48);
- the whole migrations tree (L42);
- the 0001–0135 digest (L50–51);
- that digest with `promote_090.sh`'s own literal (L40), independently of the contract;
- that no draft is left at the numbered stage (L45).

Planted on scratch commits of `acea6982` (never pushed). Each was refused by **both** `release-verify` and
`post-freeze-check`, and the genuine revision passes both:
- C1: requirements, one byte;
- C2: requirements **and** the contract rewritten to its sha;
- C3: 0135, one byte;
- C4: 0100 deleted;
- C5: an extra 0150;
- C6: 0137 and 0138 swapped;
- C7: 0136 renamed;
- C8: the digest literal edited;
- C9: a draft put back.

## 6. The numbered-stage compatibility gate

`mobile-checks.yml` `stage-compat`, step "This app at the newest migration (gate)", runs the app against 0149 with no
`continue-on-error`. The s7 step fails a tree that is neither exactly drafts nor exactly numbered. The workflow runs on any
change to `supabase/migrations/**` or `mobile/**`, so the promotion commit always triggers it. On `acea6982` all three
stage-compat jobs (website and app) **pass**.

**Limit:** GitHub does not require these checks for merging. The ruleset on `int/pilot-26nov-staging` only forbids
deletion and force-push. Making them required status checks is a repository setting, not changed here (needs Paul). The
build and update workflows enforce the stage themselves (point 7).

## 7. Numbered files alone cannot authorize a staging build or update before staging is at 0149

`mobile-build.yml` and `mobile-update.yml` run two guards first, holding no secret, before the Expo token's environment
(`eas`, Paul's approval) is reached:
1. The recorded stage (`deployed-stages.txt`) must agree with the Staging database run history (`stage-record-check.mjs`;
   unknown → a real build or publish stops).
2. The app must work at the recorded stage.

| Situation | Result |
|---|---|
| Numbered revision, record still `staging=0135` | guard 2: 54 calls missing, 57 regressions; build refused (`HEAD:0135:0149`, exit 1) |
| Record set to 0149 prematurely, against the real run history | guard 1: unknown (rc 3); a real build or publish stops |
| Same, claiming the newest real run (#359) as confirmation | unknown (the run carries no title); stops |
| `stage-record-check` own tests | 17/17 |

**Finding (blocks the native staging build step, not the migrations):** `staging-db.yml` runs carry no titles, because
#412 (run-name and stage attestation) is open and unmerged. So even after 0149 is truly applied, guard 1 will answer
"unknown" and a real staging build or update will stop. This fails safe. Before step 22, either #412 is reviewed and
merged, or Paul decides on another proof of the stage.

## 8. Owner-only money: receptionists and managers

Existing tests:
- `owner_money_entry` (adjustment, waiver, refund): `club090/access_matrix.sh`. Every caller is tried; receptionist and
  manager are refused, the owner is let through, and an admin is refused (WS23). PASS at the final stage.
- `owner_close_cash_session`: `club090/decisions.sh` D1c (manager and receptionist forbidden).
- `mark_refunded`: `run.sh` 105q0 (a manager is refused, 0.9.0) and 105q (the owner completes it); `fee_online` F1 (even
  the owner cannot refund CourtBook's fee; an admin is forbidden).
- `payments_summary`, `payments_list`, `refunds_due`, `club_balances`: structural only. `club090/gate_audit.sh` G2 checks
  that each carries its rank gate (rank 3 in 0136's map). No suite calls them as a receptionist or a manager. **Gap.**

Evidence on the final numbered schema, one rolled-back transaction, the same club:

| Operation | Receptionist | Manager | Owner |
|---|---|---|---|
| `mark_refunded` (a real refund owed) | forbidden | forbidden | done |
| `owner_money_entry` (waiver) | forbidden | forbidden | through (more_than_owed) |
| `owner_close_cash_session` (the receptionist's drawer) | forbidden | forbidden | through (bad_close_reason) |
| `refunds_due` (one owed) | 0 rows | 0 rows | 1 |
| `payments_list` | 0 rows | 0 rows | 9 |
| `payments_summary`, `club_balances` | 0 rows | 0 rows | 1 |

Recommendation: add these four reads to `access_matrix.sh` in 0.9.1 (tests only).

## 9. The payment mutation controls

`fee_online.sh` at the final numbered stage, each mutant's full output kept. X0 (no-op) is clean. **19 of 19 mutants are
caught**; none has an execution error (no `ERROR` or `psql:` line); each fails its intended assertion:

| Mutant | Intended assertion fails |
|---|---|
| M1 wrong amount confirms | A6 |
| M2 wrong currency | A13 |
| M3 duplicate success | A12 |
| M4 failure kills the hold | A4 |
| M5 player's cancellation refunds the fee | C1–C3 |
| M6 no attempt limit | A7 |
| M7 attempt after the deadline | A16 |
| M8 staff complete a fee refund | F4 |
| M9 mark_refunded accepts the fee | F1 |
| M10 late success not recorded | A17, A18 |
| M11 refund twice | F5 |
| M12 $0 fee online | H3 |
| M13 any amount refunded | F4 |
| M14 unmatched charge dropped | R3 |
| M15 two unresolved attempts | U1 |
| M16 extra charge dropped | R5, R6 |
| M17 callback adds a charge | A10 |
| M18 extra refund marks the fee | F7 |
| M19 recorded reference unchecked | R2 |

M2, M4 and M12 also leave 1 to 2 later checks unwritten (their row is not produced once the earlier step changed). That
is a consequence of the mutant, not an error.

## 10. CI

| Revision | Result |
|---|---|
| Drafts `77630b7c` (#490) | Workflow, Website, Database regression (72 suites at 0135), browser journeys (all, the final stage), Mobile checks (Jest, release tests) **green**; stage-compat at 0135 fails by design |
| Numbered `acea6982` (#491) | Website, Database regression (72 suites at the 0.9.0 schema), browser journeys, **all stage-compat (website and app) green**; Mobile checks **red**: the 2 manifest node tests above |

Local, numbered: 72/72 regression suites; core 408/0 (schema `ae0d9b04`, last applied 0149); `fee_online` 61/0 and 19/19
mutants. Mobile: typecheck, Jest 3821 passed with 2 skipped, release-checks, api-origin, legal pages, store artwork,
firebase. Local, drafts: staging rehearsal 64/64; backup proof 26/26.
