# MatchSlot 0.9.0: release sequence for combined candidate c3 (staging), with authorization texts

Prepared 16 Dec (night) by Main.
- **Nothing below has been run, and nothing is authorized.**
- Each step marked AUTH needs Paul's explicit authorization, in order.
- Any STOP ends the sequence at that point.
- Rollback and the earlier rehearsal detail are in `docs/release/090-staging/C1-RELEASE-SEQUENCE.md` (#509). This file
  supersedes its steps for c3.

## Identities

| Name | Value | What |
|---|---|---|
| Deployed now: staging database | stage **0149**, schema `ae0d9b04…` | last recorded by stage_attest run 382 (`49644522457`, 15 Dec 20:51, int `58318699`) |
| Deployed now: staging website | `staging-web` = `b25abf11e49e6e6bf34222e22436ff25a20d2471` | Vercel `courtbook-staging` |
| Deployed now: installed app builds | from `58318699` (Android 4, iOS 5) | native fingerprints android `858f6a5aacd2` / ios `36abc53a4268` |
| Recovery point | #508 `cand/090-c1` `e4af0b019d349bb47bf1e74c6d1fad0392f43a64` | kept |
| **C** | the final combined candidate (Aux), after c3 `3e4abf58` and c4 `06bc1154`: c4 + #511's N-1/N-2/N-4 corrections and maintained tests + Aux's `check:shared` fix. Its exact commit and tree are filled in when Main's qualification of it passes | the release candidate |
| Stage s9 files | 0150 `9e349544…`, 0151 **`ca32a0a0…`**, 0152 **`1683355f…`**, 0153 **`a67a9b10…`** | 0151/0152 changed on 16 Dec night (N-2, N-4); 0151/0153 again for the moderation policy |
| Schema after s9 | **`5cccb8f848906d0a61a639596593ae17`** (was `5ed71fcd`, `e7a9c2c0`, before that `d9213db5`); 286 client-callable functions, 3 more service-role helpers; reviewed list `docs/club/090/s9-permissions-reviewed.txt` | |

## Preconditions (all must hold; no action)
- P1. ChatGPT or the independent reviewer has reviewed C (final head) with no blocker.
- P2. CI on C is green: database, browser journeys, mobile, workflow and stage-compat.
- P3. Main's local qualification of the exact C commit is repeated on the re-issued head (`docs/release/090/FINAL-QUALIFICATION-090.md`).
- P4. Aux confirms on C:
  - release-verify PASS;
  - native fingerprints unchanged;
  - `mobile/config` byte-identical to `58318699`;
  - OTA negatives 25/25.
- P5. No staging-db run in flight, and none between steps 6 and 8 other than this sequence's.
- P6. Paul's decisions recorded: the notification address `courtbook.contact@gmail.com`. The legal text decisions
  are **not** needed for staging.

## Steps

**1. AUTH-1: freeze.** Fast-forward `int/pilot-26nov-staging` from `58318699` to C, the final candidate (C descends from `58318699`
through #508). The push is refused unless it is a fast-forward.
- Checks after the push:
  - `CONTRACT_REF=<C> release-verify.sh <C> numbered` PASS;
  - CI green;
  - both Vercel projects show "Canceled by Ignored Build Step".
- Effect: nothing is deployed, built or applied. The staging workflow at int now knows 0150–0153.

**2–5. The four database steps.** One step per migration, in order. Each step needs:
- a fresh verified backup taken at the current stage;
- its own phrase.

| Step | Backup first (Paul: Actions → Database backup → target `staging`) | Then Paul runs Actions → **Staging database** on `int/pilot-26nov-staging` |
|---|---|---|
| 2 (AUTH-2) | backup at stage 0149 → note `<run id> <sha256>` | action `apply`, migrations `0150`, confirm_ref `pwznauyioqykdwodwpvx`, expected_sha `<C>`, authorize `apply 0150 club applications on staging`, evidence `<run id> <sha256>` |
| 3 (AUTH-3) | backup at stage 0150 | `0151`, authorize `apply 0151 staff account deletion on staging` |
| 4 (AUTH-4) | backup at stage 0151 | `0152`, authorize `apply 0152 club reports and policy on staging` |
| 5 (AUTH-5) | backup at stage 0152 | `0153`, authorize `apply 0153 s9 hardening on staging` |

Each run checks, before writing anything:
- the backup proof (same project; taken at the current stage);
- the file is byte for byte the manifest's at `<C>`;
- the previous file is recorded.

Then it runs the preflight; any STOP row means nothing is applied. Then it applies the file in one transaction,
records it, and runs the postcheck.

**What each postcheck must say** (client-callable function count): 0150 → 283; 0151 → 285; 0152 → 286; 0153 → 286, with the 18 helpers service-role only (the frozen copy at `6e8e1429` still says 15; the 0153 postcheck itself checks 18).

STOP rules:
- **A refusal or a preflight STOP:** nothing changed. The sequence ends; Main reports.
- **A postcheck STOP after the apply:** the file **is applied** and recorded. Never edit or re-run an applied file,
  and run no undo. The sequence ends, and recovery is a forward fix (PROMOTION-SEQUENCE-090 §5).
  - Restore from the step's backup only if Paul decides that a forward fix is not possible. That restore was
    rehearsed locally (§Rehearsal R1).
- **An interruption** (a lost connection, a cancelled run) is safe: each file is one transaction.
  - This was rehearsed for every file 0150–0153: schema and data are exactly as before.
  - Re-running the same step is allowed only if `check` shows the file is not recorded.

**6. AUTH-6: the website.** Main prepares W: a commit whose tree is the final candidate's (C), with parents `b25abf11`
and C, so the deploy is a fast-forward (as W′ in c1). Then Main fast-forwards `staging-web` `b25abf11..W`.
- **The same GO** sets `ADMIN_NOTIFY_EMAIL=courtbook.contact@gmail.com` in the `courtbook-staging` server variables
  (Paul's decision 1).
- Main checks that `GMAIL_USER`, `GMAIL_APP_PASSWORD` and `SITE_URL` are present there by name only; their values are
  never read.
- Checks:
  - Vercel status Ready;
  - `/api/health/m1` serves W's commit;
  - the production project is untouched.
- Order matters: the new website needs s9 (stage-compat lists `finish_admin_notification` and `admin_report_clubs` as
  s9-only), so steps 2–5 come first.
- The website deployed today (`b25abf11`) works on s9 unchanged: stage-compat `b25abf11` at 0153 against 0149 shows
  0 missing, 0 regressions and 0 refusals.

**7. AUTH-7: deployed acceptance (Paul runs it).**
- Staging database → `deployed_accept`, with:
  - confirm_ref `pwznauyioqykdwodwpvx`;
  - expected_sha `<W>`;
  - worker_expected `active`;
  - known_gaps empty.
- Then Paul's manual check (below).

**8. AUTH-8: stage attestation (Paul runs it; read only).** Staging database → action `stage_attest`.
- Expect `STAGE ATTESTATION: staging=0153 contiguous=yes applied=145`.
- The digest is recomputable from run 382's `applied_pairs` plus the four rows above.
- **This must be the last staging-db run before the update (step 10):** run nothing else on staging until then.

**9. AUTH-9: stage record R.** One commit on int recording step 8's run ID in `deployed-stages.txt`, then fast-forward
int `C..R`.
- Checks:
  - post-freeze-check;
  - release-verify;
  - the stage gate PROVEN with step 8's artifact;
  - CI.

**10. Aux, separate authorization:** the 0.9.0 staging update (JavaScript only; #510 content), published from R
(rule B).
- It must go out within 24 h of step 8, with no staging-db run after step 8.
- The installed builds keep working without it: deployed-app stage-compat `58318699` at 0153 against 0149 shows
  0 missing, 0 regressions and 0 refusals.

**Why the attestation comes after the acceptance (review 16 Dec night).** The update gate
(`.github/scripts/stage-attestation-check.mjs`) checks the run named in the record and also the **latest** staging-db
runs: the newest by ID, the latest started and the latest finished.
- Rule A: every one of them must be completed.
- Rule D: each latest run's attestation must hold the same applied set.
- Rule F: each must have been read within 24 h.
- `deployed_accept` is a staging-db run and keeps its own attestation.

In the earlier order (attestation, then acceptance), the gate therefore depended on the acceptance run as well.
- If it kept an attestation with the same set, it was accepted. Its own test: `proven: a later stage_attest run after
  the named one, same set` and `… a later run's check failed after its read`.
- If it stopped before its read, the gate answered **unverifiable** and blocked the update. Its own test: `refused: rerun: the
  newest run by ID has no artifact …`.
- The 24 h clock also ran from the acceptance's read.

With the acceptance first and the attestation last, the named run **is** the latest run, so nothing after it can block
or age the evidence. `node --test .github/tests/stage-attestation-check.test.mjs`: 91/91.

**Not in this sequence:**
- the closed-test build and upload (`CLOSED-TEST-BACKEND-090.md` §6);
- the legal-only site and DNS (`LEGAL-SITE-PLAN.md` L1–L7);
- live/production;
- push, photos and payments, which stay off.

## Manual check after step 7 (Paul; staging; phone and desktop)
1. **Website, signed in as a test player:**
   - For clubs → Register a club;
   - fill the three steps and tick the declaration;
   - go back and change the club name: the box is unticked; tick it again and send.
2. **Admin (you):**
   - Admin → Applications shows it, with the declaration;
   - approve it with a reason of 10 or more characters and the verification method;
   - the test player sees Approved and "Set up your club".
3. **As that owner:**
   - set hours, a court, a price and contact, then Publish;
   - hide the club with a reason;
   - publish it again.
4. **As another player:** open the club → Report this club → Spam → Send. In Admin → Reports, "Open the club" leads
   to its admin page.
5. **Phone (installed build, before the update):** open an existing club and book. Nothing has changed for the
   installed app.
6. **Notification:**
   - the e-mail about step 1's application reaches `courtbook.contact@gmail.com`;
   - it carries only a summary and a sign-in link;
   - it holds no evidence, phone number or decision link.

**Fail** on any wrong data, an error page, or an e-mail containing verification details.

## Authorization texts (C, W and R to be filled with the final hashes)
> AUTH-1: I authorize fast-forwarding int/pilot-26nov-staging from 58318699 to <C>.
> AUTH-2: I authorize applying 0150 on staging: apply 0150 club applications on staging (backup <run id> <sha256>).
> AUTH-3: I authorize applying 0151 on staging: apply 0151 staff account deletion on staging (backup <run id> <sha256>).
> AUTH-4: I authorize applying 0152 on staging: apply 0152 club reports and policy on staging (backup <run id> <sha256>).
> AUTH-5: I authorize applying 0153 on staging: apply 0153 s9 hardening on staging (backup <run id> <sha256>).
> AUTH-6: deploy <W> to staging-web, and set ADMIN_NOTIFY_EMAIL=courtbook.contact@gmail.com on courtbook-staging.
> AUTH-7 / AUTH-8: Paul runs deployed_accept, then stage_attest, himself (nothing else on staging between AUTH-8 and AUTH-10).
> AUTH-9: I authorize recording stage_attest run <run ID> on int/pilot-26nov-staging.
> (Aux) AUTH-10: publish the 0.9.0 staging update from <R>.

## Eventual store release (after staging acceptance; each a separate decision)
1. Legal decisions (full legal name, postal address, governing law), then legal review. The legal pages become final.
2. The legal-only site goes live (L1–L7), and `support@matchslot.app` forwarding is verified (§6 of LEGAL-SITE-PLAN).
3. Closed test: the `closedtest` build (Aux) on staging, with 14–16 testers for 14 days, per
   CLOSED-TEST-BACKEND-090.md.
4. Production cutover:
   - live database migrations (live-db.yml, its own phrases);
   - the production website;
   - the production builds pointing at live;
   - the domain moves from the legal-only project to production.
5. Production access request, then store listing and release.

## Prepared 17 Dec (after AUTH-1): the first verified staging backup (stage 0149, for AUTH-2)
- State: int `6e8e1429` frozen; CI on int green (Workflow, Website, Database, Mobile checks); staging last attested at 0149 (run 382, 49644522457); no staging-db run since.
- The frozen commit's backup implementation equals the reviewed digest (`backup-proof-real-tree.sh 6e8e1429`: ok), so a backup run on int is accepted by the 0150 gate.
- Paul: GitHub → Actions → **Database backup (verified)** → Run workflow → branch `int/pilot-26nov-staging`; source `staging`; keep_days `30`; **keep_staging ticked**. Read only towards staging.
- Expect: green run; log line `source stage: … last 0149_…`; summary line **Kept: `….tar.gpg` · sha256 `<64 hex>`**. Evidence for AUTH-2 = `<run id> <sha256>`.
- Valid for **12 hours** and only while staging stays at 0149: take it shortly before AUTH-2.

## 17 Dec: AUTH-2–5 verified; W prepared for AUTH-6
- Staging runs on int `6e8e1429`, all success, every preflight and postcheck row ok, each after its own verified backup:
  0150 #383 `50023830878` (backup 50021089934), 0151 #384 `50026897015` (50024548517), 0152 #385 `50030426405`
  (50028569289), 0153 #386 `50034340333` (50031346497). Client functions 283 → 285 → 286 → 286; 18 helpers service-role only.
  Attestation in #386: `staging=0153 contiguous=yes applied=145`, read 10:51:19Z.
- **W = `9db5006b5444e4f9d7dc607cd1912755f5555950`** (branch `prep/090-staging-web-c6`): tree `fec8ad11` = c6's; parents
  `b25abf11` (staging-web today) and c6 `6e8e1429`, so `staging-web b25abf11..W` is a fast-forward.
  Rollback `fa60c37b84b66d6ed806e340dfd1260833c9c8f7` (`prep/090-staging-web-c6-rollback`): tree `5bf2654d` = b25abf11's, parent W.
  Both pushes: Vercel "Canceled by Ignored Build Step" on both projects.
- website-stage-compat of W at 0153 (ref 0149): 0 missing, 0 regressions, 0 refusals, 0 manual.

## 17 Dec 11:06Z: AUTH-6 done
- `ADMIN_NOTIFY_EMAIL=courtbook.contact@gmail.com` added to courtbook-staging (Project, Config type, Preview) before the push.
- `staging-web` fast-forwarded `b25abf11..9db5006b`. Vercel courtbook-staging `G2ZcqoRq1rv35P3imow1ec9o21sy`: Ready, Preview,
  35 s, source staging-web 9db5006; domains staging.matchslot.app, courtbook-staging-git-staging-web-paul-bc50.vercel.app.
- `/api/health/m1` on both URLs: `{"m1":"switched","commit":"9db5006b5444e4f9d7dc607cd1912755f5555950"}`; `/api/health` `{"ok":true}`.
- Production untouched: courtbook status "Canceled by Ignored Build Step" (11:06:24Z); its production deployment is still
  `courtbook-7jjrwfewv` (main 18e4e7a, 26 Nov), Ready.
- **Finding:** `GMAIL_USER`, `GMAIL_APP_PASSWORD` and `SITE_URL` are NOT set on courtbook-staging (Project and Shared).
  By design (`notifyConfigured`), no admin notification is claimed or sent; rows stay in the outbox and the dashboard says
  email is not set up. Consistent with D1 (22 Nov: notification emails off on previews). Enabling needs Paul to enter
  the Gmail app password himself; separate decision.
- Next, AUTH-7 (Paul): Staging database on int, action `deployed_accept`, confirm_ref `pwznauyioqykdwodwpvx`,
  expected_sha `9db5006b5444e4f9d7dc607cd1912755f5555950`, worker_expected `active`, known_gaps empty.
