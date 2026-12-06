# 0.7.0 staging release: forward and rollback runbook (corrected 6 Dec after ChatGPT's review of #289)

**Correction.** My candidate-6 handover put "undo 0121" before "OTA 2 back to OTA 1". That order is **unsafe**. OTA 2 calls
four functions that exist only from 0121. Undoing 0121 first would break chat, Messages and notice marking for every
phone still running OTA 2. The order below fixes this: **every client that depends on a migration is rolled back, and
the rollback is confirmed on the phones, before that migration is undone.**

References:

| | Commit / id |
|---|---|
| Website release (D8) | `deploy/d8-staging-candidate` bf46015e |
| Website rollback (D3) | `deploy/d8-staging-rollback` 79dd9a67, same files as staging-web 8e696abf |
| OTA 2 | #279 `app/after-main` **7025b722b9ed6fa2eb7ed349002415a41fdfb446** (tree 1c664419; child of 9ef1dd4f), verified by Main against the merged int (tree a3d46523) |
| OTA 1 update groups | iOS `8d25bfab-b4ed-4582-a583-11534ed5e70d`, Android `de1cd94c-51c9-4aba-b963-65796f654ffc` (OTA 1's published groups, Aux's 5 Dec record; `rollback-to-previous` refuses platform=all: two runs, iOS then Android; emergency alternative: rollback-to-built-in) |

## 1. What depends on what (verified with the undo scripts and stage-compat)

| Client | Needs | After an undo of 0121 (rows and `notifications.rev` are kept) |
|---|---|---|
| Installed 0.7.0 (5360fc01), OTA 1 (f1918083) | nothing new | works (0 missing at every stage) |
| **OTA 2 (#279)** | **0121** | **4 functions missing**: `my_conversations`, `conversation_messages`, `mark_conversation_read`, `mark_notices_read_v`. Aux (7025b722): chat first open shows the error page with Try again; an open chat keeps its last messages and polling retries; marking fails, 3 bounded retries, then stops; the inbox shows its error page or "Couldn't refresh your messages. Showing the last update."; counts (0119) keep working; sending is a plain insert, unchanged. A missing function is a generic failure, not `no_access`, so nothing is closed or deleted. Recovers on the next full restart after OTA 1 |
| Website D8 | 0121 | the same 4 functions; the website has fallbacks only for the thread and counts. Roll it back to D3 first |
| Website D3 | nothing new | works at every stage (only the 3 retired photo calls, known) |
| Anything using Realtime (0122) | optional | falls back to polling; 0122 can be undone on its own, and must be undone before 0121 (the workflow refuses an undo while a later migration is applied) |

## 2. Forward order (unchanged)
1. Apply 0115 → 0116 → 0117 (own phrase; uploads paused) → 0118 → 0119 → 0121, one per run.
2. `notices_health`.
3. `staging=0121`.
4. Website D8.
5. `deployed_accept`.
6. 0122.
7. **Only then** OTA 2: check, then publish. It must never be published while staging is below 0121.
8. Device session.

## 3. Rollback: undo only the defective layer, smallest first

| Defect in | Do | Do not |
|---|---|---|
| Website | A: website → D3 | touch the database or apps |
| OTA 2 | B: OTA 2 → OTA 1, both platforms | touch the database |
| 0122 (Realtime publication) | C: undo 0122 only | anything else; every client polls |
| **0121 itself** | **D: the full sequence below** | undo 0121 while any phone may still run OTA 2 |
| 0119 or earlier | D, then continue newest first | — |

**Prefer a forward fix to undoing 0121.** It is additive, and every client before OTA 2 works with it in place.

### Sequence D (0121 or older is defective). Each step is a separate approval; stop on any surprise

1. **Website → D3:** `git push origin 79dd9a67…:refs/heads/staging-web`, a fast-forward. Check that Vercel built it and the site serves D3.
2. **Undo 0122 (required before 0121):** `undo_0099_0101`, migrations `0122`. The workflow refuses any undo while a later migration is applied. Every client falls back to polling.
3. **OTA 2 → OTA 1 on iOS**, then **Android**, by Aux's procedure with the group ids above. A phone receives it only when the app is next fully restarted.
4. **Confirm on every installed phone (the stragglers):**
   - **Staging:** on the iPhone 11 and the Galaxy A17, open the staging app, close it fully (swipe it away), open it again. Profile → About must show **OTA 1** (f1918083), not OTA 2. If a phone still shows OTA 2, repeat once. If it still does, **stop**: do not undo 0121.
   - **Any other phone with the staging app** (testers): same check, or wait until every one is confirmed.
   - **Production (later releases): no time window or session count proves that every installation has rolled
     back** (review of #290). A phone left closed for weeks still holds OTA 2. When it is next opened, it can run that
     cached update before the rollback arrives. "No OTA 2 sessions for 24 hours" therefore proves nothing about dormant
     installations. In production:
     - **forward recovery** (a corrected migration, website or OTA on top) is the default;
     - if a database rollback is truly unavoidable, it must **keep backward-compatible versions of the four functions**
       (`my_conversations`, `conversation_messages`, `mark_conversation_read`, `mark_notices_read_v`). They would answer
       OTA 2 from the legacy state, so a dormant OTA 2 client degrades but does not break. Such a compatibility
       migration is its own reviewed change; 0121's undo script alone is staging-only.
5. **Undo 0121:** `undo_0099_0101`, migrations `0121`, its own approval.
   - The undo keeps every row and leaves the re-apply marker.
   - After it, `r070_preflight` with migrations `0121` (the pre-0121 checks) must pass again.
6. **If a phone missed the rollback anyway**, it shows failures in Messages, chat and marking only. Bookings, games and sending messages keep working. It recovers on its next full restart (OTA 1). Nothing is lost on the server: cursors are kept, and notices are read through the legacy path.
7. **Further back, newest first, if needed:**
   - 0119: refuses while any notice is pending; resolve or deliver them first;
   - 0118;
   - 0116: refuses once a coach report exists;
   - 0115.

   0117 is forward only; keep uploads paused.

### Coming forward again after D (review of #290)
1. **Re-apply every earlier migration that was undone, in the enforced order, before 0121**: for example 0115, then
   0116, 0118 and 0119, each one run as in §5 (0117 was never undone).
2. Re-apply 0121: the marker moves kept cursors **forward** to what was read through the legacy notices. Postcheck Q9
   (marker gone).
3. **Website: the old D8 reference can no longer be used.** After the rollback push, `staging-web` is at 79dd9a67,
   whose parent is bf46015e. Pushing bf46015e again would move the branch backwards, not forwards.
   - Main prepares a **fresh** deploy commit with the candidate's tree (a3d46523) and the **current** `staging-web` as
     its parent, plus a fresh rollback child.
   - Before use, verify them with
     `bash .github/tests/release-tree-evidence.sh cand/070-staging-6 <new deploy ref> <new rollback ref>`. All of
     T1–T6 must pass, so the push is a fast-forward and the files are exactly the candidate's.
   - Then the push, then `deployed_accept` with the **new** commit as `expected_sha`.
4. 0122 (its own phrase).
5. **Only then** OTA 2 again: check, then publish, as in §5.

## 4. Evidence this runbook rests on
- `mobile-stage-compat`:
  - OTA 1, the installed builds and #281: 0 missing at every stage 0114–0122;
  - #279: 7 missing at 0119 on a fresh build, 0 at 0121 and 0122.
- The undo probe on a 0122 build (`0122_down`, then `0121_down`) leaves exactly the 4 functions above missing; `notifications.rev` and its grant stay.
- Website stage-compat:
  - D8 at 0119: the same functions missing, so D8 goes back before the undo;
  - D3: fine at every stage.
- Tree evidence for the website refs: `.github/tests/release-tree-evidence.sh` (T1–T6 PASS).

## 5. Final staging authorization sequence (exact inputs; each step is approved separately; stop at the first failure)

**Fixed values used below:**

| | Value |
|---|---|
| Staging project ref (`confirm_ref`) | `pwznauyioqykdwodwpvx` |
| Candidate (#289) | `cand/070-staging-6` **f66e28d6febff964cb1864736540e4aa1dbeb1be**, tree **a3d46523616629ce8c658e6ccf161766bd8d03dd** |
| Website deploy / rollback | **bf46015e2328422568ce25b7652ff556d666c960** / **79dd9a67641f2f9340f733d871c3a4e4fb3c6bc3** |
| OTA 2 | `app/after-main` **7025b722b9ed6fa2eb7ed349002415a41fdfb446** |
| Installed staging builds (`approved_builds`) | `7b9371a8-d4f4-47ed-b85d-c1796a299fe9,b2397fa4-f8d9-4bde-9cda-96e87bc4ad40` |
| G2 | **closed** (7 scheduled runs, #310, #311). No G2 check is repeated here |

**Where:**
- Every **Staging database** run: GitHub → Actions → *Staging database* → **Run workflow**, **Use workflow from** `int/pilot-26nov-staging`, then approve **staging-db** when GitHub asks.
- Inputs not named in a step stay empty, or at their defaults (`worker_expected` `unset`).

| # | Step | Who | Exact inputs / action | Pass |
|---|---|---|---|---|
| A0 | Tree evidence | Main (read only) | `bash .github/tests/release-tree-evidence.sh cand/070-staging-6 deploy/d8-staging-candidate deploy/d8-staging-rollback` | `TREE EVIDENCE: PASS`; staging-web still 8e696abf |
| A1 | **Merge #289 into `int/pilot-26nov-staging`** | Main, after Paul's "**A1 merge authorized**" | REST merge, `merge_method=merge`, pinned `sha=f66e28d6…` (as in S0) | New int commit with **tree a3d46523**: `git diff f66e28d6 origin/int/pilot-26nov-staging` empty. Push CI green. Vercel: "Canceled by Ignored Build Step" on both projects | **DONE 6 Dec:** merge commit `e8ace0e01a77737ca0975463f5932a8692d41d61` (parents b3d63405, f66e28d6), tree a3d46523, diff vs candidate empty; push CI 9/9 success; Vercel canceled by Ignored Build Step on both projects; staging-web unchanged (8e696abf) |
| A2 | Connect and list | Paul | action `check` | Shows staging at **0114**; pending **0115 0116 0117 0118 0119 0121 0122** |
| A3 | Verified dump and restore | Paul | Actions → *Database backup (verified)* → **Use workflow from `main`** (the `staging-backup` environment allows `main` and `db-backup-staging`, not int), source `staging`, keep_days 30; approve **staging-backup** | `RESTORE VERIFIED`, `0 different` (a check, not a kept copy). If the branch is refused, stop; do not work around it. A kept encrypted copy is optional: it needs the 4 Dec temporary rule for `ops/staging-backup-keep` again, with `keep_staging` ticked |
| A4 | 0115 | Paul | action `apply`, migrations `0115`, confirm_ref `pwznauyioqykdwodwpvx` | preflight ok, applied, postcheck ok, recorded |
| A5 | 0116 | Paul | `apply`, `0116`, confirm_ref | same |
| A6 | 0117 (photo screening; uploads stay paused) | Paul | `apply`, `0117`, confirm_ref, authorize **`apply 0117 photo screening on staging`** | same. The preflight STOPs unless uploads are paused |
| A7 | 0118 | Paul | `apply`, `0118`, confirm_ref | same |
| A8 | 0119 | Paul | `apply`, `0119`, confirm_ref | same (Q1–Q10 ok) |
| A9 | 0121 | Paul | `apply`, `0121`, confirm_ref | same (P1–P6, Q1–Q11 ok) |
| A10 | Notice health | Paul | action `notices_health` | H1–H6 OK (nothing lost, waiting, escalated or owed) |
| A11 | **Website D8** | Main, after "**A11 deploy authorized**" | `git push origin bf46015e2328422568ce25b7652ff556d666c960:refs/heads/staging-web` (fast-forward) | Vercel builds `courtbook-staging` for bf46015e (not skipped) and the build is Ready |
| A12 | Deployed acceptance | Paul | action `deployed_accept`, confirm_ref, expected_sha **`bf46015e2328422568ce25b7652ff556d666c960`**, worker_expected **`active`**, known_gaps empty | Every check ok (41 in the local rehearsal), cleanup done |
| A13 | 0122 (Realtime) | Paul | `apply`, `0122`, confirm_ref, authorize **`apply 0122 notifications realtime on staging`** | preflight ok, applied, postcheck ok |
| A14 | Record the stage | Main, a reviewed records-only PR into int | `.github/tests/website-stage-compat/deployed-stages.txt`: `staging=0122` | Database checks green |
| A15 | Temporary OTA branch rule | Paul (settings) | GitHub → Settings → Environments → **eas** → Deployment branches → Add rule, type Branch, name **`app/after-main`** exactly; change nothing else | Rule listed |
| A16 | OTA 2: check | Paul | Actions → *Mobile update* → from `app/after-main`: action `check`, app `staging`, platform `all`, approved_builds as above, group and message empty; approve **eas** | Both builds match; the run shows commit **7025b722**; nothing published. If `app/after-main` has moved past 7025b722, stop |
| A17 | OTA 2: publish | Paul | the same, action `publish`, message `0.7.0 OTA 2` | Published; **record the two new group IDs** (iOS, Android) from the summary |
| A18 | Phones load OTA 2 | Paul | On the iPhone 11 and the Galaxy A17: open, fully close, open again | Profile → About shows the OTA 2 update |
| A19 | Table tennis on | Paul (admin) | Website → Admin → **Sports** → Table tennis → **Turn on** | Table tennis listed as active; selectable for courts and games |
| A20 | Device session | Paul | The checklist "0.7.0 targeted device acceptance: Galaxy A17 and iPhone 11", one session | All items pass |
| A21 | Remove temporary rules | Paul (settings) | **eas**: delete the `app/after-main` rule. **staging-db**: delete the `rel/g2-worker-check` rule (G2 closed; the worker check is now on int) | Only the usual rules remain. Optional check: a run from `rel/g2-worker-check` is refused before any step |

**Status, 6 Dec ~15:20 UTC:**
- **Done:** A0, A1 (int `e8ace0e0`, tree a3d46523), A2 (check runs #312, #313).
- **A3:** done with Database backup #21 from **`db-backup-staging`**: 88 tables, 159 checks, 0 different, `RESTORE VERIFIED`. The A3 text above said `main`, and that was **wrong**: run #20 from `main` failed at the restore step.
- **A4–A9 and A13:** runs #314–#320 (0115, 0116, 0117, 0118, 0119, 0121, 0122). Each passed its preflight and postcheck. #320's post-apply checks passed (API, booking concurrency, security, payments, cancellation and refund).
- **Order deviation:** 0122 (A13) was applied **before** the website (A11–A12). It is harmless:
  - the deployed D3 does not use Realtime;
  - D3 at 0122 has only the 3 known photo refusals;
  - the installed app and OTA 1 have 0 missing at 0122. OTA 1 subscribes to Realtime on the player's own notifications, so it now receives those events, as designed.
- **A10:** done, workflow #321 (H1–H6 OK).
- **A11:** done 15:29 UTC. `staging-web` fast-forwarded 8e696abf → **bf46015e2328422568ce25b7652ff556d666c960** (tree a3d46523). Vercel: `courtbook-staging` "Deployment has completed" (15:30:08 UTC); `courtbook` (live) "Canceled by Ignored Build Step". The rollback push (79dd9a67, parent bf46015e, tree 52bb69f9 = D3) is still a fast-forward.
- **A12:** passed, workflow #322 (41 checks; independently verified).
- **A14:** #291 merged. `int` = **f701c52ea78f18e7079f562fd5f3fdbc5a3b97a7** (parents e8ace0e0 + 383caea0; only `staging=0122`). Push CI green on all four workflows; Vercel skipped both projects. `staging-web` stays bf46015e (int now differs from it by this record line only).
- **Next (each separately authorized):**
  1. Aux's fresh PR run on #279 (close and reopen). Its merge ref must have parents 7025b722 + f701c52e, `mobile` tree `9c3e7b33…`, and gate output `app-0122-0122` with 0/0/0/0.
  2. Then the OTA gate A15–A21.
- **Tree check after the merge:** use `int` as the candidate. `bash .github/tests/release-tree-evidence.sh int/pilot-26nov-staging deploy/d8-staging-candidate deploy/d8-staging-rollback`. The candidate-branch form now fails T5 by design, because the base has moved past the candidate.
- **OTA 2 for A16–A17:** 7025b722.

**Authorizations:**
- Paul's "authorized" for A1 and A11 lets Main act. Every other step is Paul's own run and approval.
- Photo uploads, real payments, push and production stay out of this sequence.

**If a step fails:** stop; do not retry by changing inputs. Report the run link. Rollback is §3, smallest layer first.
After A17, any rollback that goes below 0121 first needs OTA 2 back to OTA 1 on **both** platforms, confirmed on both
phones (§3 D3–D4).
