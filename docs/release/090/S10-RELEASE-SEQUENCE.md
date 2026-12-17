# MatchSlot 0.9.0 s10 (0154–0155, #513): release sequence on staging, with authorization texts

Prepared 17 Dec (evening) by Main.
- **Nothing below has been run, and nothing is authorized.**
- Each AUTH step needs Paul's explicit authorization, in order.
- Any STOP ends the sequence at that point.
- The c6 sequence (`C3-RELEASE-SEQUENCE.md`, AUTH-1 to AUTH-10) is complete. Its OTA from R′ `9597dba4` is published and verified on both phones.

## Identities

| Name | Value | What |
|---|---|---|
| Deployed now: staging database | stage **0153**, 145 applied, applied set `cf979a42…`, schema `5cccb8f8…` | attested by run #392 `50121954755` (17 Dec 18:07Z, int `f9b570c1`) |
| Deployed now: staging website | `staging-web` = `9db5006b5444e4f9d7dc607cd1912755f5555950` (c6 W) | Vercel `courtbook-staging`, with the email settings |
| Deployed now: app | builds Android 4 / iOS 5 (fingerprints `858f6a5aacd2` / `36abc53a4268`) + the c6 update from R′ `9597dba4` (run 74; iOS group `1cbbca40`, Android group `0b52d788`) | **the OTA recovery baseline: kept** |
| int now | R′ `9597dba432a6f7f8fd5362112eccb622c7c3a75c` | |
| **C10** (candidate) | **`cand/090-s10` = `9e875ac0c724876d762da6e8706a03dfbf682c73`**, tree `6eaf0d62` | #513 `42f98764` (Aux) + a merge of R′ (the record line only), so the freeze is a fast-forward |
| s10 files | 0154 `1aff7f96cf134343cc76a60701449d4bf12f0fb12a707749fee8b6ae2fc62827`, 0155 `54364b9c0e4b1d1941376392b1942183fab7b6044fa2c32ef0be11c3cd409414` | manifest `docs/club/090/backend-manifest-0154.json` |
| Schema after s10 | **`2e41ca4c07d3cf065fdbbdcc6bab1107`**; client-callable functions 286 | |
| **W10** (website) | `1cd30bf8381c2ba0f900e7c8aceb5c86acb3e524`, tree = C10's; parents `9db5006b` and C10 | on `prep/090-staging-web-s10` |
| **RB10** (website rollback) | `c6b3a285024692f1ad883d91f56b31e4a30a99d4`, tree `fec8ad11` = `9db5006b`'s; parent W10 | on `prep/090-staging-web-s10-rollback` |

## What C10 contains (relative to R′; nothing else)
- **0154:**
  - the town catalogue: 2,364 added, 2,710 in total, Tourza included; existing town IDs kept;
  - optional address when a town is chosen;
  - optional verification details (the club phone stays required);
  - decisions without the 10-character reason, with the verification method recorded;
  - applicant decision notices and emails (owner/manager wording, setup link, no duplicates);
  - stable notice identifiers (`notifications.application_id`, `club_id`).
- **0155:** the two new helpers are server only.
- **Website:** the corrected application form and admin decision panel; the Applications banner, counter and link; the applicant decision email; notices open their application; the admin phone bar fits 320 px.
- **App (#513, JavaScript only):** town search and fallback; optional verification; notices open their application, or the club workspace once approved.
- **Workflows:** staging-db knows 0154–0155; database-checks expects the s10 fingerprint.
- No new feature beyond Paul's 17 Dec acceptance corrections.

## Qualification of C10 (Main, independent; 17 Dec evening)
- `supabase/` and `src/` are byte-identical to Main's `f8f6896a` (`5c483db1` / `13a5ba41`).
- The `mobile/` tree is Aux's #513 (`450355f7`): JavaScript and tests only.
  - No change to native config or packages since 9597dba4 (`app/`, `components/`, `lib/`, `__tests__/`, `release/requirements.json` only), so the installed builds' fingerprints are unchanged.
- **release-verify C10 numbered: PASS**, plain and `--integrated` (CONTRACT_REF = C10).
- **post-freeze-check C10 C10: PASS** (0 paths).
- **Backup implementation:** the real tree of C10 gives the reviewed backup implementation (`backup-proof-real-tree.sh`), so the backup gate accepts backups on int at C10.
- **staging-db order checks: PASS.**
- **Fresh build of C10's migrations:** schema `2e41ca4c`, 2,710 towns.
- **0154 / 0155 on an s9 copy (staging_meta), every row OK:**
  - preflight;
  - apply;
  - postcheck.
- **Interruption rehearsal** (an error at the end of the file, in its one transaction):
  - 0154 leaves schema `5cccb8f8`, 346 towns and no new columns;
  - 0155 leaves `2e41ca4c`.
  - Both then apply cleanly.
- **Existing data:**
  - 0154's new constraints are implied by s9's `club_applications_check4`, so every existing row satisfies them;
  - the preflight also checks that refused rows have a reason.
- **Core 408/408 at `2e41ca4c`.**
- **Suites:** application_corrections 12/12, with controls no_notify, reason_min and no_appid caught.
- **Website:** vitest 2620 + 1 skipped; tsc clean; eslint 0 errors.
- **Journeys:** club_apply 21/21; a11y_responsive 371/371.
- **CI on 42f98764** (Aux), all green: database-regression, browser-journeys, stage-compat ×3, checks ×2, localdb ×2, layout ×2, web ×2, credentials.
- **CI on C10 itself:** see the report (Database checks dispatched, Mobile, Website, Workflow).
- **stage-compat (website):**
  - C10's website needs 0154 (it reads `notifications.application_id`, and `claim_decision_emails` is s10 only), so the database goes first;
  - the deployed website 9db5006b, the installed builds and the c6 update show 0 missing, 0 regressions and 0 refusals at 0155 (Aux, 17 Dec evening).

## Steps

**S1. AUTH-S1: freeze.** Main fast-forwards `int/pilot-26nov-staging` `9597dba4..9e875ac0`.
- Checks:
  - `CONTRACT_REF=9e875ac0… release-verify.sh 9e875ac0… numbered` PASS;
  - post-freeze-check PASS;
  - CI green;
  - both Vercel projects ignored.
- Nothing is deployed, built or applied. The staging workflow at int now knows 0154–0155.

GO text: "AUTH-S1: I authorize fast-forwarding int/pilot-26nov-staging from 9597dba4 to 9e875ac0c724876d762da6e8706a03dfbf682c73."

**S2–S3. The two database steps.** One per file. Each needs a fresh verified backup at the current stage and its own phrase.

| Step | Backup first (Paul: Actions → **Database backup (verified)**, branch int, source `staging`, keep_days 30, **keep_staging ticked**) | Then Paul runs Actions → **Staging database** on `int/pilot-26nov-staging` |
|---|---|---|
| S2 (AUTH-S2) | at stage 0153 (log `source stage: … last 0153_…`) → `<run id> <sha256>` | action `apply`, migrations `0154`, confirm_ref `pwznauyioqykdwodwpvx`, expected_sha `9e875ac0c724876d762da6e8706a03dfbf682c73`, authorize `apply 0154 club application corrections on staging`, evidence `<run id> <sha256>` |
| S3 (AUTH-S3) | at stage 0154 | migrations `0155`, authorize `apply 0155 s10 hardening on staging`, evidence of the new backup |

Each run checks, before writing anything:
- the backup proof;
- that the file is byte for byte the manifest's at C10;
- that the previous file is recorded.

Then the preflight runs (any STOP row means nothing is applied), then the apply in one transaction, the record, and the postcheck.
- After S3 (no file pending), the run also runs the API, smoke and cancel suites.

**Postchecks:**
- 0154: client functions 286; the two helpers exist; notifications has the two columns, readable by the row owner only.
- 0155: the two helpers are service-role only; the strict kept list.

**STOP rules** (as in c6):
- **A refusal or a preflight STOP:** nothing changed.
- **A postcheck STOP after the apply:** the file **is** applied and recorded. There is no undo; recovery is a forward fix. Restore from the step's backup only if Paul decides a forward fix is impossible.
- **An interruption** is safe: one transaction, rehearsed above.

GO texts:
- "AUTH-S2: I authorize applying 0154 on staging with backup `<run id> <sha256>`."
- "AUTH-S3: I authorize applying 0155 on staging with backup `<run id> <sha256>`."

**S4. AUTH-S4: the website.** Main fast-forwards `staging-web` `9db5006b..1cd30bf8` (W10).
- The email settings are unchanged (GMAIL_USER, ADMIN_NOTIFY_EMAIL, SITE_URL, app password); no configuration change.
- Checks:
  - Vercel Ready;
  - `/api/health/m1` serves `1cd30bf8…`;
  - `/api/health` ok;
  - production untouched.
- Rollback: fast-forward `staging-web` to RB10 `c6b3a285…` (the c6 website, which works at s10).

GO text: "AUTH-S4: I authorize deploying 1cd30bf8381c2ba0f900e7c8aceb5c86acb3e524 to staging-web."

**S5. Deployed acceptance (Paul runs it).**
- Staging database → `deployed_accept`, with:
  - confirm_ref `pwznauyioqykdwodwpvx`;
  - expected_sha `1cd30bf8381c2ba0f900e7c8aceb5c86acb3e524`;
  - worker_expected `active`;
  - known_gaps empty.
- Then the website check (about 10 minutes):
  - W1: apply with a town chosen, no address and no verification details; Send.
  - W2: the admin Applications counter and banner show it; matchslot.contact gets the email.
  - W3: admin approves with one tap plus a method chip, no typing.
  - W4: the applicant's account email gets "approved", with the setup link (owner wording).
  - W5: the applicant's Bell opens that application.
  - W6: a second test application: "Request changes" with a preset reason; email and notice.
  - Leave the test clubs unpublished and withdraw open test applications.

**S6. Stage attestation (Paul runs it; read only).** Staging database → `stage_attest`.
- Expect `STAGE ATTESTATION: staging=0155 contiguous=yes applied=147`, with a new digest.
- **This must be the last staging-db run before the s10 update (S8).**

**S7. AUTH-S7: stage record R10.** One commit on int: `deployed-stages.txt` names S6's run, `staging=0155`, and its digest (`stage-record.py expected`). Then int is fast-forwarded C10..R10.
- Checks: post-freeze-check; release-verify; the gate from R10 (the PROVEN line comes from Aux's check run); CI.

**S8. Aux, separate authorization:** the s10 staging update (#513, JavaScript only), check run and then publish, from R10, within 24 h of S6.
- The update gate refuses it before staging is attested at 0155.
- Then the #513 phone checklist (R1–R20).

## Recovery baseline (kept throughout)
- **App:** the c6 update (R′, run 74) stays the published update until S8. The installed builds and the c6 update work at s10 (stage-compat 0 missing). If S8's update fails on a phone: the update workflow's `rollback-to-previous`, back to the c6 update (separate GO).
- **Website:** RB10 (the c6 website) at any time after S4.
- **Database:** forward only. Each step's verified backup is the last resort.

## Remaining before AUTH-S1
1. CI on C10 `9e875ac0` all green (runs listed in the report).
2. Aux confirms C10: mobile tree = #513 `42f98764`'s, release-verify PASS, fingerprints unchanged.
3. If Paul wants it: the independent reviewer's look at #513's final head (not required by the c6 pattern for a correction of this size; Paul decides).
