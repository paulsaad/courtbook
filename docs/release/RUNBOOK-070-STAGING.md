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
| OTA 2 | #279 `app/after-main` **9ef1dd4f** (tree 2960e398), verified by Main against candidate 6 |
| OTA 1 update groups | iOS `8d25bfab-b4ed-4582-a583-11534ed5e70d`, Android `de1cd94c-51c9-4aba-b963-65796f654ffc` (OTA 1's published groups, Aux's 5 Dec record; `rollback-to-previous` refuses platform=all: two runs, iOS then Android; emergency alternative: rollback-to-built-in) |

## 1. What depends on what (verified with the undo scripts and stage-compat)

| Client | Needs | After an undo of 0121 (rows and `notifications.rev` are kept) |
|---|---|---|
| Installed 0.7.0 (5360fc01), OTA 1 (f1918083) | nothing new | works (0 missing at every stage) |
| **OTA 2 (#279)** | **0121** | **4 functions missing**: `my_conversations`, `conversation_messages`, `mark_conversation_read`, `mark_notices_read_v`. Messages inbox, chat thread and notice marking fail; the inbox shows its "Couldn't check for new messages" state and never shows a conversation as read while unknown (Aux's design). Bookings, games and chat sending use no changed call (stage-compat). Aux to confirm the chat thread's exact screen |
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
   - **Production (later releases):** a phone that is never reopened keeps OTA 2 indefinitely. The gate is evidence, not time:
     - Sentry (or Expo's update insights) shows **no OTA 2 session for 24 hours** after the rollback was published;
     - or Paul explicitly accepts that remaining OTA 2 phones lose chat and Messages until they restart.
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

### Coming forward again after D
1. Re-apply 0121: the marker moves kept cursors **forward** to what was read through the legacy notices.
2. Postcheck Q9 (marker gone).
3. Website D8.
4. 0122.
5. **Only then** OTA 2 again.

## 4. Evidence this runbook rests on
- `mobile-stage-compat`:
  - OTA 1, the installed builds and #281: 0 missing at every stage 0114–0122;
  - #279: 7 missing at 0119 on a fresh build, 0 at 0121 and 0122.
- The undo probe on a 0122 build (`0122_down`, then `0121_down`) leaves exactly the 4 functions above missing; `notifications.rev` and its grant stay.
- Website stage-compat:
  - D8 at 0119: the same functions missing, so D8 goes back before the undo;
  - D3: fine at every stage.
- Tree evidence for the website refs: `.github/tests/release-tree-evidence.sh` (T1–T6 PASS).
