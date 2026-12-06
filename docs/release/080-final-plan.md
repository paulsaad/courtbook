# MatchSlot 0.8.0 — FINAL consolidated plan for independent review, revision 6 (Aux + Main, 6 Dec, late night): defects, read rules, booking confirmations, native push, app-icon badges, profile photos

**Status: for independent review (ChatGPT) before any implementation.**
- Nothing is implemented, merged, migrated, built or published.
- OTA 2 `7025b722` stays frozen; 0.7.0 is closed (A0–A21).
- **Revision 4** applies the initial independent review of revision 3: fully generic lock-screen texts (D10); acceptance split into guaranteed application behaviour and best-effort OS behaviour (§10); no read-state fallback for unmapped kinds (§2.2); timestamps treated as supporting evidence only (§2.1); photo dependencies explicit (§7).
- **PR #292 is the single authoritative plan.** This revision 3 absorbs Main's "implementation plan v3" (device secret, badge model with generations, booking confirmation exactly-once, no names in pushes). It also adds:
  - Paul's instructions of 6 Dec, late night: offline sign-out and ownership (§3.2), platform behaviour verified (§3.8), safety non-interference (§3.9), recommended product decisions (§0.3);
  - the updated register (§11).
- The club-management review is a **separate track**, outside 0.8.0 scope: project doc "Club management access in the native app: review and register".
- **Implementation (Main, PR #294, draft):** M1 as 0125 (expand) and 0126 (restrict). §8.1 R's preflight now verifies the website serving traffic; part G added.
- **Revision 6g (Main, on Aux's 6f head ff7bf0bf; final review of 6e, findings 1, 2, 4, 5 and the server half of 3), in small patches:** (5) Bell wording and register; (4) `lock_timeout` is per lock acquisition, no absolute bound, F8 added (§3.10); (3, server half) `cleared_at` and the count-independent clear set (§3.5); (2) confirmations recovered from committed bookings, with a ledger and a baseline (§1.1); (1) M1 expand → switch → restrict with a forward-only rollback (§8.1).
- **Revision 6f (Aux, on 6e head 4764ede8; final review of 6e):** finding 4 (bounded reconnects, §2.1 T3, §2.3 R3); finding 3 (tray clearing independent of the count, §3.5; server half [Main to confirm]); superseded §12 wording reconciled; register X1, X7, X9 updated. Findings 1, 2 and 5 are Main's.
- **Revision 6e (Aux, on Main's 6d head 19812e62):** M1 production investigation closed and Paul's release decision recorded (§8 step 12a, X12, §12 point 16).
- **Revision 6d (Main, on Aux's 6c head e9b1b62b):** Paul's Bell results (§2.1); Google Cloud runbook and cut-off function (§7, `docs/profile-photo/GCP-RUNBOOK.md`, `ops/gcp/billing-cutoff/`); M1 as an isolated change set with its own review (§8 step 4); point 15 answered with the website read inventory (§12).
- **Revision 6c (Aux, on Main's 6b head ded47b2f):** M1 legacy path closed at the database for every app version (§8 step 4 and 12a, §9, §12 point 15).
- **Revision 6a (Aux, on Main's revision 6 head da882879):** M1 made a mandatory 0.8.0 security fix with server enforcement (X12, §4, §8 steps 4 and 12a, §9, §10A, §12 point 14).
- **Revision 5 (Main)**, on top of Aux's revision 4, answers every open point of §12, and applies ChatGPT's review A1, A2, A4 and A5:
  - the Bell query corrected to Swedish time; timestamps treated as supporting evidence only (§2.1);
  - the website's concrete read-rule defects and their fix (§2.4);
  - badge dirty-marking made append-only, so it can never make a booking wait (§3.5, §3.9);
  - photo costs (§7).

  Every former **[Main to confirm]** point is answered in §12.
- **Revision 6 (Main)** records Paul's decisions (§0.3) and answers the independent review of revision 5:
  1. bounded lock behaviour with fault injection (§3.10);
  2. a delayed forget can never remove a newer binding (§3.2, O12);
  3. the exposure bound includes queued pushes and their TTL (§3.2);
  4. unique logical jobs are distinguished from external delivery (§3.11);
  5. read provenance: restricted access, minimal data, enforced retention (§2.1).
- Code facts were checked on int `f701c52e` (0115–0122), OTA 2 `7025b722`, OTA 1 `f1918083` and the builds' bundle `5360fc01`.

## 0. Decisions

### 0.1 Paul's decisions (6 Dec)

| # | Paul's decision | Effect on the plan |
|---|---|---|
| P1 | Missing Bell badge: **Option A**. A join request counts as read only when it is actually visible; new requests are highlighted. **Confirm the root cause with Main first** | Replaces Main's D8 recommendation ("viewing a game clears it"). §2 |
| P2 | Fix the false offline warning; keep every genuine check and booking/payment protection | §5 |
| P3a | No chat message text in push previews | As Main's D4 |
| P3b | Every successful booking gets one confirmation, **including pay-at-the-club** | 0123 (§1) as Main designed |
| P3c | **Three** preferences: Messages, Games, Bookings | Replaces Main's D6 (two switches) |
| P3d | Turning push off never turns off in-app notices | The preferences filter push sends only, never the notices |
| P3e | Icon badge = unread conversations + unread non-chat notices | As Main's badge (`unread_notice_counts`) |
| P3f | Group chat notifications, **without suppressing later unread messages** | Main's 30 s throttle gets a trailing send. §3.4 |
| P3g | Unread state synchronised **across devices** | Moves Main's D7 (silent badge sync) **into 0.8.0**. §3.5 |
| P3h | Correct tap navigation | §3.3 |
| P3i | Secure tokens, account switch, sign-out, deletion | §3.2 |
| P4 | Fix the Android Profile status-bar overlap | §6 |
| P5 | Profile-photo activation in the plan | §7 |
| P7 | Notices are read only when **their content** was seen, not because a screen is open. Activity clears only rows seen. Reconnection refreshes both counters. A failed count keeps the last valid counts. Diagnostics hold no private data. The offline fix keeps booking safety | §2.2 |
| P8 | An older version marked read never clears a newer one. Visibility timers run only in the foreground on the active screen. No duplicate subscriptions, overlapping requests or uncontrolled retries. The website behaves the same | §2.3–2.4 |
| P9 | Offline sign-out, switching, delayed and out-of-order pushes, tray cleanup, token changes, shared phones, deletion; platform behaviour verified; no interference with booking, cancellation or payment | §3.2, §3.8, §3.9 |
| P6 | **One 0.8.0 release**; an intermediate OTA 3 only for a critical defect | Option A, the offline fix and the status bar go into 0.8.0, not an OTA. None is critical: no booking, payment or data risk |

### 0.2 Differences between the drafts, settled here (Main v3 + Aux revision 2)
| Topic | **Final** | Why |
|---|---|---|
| Device identity | **Main's installation model**: an app-generated installation id plus a **device secret** (stored hashed on the server, kept in the phone's secure storage). `register_push_device(installation, token, platform, build)` → `{device_secret, badge, g}`; `forget_push_device(installation, device_secret)` works **without a session** | A sign-out wipes the session, so a forget that failed offline can only be retried with a secret that is independent of the account. Aux's earlier "retry under the old session" was wrong |
| Payload | `{v:1, t:"n", id, r, k, b?, m?, p, g}` notice · `{v:1, t:"c", m, s, p, g}` chat · `{v:1, t:"r", p, g, badge, clear:[{n, r} or {c, s}]}` badge sync | Main v3's shapes, plus `r` (the notice version, for R1). IDs only |
| Game's court-booking confirmation opens | **Booking details** | Paul's routing rule |
| Lock-screen texts (all kinds) | **Completely generic** (D10): title "MatchSlot"; body "You have a new message.", "You have a game update." or "You have a booking update." Grouped chat: "You have new messages." | Paul (initial review of revision 3): no names, message content, amounts, sport, court, location, game date or time. Details stay inside the signed-in app |
| Chat throttle | One alerting push per conversation per 30 s, with a **trailing send**: never drops a later message | Paul |
| Badge sync | Main's generation model (§3.8), plus **badge syncs sent with TTL 0** so they never displace a stored alert (§3.9) | Removes Main v3's §7.3 trade-off |
| Photo pushes | None | 0117 answers at upload |
| Preferences | Messages, Games, Bookings; push only | Paul |

### 0.3 Product decisions: approved by Paul (6 Dec, late night)
| # | Decision | Status |
|---|---|---|
| D1 | **No** notice or push for the player's **own** cancellation; the app confirms it on screen at once. **Club cancellations always notify** | **approved** |
| D3 | Amount, currency and payment status **only inside the app** (Activity and booking details), never in a push | **approved** |
| D10 | **Completely generic lock-screen texts:** "You have a new message." / "You have a game update." / "You have a booking update." No name, message content, amount, sport, court, location, game date or time | **approved** (supersedes D9) |
| L1 | The unavoidable **offline sign-out limitation** (§3.2), with the documented safeguards O1–O7 and O10–O12 and the exposure bound stated there | **accepted** |
| V1 | **Plan** the isolated Google Vision project, budget alerts and the automatic billing cut-off (§7). The budget alert is **not** a hard spending cap | **planning approved**; nothing configured |

## 1. Booking confirmation (migration 0123, Main; backend only)

Main's design stands:
- a deferred at-commit trigger writes **one** `booking_confirmed` per booking (unique partial index, insert-once, outbox fallback, never fails a booking or payment);
- it carries `booking_id` only (Paul's routing rule: a game's court booking also opens the booking);
- **exactly one notice** (a database row, not a push), including the retry queue: unique partial indexes on `notifications` and `notice_outbox`, insert-once delivery, and client retries returning the same booking (Main v3 §2);
- **in-app text** (Activity, booking details): court, day, time, club, **amount, currency and payment status** ("Pay $20 at the club", "Service fee $2 paid", "Paid $22 (demo payment)");
- **push text** (lock screen, D10): "You have a booking update." Nothing else.

### 1.1 Recovery from committed bookings (revision 6g; independent review, blocker 2)

**The gap:**
- The notice and its outbox fallback are both written inside the booking's transaction, each exception-guarded so the
  booking always commits.
- If **both** fail, nothing records that a confirmation is owed.
- The push sweep (§3.10 B2) only derives work from notices that exist, so it cannot help.

**Design: the booking is the source of truth.**

| Part | Rule |
|---|---|
| **Confirmation ledger** | `booking_confirmations (booking_id primary key, created_at, via)`, with `via` one of `commit`, `outbox`, `recovery`. No foreign keys (never waits). |
| **One insert function** | Every path (the at-commit trigger, outbox delivery, recovery) calls `confirm_booking_notice(booking)`. In **one** exception-guarded block it inserts the ledger row `on conflict do nothing`, and inserts the notice only if the ledger row was new. Ledger and notice succeed or fail together. |
| **Why a ledger, not "no notice yet"** | Players can delete their own notices (`0042`). Recovery keyed on "the notice is missing" would re-create a deleted confirmation. The ledger keeps exactly one confirmation per booking for good. |
| **Outbox** | The ledger row is written when the outbox **delivers**, not when it queues. An outbox row that ends `dropped` leaves no ledger row, so recovery still covers it. |
| **What is owed** | A booking that is **all** of: `confirmed` now; has a `player_id` (guest desk bookings have no recipient); starts in the future; was created in the last 14 days and more than 2 minutes ago (grace for the commit and outbox paths); has no ledger row; has no outbox row still `pending`; is not in the baseline; and whose recipient's account is not closing. |
| **No historical notices** | Migration 0123 records `confirmation_baseline`: every booking already `confirmed` at the moment 0123 is applied (one insert-select that only reads `bookings`). These never get a confirmation. A booking that was a hold at that moment and is confirmed later is not in the baseline, so it gets one. Cancelled and past bookings never get one. |
| **When** | Independent of push (`PUSH_ENABLED` can stay off). Two triggers: (1) `recover_booking_confirmations(50)` runs in the existing 15-minute worker, next to `deliver_pending_notices` (`src/lib/notices/retry.ts`, schedule `7,22,37,52`); (2) `deliver_my_notices()`, already run at each player's count read, also recovers **that player's own** owed confirmations. In the double-failure case, the confirmation appears at the player's next count read (the app polls every 30 s), and at most about 17 minutes late otherwise. |
| **Never touches money or bookings** | Recovery only `select`s from `bookings`: no `FOR UPDATE` or `FOR SHARE`, so no row locks on bookings. It writes only `booking_confirmations` and `notifications`, through the same function, with 0119's NOWAIT lock on the recipient's profile row; if that row is busy, it skips the booking until the next run. Session: `lock_timeout 1s`, `statement_timeout 10s`. It has no path to payments, credit, fees or payouts. |
| **Health** | Every recovered confirmation means both earlier paths failed. It is counted in the health check (24 h), and Sentry gets the code only. |

**Tests (database suite, deterministic fault injection as in 0119/0121):**

| # | Case | Must hold |
|---|---|---|
| C1 | Notice insert fails (injected) | the outbox delivers; exactly one notice; ledger `via = outbox` |
| C2 | Notice insert **and** outbox insert both fail | the booking (or payment confirmation) commits. Recovery creates exactly one notice (`via = recovery`). The booking and payment rows are byte-identical before and after recovery (row hashes) |
| C3 | Two recoveries at once, and recovery racing outbox delivery | one ledger row, one notice |
| C4 | The player deletes the confirmation, then recovery runs | nothing re-created |
| C5 | Bookings in the baseline; past bookings; cancelled bookings; guest bookings | nothing created |
| C6 | A hold existing when 0123 is applied, confirmed afterwards | exactly one confirmation |
| C7 | The recipient's profile row held `FOR UPDATE` (as `hold_slot` does) | recovery skips without waiting; the next run delivers |
| C8 | Static: recovery's dependencies (`pg_depend`) and body | no write to `bookings`, `payments`, credit, fee or payout tables. The booking race suites give identical results with recovery running |
| C9 | An online (demo) payment confirming a hold | exactly one confirmation, with the payment line |
| C10 | Recovery with push switched off (`PUSH_ENABLED` off, no `pg_net`) | recovery still runs from the worker and from the player's count read |

**Aux's compatibility answer to Main (verified in code):**

| App | `booking_confirmed` with `booking_id`, no `match_id` | Marked read |
|---|---|---|
| OTA 2 `7025b722` (installed now) | Opens `/booking/[id]` | The booking screen marks its own notices (`useMarkGameRead(…, "booking")` by `booking_id`, chat excluded). Activity marks what it shows |
| OTA 1 `f1918083` (rollback target) | Opens Bookings (the list) | Activity marks what it shows |
| Builds' own bundle `5360fc01` | Shown in Activity, not a link | Activity marks what it shows |

So 0123 needs no app change. Paul wants one consolidated 0.8.0 release, so 0123 is applied with the 0.8.0 backend candidate (§8), unless Paul decides to release it earlier on its own authorization.

**Device check:**
1. Book pay-at-the-club.
2. Exactly one Bell notice, with the payment line.
3. Tapping it opens the booking.
4. The Bell clears.

## 2. Missing Bell badge and read rules

### 2.1 Missing Bell badge: intermittent (Paul's repeat at 18:40 passed); SQL investigation completed, screen not established
Paul repeated the test at 18:40 and everything worked: the Bell badge, the unread row in Activity, and the tap to the game. So the server writes the notice correctly. The first failure is **intermittent**, and the investigation covers refresh timing, connectivity recovery and races. Notice creation is not assumed to be broken.

**Every path that can leave the Bell without a number** (checked in the OTA 2 code, 7025b722):

| # | Path | Symptom | Duration |
|---|---|---|---|
| T1 | **Marked read by a visible screen.** The game page marks its game's notices whenever the count changes. The page is open right after "Post game" or reopened on return to the app. Activity marks everything it lists | No number at all; the Activity row has no red dot | Permanent (it is read) |
| T2 | **Reads paused by a false "offline" display** on reopening (A20 issue 2). While "offline" shows, React Query pauses every read, including the counts, the 30 s poll and the reads that Realtime triggers. They run when the display returns online | No number until the warning clears | Seconds, up to the next connection check |
| T3 | **Realtime gap on return.** The channel is closed in the background and re-opened on return (needs socket connect, auth and join). Postgres changes have no replay. A notice committed after the return-time count read but before the channel is joined is missed | No number until the next poll | Up to 30 s |
| T4 | **A failed count read** keeps the last good number (0 before the request) | No number until the next success | Up to 30 s |
| T5 | **Notice queued by the server** (the organiser's profile row busy at that instant, 0119). It is delivered at the organiser's next count read | No number until then | Up to 30 s |

**Ruled out by test:**
- **A channel re-use race** when the app goes inactive and active quickly. Realtime-js can return an existing channel of the same name; the worry was that it returns one still closing, leaving no subscription.
- Reproduced against a local fake Realtime server with the installed realtime-js 2.119: a leave whose answer is delayed 2 s, then a return after 0.3 s. Version 2.119 closes and drops the old channel at once, and the new one joins normally.
- It becomes a regression test, so a library upgrade cannot bring it back unnoticed.

**Only T1 gives "never a number". T2–T5 delay it by seconds to about 30 s.**

**Classification: intermittent. Root cause not yet declared** (Paul, 6 Dec, late night). It waits for Main's corrected database investigation.

**Evidence (Paul):**

| Test | Time | Bell badge | Activity red dot | Other |
|---|---|---|---|---|
| 1 | request ≈ **18:23** | none | **none** (already read when Activity opened) | "offline" warning at **18:24**; which screen was open is not known |
| 2 | **18:40** | yes | yes | the tap opened the game |

**Database results (Paul, 6 Dec, late night; corrected Swedish-time query):**

| Test | Created | Read | Created → read | In the same mark-read | Version | Queued rows |
|---|---|---|---|---|---|---|
| 1 (failed) | **18:22:14** | **18:22:24** | **10 s** | 1 notice, 1 game | 1 | 0 |
| 2 (passed) | 18:39:53 | 18:40:07 | 14 s | 1 notice, 1 game | 1 | 0 |

What this establishes (Main), and what it does not:
- **The server side worked both times.** Each notice was written once (version 1), never queued (T5 ruled out for these
  rows), and each was read by a mark-read that covered exactly one notice of one game.
- **That does not show which screen marked it (revision 6g; correction of 6d).** A single-notice mark fits a game page,
  but also Activity or the website's Bell page when that notice was the only unread row they showed, or another session
  of the same account. 6d's "a single-game view, not a list view" overstated it.
- **Test 1 was read 10 s after creation, before the 18:24 reopening.** The earlier candidate "marked on the 18:24
  reopening" does not fit. T2–T4 delay a number but never mark anything read, so they cannot explain it either.
- **A mark-read call from a signed-in session of the organiser marked it within 10 s, before Paul looked at the Bell.**
  Candidates, none excluded by the data:
  - the organiser's app game page or Activity, if either was in front then;
  - the website's game page or Bell page, open in a browser signed in as the organiser;
  - another device signed in as the organiser.
- In test 2 the same kind of mark took 14 s, after Paul's own tap. So 10 s fits a screen in front at the time; it does
  not fit a delayed refresh, which never marks anything.
- **Not established: which client or screen.**
- **Still possible until about 13 Dec, 18:22 Swedish time (optional, read only):** Supabase keeps API gateway logs for
  7 days. They can show **which client** sent the mark-read at 17:22:24 UTC: the iPhone app, the Galaxy app or the
  website server (still not which screen). Supabase → the staging project → **Logs** → **Logs Explorer** → paste and
  run:
  ```sql
  select timestamp, r.method, r.path, h.user_agent
  from edge_logs
  cross join unnest(metadata) as m
  cross join unnest(m.request) as r
  cross join unnest(r.headers) as h
  where r.path like '%mark_notices_read%'
    and timestamp between '2026-12-06T17:22:10' and '2026-12-06T17:22:40'
  order by timestamp
  ```
  One row is expected. Send Main its `user_agent`. If the editor rejects a column name, send the error; Main adjusts.
- **The 0.8.0 fixes are unchanged:**
  - Option A (§2.2) covers the app game page;
  - §2.4 (`SeenMarker`) covers the website game page;
  - read provenance (0124) records `via` and the session for any future case.

- Only a mark-read sets `read_at`:
  - a visible game page (T1);
  - an earlier Activity visit;
  - another session of the same account (the website, or the other phone signed in as the organiser).
- T2–T5 delay a number but never make a notice read.
- **What can set `read_at` (revision 4, ChatGPT's A2):** a `mark_notices_read_v` call from any signed-in session of that account. That includes the app's game page or Activity, the website's game page or Bell page (both mark on page load today, §2.4), or another phone.
- **The timestamps are supporting evidence, not proof of the screen or device.**
  - The database records when a notice was read, and which notices were marked in the same transaction (identical `read_at`).
  - It does not record which session, device or screen marked them.
  - A "1 notice, 1 game, seconds after the 18:24 reopening" pattern fits the app's game page, but equally an open website game page or another device.
  - Main's earlier hypothesis that the app's game page did it is therefore a **candidate, not a conclusion**.
- **Stronger evidence (optional):** Supabase's API gateway logs (7 days) show the time and user agent of each `mark_notices_read_v` request. The iPhone app, the Galaxy app and the website's server differ, so the logs show **which client** marked it, still not which screen.
- **Which screen** can only come from app-side diagnostics, which 0.7.0 does not record. 0.8.0 adds them (below), plus read provenance (below).
- **The 18:23 cause cannot be proven retrospectively.** The fixes below cover every candidate.
- **The tests were run in Sweden.** All times are Europe/Stockholm (UTC+1 in December).
  - **Correction:** Main's v3 query filtered 18:00–19:00 at a fixed +02:00 (Beirut). That is 17:00–18:00 in Sweden, so it would have **missed both requests**.
  - Corrected query below. It was tested on a local replica built from int `f701c52e`. It only reads, and returns times and counts (no names, e-mails, messages or IDs).

**How Paul runs it:** Supabase → the **staging** project → **SQL Editor** → **New query** → paste → **Run** → send a screenshot.

```sql
-- MatchSlot staging, READ ONLY: this only reads (select); it changes nothing.
-- Join requests created on 6 Dec 2026 between 17:30 and 19:30 Swedish time (Europe/Stockholm).
-- Shows times and counts only: no names, e-mails, messages or IDs.
with test_window as (
  select timestamp '2026-12-06 17:30' at time zone 'Europe/Stockholm' as t0,
         timestamp '2026-12-06 19:30' at time zone 'Europe/Stockholm' as t1
)
select to_char(n.created_at at time zone 'Europe/Stockholm', 'HH24:MI:SS')   as created_sweden,
       to_char(n.read_at    at time zone 'Europe/Stockholm', 'HH24:MI:SS')   as read_sweden,
       round(extract(epoch from (n.read_at - n.created_at)))::int           as seconds_until_read,
       n.rev                                                                 as version,
       (select count(*) from notifications m
         where m.profile_id = n.profile_id and m.read_at = n.read_at)        as read_in_same_transaction,
       (select count(distinct m.match_id) from notifications m
         where m.profile_id = n.profile_id and m.read_at = n.read_at)        as games_in_same_transaction,
       (select count(*) from notice_outbox o
         where o.kind = 'join_request' and o.match_id = n.match_id
           and o.created_at between n.created_at - interval '2 minutes'
                                and n.created_at + interval '2 minutes')     as queued_rows
  from notifications n
  cross join test_window w
 where n.kind = 'join_request'
   and n.created_at >= w.t0
   and n.created_at <  w.t1
 order by n.created_at;
```

**Reading it (consistent with / not consistent with; never a verdict on the screen):**

| The 18:23 row shows | Consistent with | Not consistent with |
|---|---|---|
| one notice, one game in that transaction (the result for both tests: read 10 s and 14 s after creation) | any mark-read that covered only that notice: a game page; Activity or the website's Bell page if it was the only unread row shown; another device | a late refresh (T2–T5), which never marks |
| several games in the same transaction | a list view: the app's Activity, or the website's Bell page | a single game page |
| read empty | the row was unread: the missing dot would then be a separate display defect | any mark-read |
| `queued_rows` > 0 | the retry queue was involved (T5) | — |

**Read provenance for future incidents (Main, 0124; revision 6: restricted, minimal, enforced retention):**

| Requirement | Design |
|---|---|
| **Separate, closed store** | A table `notice_read_audit` (notice id, account id, read time, session id, via). It is **not** stored on `notifications`, so the player's own row reads (RLS "own read") can never return it. RLS is on with **no policy**, and there are **no grants** to `anon` or `authenticated` |
| **Who can read it** | Only the service role, through one function `notice_read_trace(p_notice)`, run by Main in a read-only, authorized staging or production workflow for a named incident. No website or app screen, no export, no admin page |
| **Minimal data** | One row per notice **actually marked** by `mark_notices_read_v`: `via` (one of five fixed codes: `app-game`, `app-booking`, `app-activity`, `web-game`, `web-bell`) and the auth **session id** (a UUID, so the device can be matched while that session exists). **No** IP address, user agent, device model, location, screen content or other account. Nothing is written for chat (its cursor is separate) |
| **Enforced retention** | **30 days.** The 15-minute scheduled worker deletes rows older than 30 days in batches. `push_health` and the postcheck **fail** if any row is older than 31 days. Rows are deleted at once with the account (closing pipeline). Encrypted backups keep their own 30-day limit (`db-backup`), so no copy outlives about 60 days |
| **Writes never block reads** | The insert runs inside `mark_notices_read_v` (a reader's own action, never a booking or payment). It is exception-guarded with `lock_timeout 100ms`; a failed audit insert never fails the mark |
| **Compatibility** | `read_via` is an optional parameter with a default. The function is replaced (dropped and re-created) rather than overloaded, so OTA 1, OTA 2 and the installed builds, which send only `p_items`, keep working (stage-compat) |
| **Privacy text** | The privacy policy's "operational logs" section names it: read events, 30 days, for troubleshooting only (counsel) |

- 0124 also revokes the leftover direct `update (read_at)` grant on `notifications` (0103). Clients could otherwise mark read without version safety or provenance. No shipped client uses it (checked: `5360fc01`, `f1918083`, `7025b722`, website).
- **Tests:**
  - `anon` and `authenticated` cannot select, insert, update or delete `notice_read_audit` (privilege probes);
  - the player's own notice rows never include provenance;
  - only `notice_read_trace` as service role returns it;
  - rows older than 30 days are deleted by the worker;
  - the 31-day check fails on an injected old row;
  - account closing removes them;
  - a failing audit insert leaves the mark committed.
- **The fixes below are planned whatever the result**: each closes a path that can occur.

**Fixes in 0.8.0 (all small, app only):**
- **T1:** Option A (§2.2).
- **T2:** the offline fix (§5). Also, a return to the app that shows "offline" re-reads the counts as soon as the display returns online. That already happens: `refetchOnReconnect` covers it.
- **T3:**
  - watch the Realtime channel's status;
  - on **SUBSCRIBED**, re-read the counts, Activity and the inbox once (closes the gap);
  - on **CHANNEL_ERROR / TIMED_OUT / CLOSED** while the app is in front, re-join with a **bounded** backoff sequence (1, 2, 5, 10, 30 s: five attempts), then **stop**. A new sequence starts only on a restart trigger (§2.3 R3). Meanwhile the normal 30 s count poll is the fallback.
- **T4:** after a failed count read, retry after 5 s (then the normal 30 s), instead of waiting a full poll.
- **T5:** server side, unchanged. The 30 s poll and the Realtime INSERT on delivery cover it.
- **Diagnostics (test builds only, privacy-safe), added to Profile → Test tools → Connection log:**
  - Realtime status changes;
  - each count read (start, numbers, failure);
  - each mark-read (scope, how many, outcome).

  No IDs or names. A screenshot then explains any future occurrence.

**Regression tests (jest):**
- T1: Option A cases.
- T2: a paused count read resumes when online is shown.
- T3: SUBSCRIBED triggers the catch-up read; an error re-joins with the bounded sequence and then stops; each restart trigger starts exactly one new sequence; no re-join in the background or after sign-out; while given up, the 30 s poll keeps the counts correct.
- T4: the retry after 5 s.
- The real realtime-js pause/start sequence (the reproduction above).

### 2.2 Read rules: read only what was actually seen (Paul's requirements, 6 Dec evening)

**Rules (app; website to match, Main):**
1. **No notice is marked read because a screen is open.** A notice is marked read only when the content it is about has been **on screen**:
   - at least half visible;
   - for about 1 s;
   - app in front;
   - same account.
2. **Content shown per notice kind** (the game page):

   | Kinds | Read when this is visible |
   |---|---|
   | `join_request` | that requester's row in "requests waiting" |
   | `join_accepted`, `join_declined`, `player_removed` (the player's own status) | the status card at the top of the game |
   | `player_joined`, `player_left`, `match_full_waiting` (organiser) | the players section |
   | `match_cancelled` | the "Cancelled" banner |
   | `booking_moved`, `booking_unlinked`, `court_resolved`, `court_lost` | the court and time section |

   - **A kind not in this map is never marked read by the game page.** It is read only when its own row is seen in Activity, or its own content once a mapping is added. New kinds must be added to the map, with a test, before they are marked anywhere other than Activity.
   - **Booking page:** booking notices are read when the booking summary is visible.
   - **Chat:** unchanged (the read-through of the newest message on screen).
   - **Requests** are matched by `actor_id` = the requester (set and readable: confirmed, §12.2).
3. **Activity never clears what was not seen.** Only rows that have been on screen (list viewability, same threshold) are marked. Rows below the fold stay unread, with their red dot, until scrolled into view. Opening Activity alone clears nothing else.
4. **Highlight:**
   - a notice that is still unread when its content first appears, or arrives while it is shown, gets a "New" label and an emerald edge for that visit;
   - a light haptic for an arriving join request.
5. **Exactly what was shown:** marked as (id, rev), as today; a version refreshed since stays unread.

**Counters:**
6. **Reconnection refreshes both counters at once.** A single `unread_notice_counts()` read happens on each of:
   - the display returning online;
   - Realtime **SUBSCRIBED**;
   - the app returning to the front.

   Both the Bell and Messages come from that one call.
7. **A failed count read keeps the last valid counts** (never a guessed 0). Before any answer, no number is shown. After a failure: a retry after 5 s, then the normal 30 s poll.

**Diagnostics (test builds only):**
8. **Fields allowed:**
   - times;
   - event names (foreground, report, shown, realtime status, count read, mark read);
   - yes/no values;
   - the two counts;
   - the scope name (game, booking, chat, activity);
   - how many were marked;
   - outcome codes.
9. **Never logged:**
   - IDs (notice, game, booking, user);
   - names, message text, emails or phone numbers;
   - tokens or keys;
   - URLs.
10. In memory only (last 40 events), never sent anywhere; shown under Profile → Test tools for a screenshot.
11. A unit test checks every log entry against the allowed fields.

**Offline fix safety (§5):**
12. Reservation, cancellation and payment still check the **strict** connectivity signal immediately before sending, and re-check on reconnection, exactly as today. These paths are not touched.
13. A real loss of connection outside the 3 s resume window still shows the warning at once and stops sending.
14. Tests prove both; the existing booking-safety suites stay unchanged and green.

**Regression tests for §2.2 (jest):**
- An open game page with the request row off screen → stays unread.
- Scrolled into view for 1 s → marked (id, rev).
- Activity with 30 notices, 8 on screen → only those 8 marked; scrolling marks the next ones.
- A notice arriving while its row is visible → marked after 1 s and highlighted.
- Background or another account → nothing marked.
- Reconnect → exactly one counts read, both numbers updated.
- A failed read → last counts kept, retry after 5 s.
- Diagnostic entries contain only the allowed fields.
- Booking, cancel and pay guards unchanged when offline.

### 2.3 Safety requirements for read state, timers and reconnection (Paul, 6 Dec night)

**R1 — An older version marked read never clears a newer one.**
- **Server (exists, 0121):** `mark_notices_read_v` marks only an exact (id, rev). A notice refreshed since is returned as `stale` and stays unread.
- **App cache:** only the exact `id@rev` that the server marked is set read. A newer version that reached the cache during the call stays unread (as on 7025b722).
- **Visibility timers:** a timer is bound to the (id, rev) on screen when it started. If the notice is refreshed while the timer runs, the timer restarts for the new version.
- **Delivered notifications:** a clear request (a local read, or a silent sync) carries `r`, the rev that was read. The phone removes a delivered notification only if its own `r` ≤ that rev. A newer push for the same notice stays.
- **Badge:** always the server's count after the read, never computed by subtracting on the phone.
- **Push send:** the claim re-checks that the notice is still unread **at its current rev**. A send for an older rev that was overtaken is replaced by the newer one: unique per (device, notice, rev), collapse id per notice (confirmed, §12.7).
- **Website:** the same exact-version marking (§2.4).

**R2 — Visibility read timers run only in the foreground, on the active screen.**
- A timer starts only while all of these hold:
  - AppState is `active`;
  - the screen is focused;
  - the content is at least half visible;
  - the signed-in account is the one the screen was opened for.
- It is cancelled at once on any of:
  - background or `inactive`;
  - blur or navigation;
  - scrolling out of view;
  - sign-out or an account switch;
  - unmount.

  A later return starts it from zero.
- No timer survives its screen. Nothing is marked from a cached list after a return: the content must be shown again.
- **Website:** `document.visibilityState === "visible"`, window focused, and an IntersectionObserver; the same 1 s.

**R3 — No duplicate subscriptions, overlapping requests or uncontrolled retries.**

| Mechanism | Rule |
|---|---|
| Realtime channel | **At most one per signed-in account.** A guard holds it; a new one is created only after the old one is removed (awaited); a unique topic suffix per start. Re-join on error is **single-flight**, with **one bounded sequence** per trigger: 1, 2, 5, 10, 30 s (five attempts, about 48 s), then **stop**; no indefinite loop. **Restart triggers** (each starts a fresh sequence, unless one is running): the app returning to the front; the connectivity display returning online; a sign-in or account switch; a count read that **succeeds after a failed one** while the channel has given up (the server became reachable again). **Paul, 6 Dec (implementation authorization): a routine successful poll never restarts it** — only that failed → succeeded transition, at most once per given-up period and at most 3 times per foreground period (#295, tested: 10 minutes of failing channel with successful polls → one sequence; 30 minutes of flapping → capped). **Fallback while given up:** the normal 30 s count poll in the foreground (one read per 30 s, folded with the other triggers), so the Bell and Messages stay correct without Realtime. Everything stops in the background, on sign-out and on an account switch (before the new account's start). Regression test with the real realtime-js |
| Unread counts | One query key; concurrent reads de-duplicated. Triggers (return to front, reconnect, SUBSCRIBED, Realtime events, poll) are folded: at most one read in flight; a trigger during a read gives **one** follow-up read, never a queue |
| Count read failure | Last valid counts kept. Retry after 5 s, then the normal 30 s poll. The retry is a single timer, replaced, never stacked |
| Mark-read | Single-flight per screen (as now); bounded retries at 2, 8, 30 s, then stop until the next trigger. Never retried in the background or for another account |
| Push registration | Single-flight; on sign-in, token change and launch. A failure is retried at the next launch or token change, not in a loop |
| Forget after an offline sign-out | Stored with the device secret; retried single-flight **when the connection returns** while the app runs, and at each launch before anything else, with backoff 2, 8, 30 s per attempt run, then waits for the next reconnect or launch. Never a loop (§3.2 O2) |
| Connectivity re-check | One re-ask per grace window; a newer report cancels the old question (as now) |
| Server sender **[Main]** | Unique sends; capped retries with backoff, then escalation to health. The wake and the cron cannot double-claim (`SKIP LOCKED`). Badge updates coalesced per account |

**Tests:**
- R1:
  - rev 1 marked while rev 2 arrives → rev 2 unread in the cache, on the server and in the notification shade;
  - a clear for rev 1 keeps a delivered rev 2.
- R2:
  - background, blur, scroll-out and account switch each cancel the timer;
  - no mark after a return without re-showing.
- R3:
  - repeated active/inactive toggling → exactly one channel;
  - a burst of 10 triggers → at most 2 count reads;
  - a failing server → the retry schedule exactly as specified, then it stops (Realtime: five attempts per trigger; mark-read: three; forget: three per run), with polling as the only repeating activity;
  - a channel that keeps failing for 10 minutes in the foreground → exactly one sequence per restart trigger, never more, and the counts stay correct through the poll;
  - no retries in the background.

### 2.4 Website: the same read-state behaviour (Main; confirmed, revision 5)

**Today (int `f701c52e`) the website marks on page load, not on sight. These are defects against §2.2:**

| # | Where | What it does today |
|---|---|---|
| W1 | `src/app/notifications/page.tsx:20-22` (the Bell page) | the **server render** marks every unread notice among the latest 50, including rows below the fold, before anything is shown |
| W2 | `src/app/matches/[id]/page.tsx:50` → `markGameNoticesRead` (`src/lib/noticeRead.ts:16`) | the **server render** of a game page marks all of that game's unread non-chat notices, **including join requests**, whatever is on screen (the website's equivalent of T1) |
| W3 | `src/app/matches/[id]/NoticesRead.tsx` | tells the tab bar what the server marked; it does not decide anything |

**Change (Main, in the 0.8.0 candidate):**
1. **Server renders mark nothing.** W1 and W2 are removed. `markGameNoticesRead` is deleted. The pages only read.
2. **One client component, `SeenMarker`, used by the Bell page and the game page:**
   - each notice's content (the §2.2 per-kind map) is observed with an `IntersectionObserver`, threshold 0.5;
   - a 1 s timer starts only while `document.visibilityState === "visible"` and `document.hasFocus()`, and only for the signed-in user the page was rendered for (re-checked from the browser session before marking);
   - the timer is bound to the notice's (id, rev). It is cancelled on blur, on the page being hidden, on scrolling away, on navigation and on a sign-out or account change (R2);
   - marks are batched and sent as exact (id, rev) with `mark_notices_read_v` (`read_via` `web-bell` or `web-game`). Single-flight, with retries at 2, 8 and 30 s while visible, then stop (R3);
   - a newer rev that arrives during the call stays unread (R1).
3. **Join requests** on the game page are read only when the requester's row in "requests waiting" was seen (organiser view). They are matched by `actor_id`, which is already set by `notify` and readable by the recipient (checked).
4. **Counters:** the tab bar re-reads both counts at once on `visibilitychange` → visible, on `online`, and on Realtime SUBSCRIBED. One channel per tab (already keyed on the account, `TabBar.tsx`). The last valid counts are kept on failure, with a retry after 5 s.
5. **Highlight:** unread items get the "New" label for that visit, as in the app.

**Tests (vitest + jsdom, with mocked `IntersectionObserver` and visibility):**
- the server render marks nothing;
- a row below the fold stays unread until scrolled into view for 1 s;
- a hidden tab, a blur or an account change cancels the timer;
- exact (id, rev): a newer rev stays unread;
- a join request is read only by its row, not by opening the game;
- a burst of triggers gives at most 2 count reads.

**Contract:** one "read rules" section in `docs/notifications/CONTRACT.md`, referenced by both clients' tests.

**Acceptance:** §10 "Read rules" run on the website and the app together. Neither client clears what the other still shows as unread.

**Effort:** about 1 day of Main's work, inside the 3–3.5 days in §8.

## 3. Push notifications and icon badges (0.8.0)

### 3.1 Interface (converged: Main v3 + R1; confirmed, §12.5)

| Call / object | Shape | Who | Notes |
|---|---|---|---|
| `register_push_device(p_installation, p_token, p_platform, p_build)` | → `{device_secret?, badge, g}` | app, signed in | Binds the installation to the caller, taking it from any previous owner in one statement, and records the auth session id. Returns a new device secret on **every bind** (sign-in, re-sign-in as the same account, switch, reinstall), never on a heartbeat (O12). Also the launch and foreground **heartbeat** (re-bases the badge) |
| `forget_push_device(p_installation, p_device_secret)` | void | app, **no session needed** | Checks the secret against its stored hash; idempotent |
| `push_preferences()` / `set_push_preferences(p_messages, p_games, p_bookings)` | booleans, default true | app, signed in | push only |
| `unread_notice_counts()` | `{notices, messages}` (0121) | app | the in-app counters |
| Notice push | `{v:1, t:"n", id, r, k, b?, m?, p, g}` | sender | booking kinds → `/booking/[b]`; game kinds → `/game/[m]` (a join request opens with the requests in view) |
| Chat push | `{v:1, t:"c", m, s, p, g}` | sender | `/chat/[m]` |
| Badge sync | `{v:1, t:"r", p, g, badge, clear:[{n, r} or {c:m, s}]}` | sender | iOS badge-only, **TTL 0**; Android data message, TTL 0 (§3.8) |
| Collapse and replace | `collapseId` = `n:<id>` / `c:<match>` (iOS also replaces a shown one); Android `tag` = the same keys | sender + app | clearing follows R1 |
| Installation id, device secret | random UUID and 32-byte secret in SecureStore | app | never logged, never sent elsewhere |

**Category mapping (push only):**

| Category | Kinds |
|---|---|
| Bookings | `booking_confirmed`, `booking_changed`, `booking_cancelled`, `booking_cancelled_platform` |
| Games | `join_request`, `join_accepted`, `join_declined`, `player_removed`, `player_left`, `player_joined`, `match_cancelled`, `match_full_waiting`, `booking_moved`, `booking_unlinked`, `court_resolved`, `court_lost` |
| Messages | conversations |

No push for:
- photo decisions;
- admin notices;
- the player's own actions (D1 for own cancellations).

### 3.2 Ownership and isolation: sign-out, switching, shared phones, deletion (Paul, 6 Dec, late night)

**The residual window, stated plainly:**
- A phone signed out **while offline** cannot tell the server.
- Supabase's local sign-out clears the phone's session first. It then makes a **best-effort** request to revoke the refresh token; offline, that request fails, and the server keeps the session.
- So the server's "session still exists" check does **not** protect this case.
- Until the phone is back online and the app runs, the server still considers the installation bound to the old account and keeps sending its pushes.

**What closes or bounds the window:**

| # | Measure | Closes | Kind |
|---|---|---|---|
| O1 | **Forget before sign-out** (the forget, then clear the tray, then badge 0, then sign out). Online, nothing more is ever sent | online sign-out and switch | guaranteed (server) |
| O2 | **Offline sign-out:** the forget is stored with the device secret and retried **as soon as the connection returns while the app is running** (connectivity listener), and at every launch before anything else. Single-flight, bounded (R3) | the window ends at the first moment the app runs online | guaranteed once the app runs online |
| O3 | The sign-out screen warns when offline: "You're offline. Notifications for this account may still reach this phone until it's back online. Sign out anyway?" | an informed choice | UX |
| O4 | **Signing in as another account** (requires network) re-binds the installation in one statement **before** any other call. The old account's pushes stop from that moment | shared phones, switches | guaranteed (server) |
| O5 | **Device lease:** the server sends only to installations whose heartbeat is newer than **30 days**. For a phone signed out offline and never opened again, the server stops **new** sends at most 30 days after the last heartbeat; alerts already handed over can still arrive for up to their 24 h TTL (bound in §3.2) | an unbounded window | guaranteed (server) |
| O6 | **Generic texts (D10):** the lock screen shows only "You have a new message / game update / booking update". It reveals no name, content, amount, sport, place or time | what an exposed push reveals | guaranteed (server texts) |
| O7 | **Delayed or out-of-order pushes for another account:** a tap checks `p`; another account's payload opens Home and shows nothing. A foreground push for another account is dropped. On sign-out and switch, every delivered notification is removed and the badge set to 0 | opening the wrong account's content | guaranteed (app) |
| O8 | **Android: hide another account's pushes before display.** Not done for alerts, so that delivery stays reliable (see §3.8) | — | **not adopted** for 0.8.0 |
| O9 | **iOS: a Notification Service Extension** that checks a "signed out" flag and blanks the text | — | **not adopted** for 0.8.0 (a native extension; iOS cannot suppress an alert without a special Apple entitlement). Revisit if acceptance shows a need |
| O10 | **OS unregistration at sign-out** (Main, revision 5): `Notifications.unregisterForNotificationsAsync()` right after the forget, before clearing the session. Apple names log-out as the use of `unregisterForRemoteNotifications`. The next sign-in registers again (a new token is possible and handled by `register`) | may stop delivery on that phone even while the server still holds the installation | **to verify [V6]**, offline, on both phones; kept only if re-registration after sign-in is reliable |
| O12 | **A delayed forget can never remove a newer binding** (revision 6). Every bind (sign-in, re-sign-in as the **same** account, account switch, reinstall) issues a **new** device secret and a new `binding_id`, and replaces the stored hash. `forget_push_device(installation, secret)` is one atomic statement: `delete … where installation = $1 and secret_hash = hash($2)`. A forget carrying an older secret matches nothing and is a no-op (`stale`). The app stores a pending forget together with the secret it was issued for, and discards it once a new binding exists. Heartbeats never rotate the secret | a forget queued offline for account A, sent after the phone was re-bound to B (or to A again) | guaranteed (server) |
| O11 | **Alert TTL 24 h** (Main, revision 5; replaces "default TTL", which is four weeks). Apple and Google drop an alert not delivered within 24 h; the Bell and Messages keep the item | bounds how long a stored or delayed push can still arrive, including after an offline sign-out | guaranteed (provider TTL). Trade-off: a phone offline for more than 24 h gets no banner for older events, and sees them in the app |

**Maximum exposure after an offline sign-out (revision 6, corrected to include queued pushes and their TTL):**

The window has two parts:
1. **New sends.** Our server stops sending to the installation at the earliest of:
   - the forget reaching the server (O2);
   - a sign-in on that phone re-binding it (O4);
   - the lease ending, 30 days after the **last heartbeat**, which was before the sign-out (O5).

   Call that moment **S**. A send already claimed when S happens can still be handed to Expo within the sender's run, at most about 1 minute.
2. **Pushes already handed over.** Every alert accepted by Expo, Apple or Google before S can still be delivered until its **TTL of 24 h** (O11). Badge syncs have TTL 0 and are never stored.

**So the worst case is:** the last heartbeat + 30 days (lease) + about 1 minute (in-flight send) + 24 h (alert TTL), that is **at most about 31 days after the last time the app ran signed in**.
- That is only for a phone that comes online but whose app is never opened. If the app opens online, S is reached at once, and the bound is S + 24 h.
- During the whole window, the lock screen shows only the generic texts (D10), and tapping opens nothing of that account (O7).
- O10, if verified on the phones, may end delivery on that phone earlier. It is not counted in the bound.

**Accepted by Paul (L1)** as a pilot limitation, with these safeguards.

**Other cases:**

| Case | Behaviour |
|---|---|
| Token change (`addPushTokenListener`) | `register_push_device(installation, newToken, …)`, single-flight; the server replaces the token on the same installation row. The old token is invalid at the provider, and its receipts deactivate nothing else |
| Reinstall | A new installation id and secret. The old installation's token fails with `DeviceNotRegistered` and is deactivated; the lease (O5) ends it anyway |
| OS permission revoked | At launch, forget; the in-app counters are unchanged |
| Several phones, one account | Each installation is its own row; sends and badge per device |
| Shared phone, two accounts in turn | O4: one installation, one account at a time. Delivered notifications and the badge are cleared at each switch |
| Account deletion | The closing pipeline deletes the account's installations and pending pushes when closing **starts**, not when it completes. The app's deletion screen also forgets the installation and clears the tray and badge |
| Suspended account | No sends (claim check) |
| Blocked actor, revoked chat access | No sends (claim check) |

**Tests:**
- online sign-out (nothing sent after);
- offline sign-out (forget retried on reconnect and at launch; then nothing sent);
- the 30-day lease;
- a switch to account B (A's pushes stop at the re-bind; the tray and badge are cleared);
- a payload for another account (tap opens Home; foreground dropped);
- token rotation;
- reinstall;
- deletion at closing start;
- a forget with a wrong secret refused.

### 3.3 Display and taps
- **Permission:**
  - asked at a meaningful moment: after the first booking, after first joining or posting a game, or from Profile → Notifications. Never at launch.
  - Refused → the app works fully; Profile → Notifications says notifications are off in the phone's settings, with a link.
- **Taps:**
  - chat → `/chat/[id]`;
  - a game notice → `/game/[id]`; a join request opens the game with the requests section in view;
  - a booking → `/booking/[id]` (a game's court booking included);
  - an unknown kind → the Bell (Activity);
  - another account's payload (`p` ≠ signed-in) → Home, showing nothing (O7).
- **Receiving or tapping a push marks nothing read.** The screen's visibility rules decide (P1 consistency).
- **Foreground:**
  - no banner for the chat currently on screen, or for a request whose game page is open (it is highlighted instead);
  - otherwise a banner, and the counts refresh.
- **Profile → Notifications:** three switches (Messages, Games, Bookings), the OS permission state, and one line: "Turning these off stops notifications on your phone. You still see everything in the app."

### 3.4 Chat grouping without losing messages (P3f; confirmed, §12.6)
- One notification per conversation on the phone (collapse id `c:<match>`). Each new push **replaces** it (iOS `collapseId`, Android `tag`): "You have a new message.", then "You have new messages." when grouped (D10). The count and the game are shown only inside the app.
- **Throttle with a trailing send:**
  - at most one alerting push per conversation per 30 s;
  - a message inside the window is **not dropped**: one push is sent at the window's end with the latest seq and the new count.
  - So a later message always produces a notification, as long as the conversation is still unread for that device's account.
- **Re-alert after a read:** once the player reads the conversation (cursor ≥ seq), the next message starts a fresh notification at once.
- **Unique sends** per (device, conversation, seq), as Main designed; the trailing send uses the highest seq.

### 3.5 Badge model and cross-device synchronisation (Main v3 §7, with the TTL-0 correction)

**Principle:** every phone's badge converges on the server's count, Bell + Messages. The count is **computed at send time, never queued**.

**Server:**
- **Dirty marking is append-only (revision 5, Main; replaces the per-account upsert of v3).** Exception-guarded triggers append a row to `push_events` (account, kind, notice/match, rev/seq, time) on:
  - a notice inserted, read, refreshed or **deleted** (deletion added in revision 6g, for tray clearing);
  - a message inserted (members except the sender);
  - a cursor advanced;
  - membership changes;
  - a game cancelled;
  - a message hidden.

  These triggers never fail the user's action, and their waiting is **bounded, not zero** (§3.10):
  - `push_events` has no unique index and no foreign keys, so an insert does not wait for other inserts or for row locks.
  - An upsert on one row per account (v3's `badge_dirty`) would make two concurrent transactions touching the same account wait on each other, inside a booking or a chat send.
  - A foreign key would take a share lock on the profile row that `hold_slot` holds FOR UPDATE: the 0119 deadlock lesson.
  - The badge pass coalesces the events per account, then prunes them.
- **A badge pass, serialised per account** (`pg_try_advisory_xact_lock`: skips, never waits):
  1. compute the count once;
  2. send the alerts queued for this pass with `badge` and the generation `g` (monotonic per account);
  3. **for every enabled device, work out two things independently:**
     - **the count:** whether `badge_sent` ≠ the count;
     - **the clear set:** the alerts previously sent to that device whose content has since been read (a notice read at a rev ≥ the sent rev; a conversation whose read cursor ≥ the sent seq), and not yet cleared on it.

     Send a **badge sync** `{t:"r", badge, clear}` when **either** the count differs **or** the clear set is non-empty, even if the total count is unchanged and even if the device also got an alert in this pass (the alert cannot carry clears to a closed app). Record each cleared item as cleared for that device, so it is sent once.

     **Server half, confirmed (Main, revision 6g):**
     - `push_outbox` gets `cleared_at timestamptz` (null = not cleared). An alert row (`t:"n"` or `t:"c"`) enters a device's clear set when its Expo ticket was `ok`, `cleared_at` is null, and its target is read:
       - a notice: `read_at` is set at the notice's current rev ≥ the sent rev, **or the notice no longer exists** (players can delete notices, 0042);
       - a conversation: the member's read cursor ≥ the sent seq, or the player is no longer a member.
     - A partial index on `push_outbox (device_id) where cleared_at is null and kind in ('n','c')` keeps the scan per device small.
     - The clear set is computed in the badge pass **independently of the count** and is reached through the same dirty marking: every mark-read and cursor advance already appends a `push_events` row, and 6g adds notice deletion to that list (§3.5), so a read that leaves the count unchanged (1 → 1) still triggers a pass.
     - `cleared_at` is set when Expo accepts the sync (ticket `ok`). A sync is TTL 0 and best effort (§3.11), so a lost sync is **not** retried; the app's own comparison at its next opening clears the tray (the app half above). That is the guaranteed path; the sync makes it faster.
     - At most 50 items per sync (payload under Expo's 4 KB); the rest go in the next pass for that device.
     - Rows older than 7 days are pruned regardless; beyond that, the opening comparison covers it.
     - The sync carries only IDs, revs and seqs (no text), as in §3.1.
- **Why:** a read of one notice while another arrives leaves the total unchanged (for example, 1 → 1). A sync triggered only by a changed count would leave the read item's notification in the other phone's tray (should-fix 3).
- The account stays dirty until every device has been sent the current count.
- **The heartbeat** (register at launch and foreground) returns `{badge, g}` and records what the app applied, so each device is re-based on opening.

**App:**
- It applies a badge only if its `g` is greater than the last applied one (Android, and iOS while the app runs).
- On opening and after every mark-read, it sets the badge from the heartbeat or count and removes delivered notifications whose target is read (R1: by `r`/`s`). **Tray clearing never depends on the count changing:** the app compares each delivered notification (`n`/`r`, `c`/`s`) with the current read state, not with the badge number.
- A received badge sync is applied in two independent parts: `badge` (only if `g` is newer) and `clear` (always, version-checked by R1). A sync whose `g` is stale still clears what it lists.
- **Tests (should-fix 3):**
  - phone A reads notice X while notice Y arrives (count 1 → 1): phone B's tray loses X and shows Y; B's badge stays 1;
  - the same for a chat read while another chat message arrives;
  - a stale-`g` sync still clears;
  - a clear for rev 1 keeps a delivered rev 2 (R1);
  - server: the sync is sent when the clear set is non-empty and the count is equal; each item is cleared once per device.
- On sign-out or switch: badge 0.

**Correction to Main v3 §7.3:** badge syncs are sent with **TTL 0**. APNs then attempts delivery once and does not store them, so a badge sync can never replace an alert stored for an offline iPhone (APNs keeps one stored notification per app). An offline phone corrects at the next alert or opening. See §3.8 for the documented basis and limits.

**Acceptance targets (Main v3 §7.4):**
- After opening: the badge = Bell + Messages within 2 s.
- Both phones online, a read on one:
  - the iPhone updates within 10 s;
  - the Galaxy within 60 s, best effort (battery optimisation).
- After reconnecting: correct within 10 s of the next delivered push, or at the next opening.
- Never a badge after sign-out or deletion.

### 3.6 Server side (Main; Main v3 §6.3 and §10, with the merged points)

**Migration 0124:**
- `push_devices`: installation id (unique), **device-secret hash**, profile, Expo token, platform, build, auth session id, last seen (heartbeat), `badge_sent`, `g_sent`, disabled (with the reason). Several per account. No client table access; only the RPCs in §3.1.
- `push_outbox` on the 0119 model (claim, attempts, next attempt, escalation, ticket, receipt, error code). **Unique keys:**
  - (device, notice, rev);
  - (device, match, seq);
  - (device, badge generation).
- Preferences: three columns, with `push_preferences` / `set_push_preferences`.
- **`claim_push_work(n)`** (`FOR UPDATE SKIP LOCKED`) re-checks at send time:
  - still unread **at the current rev**, or the conversation cursor still below the message;
  - the device's owner is the recipient, the device is enabled, its auth session still exists, and its **heartbeat is newer than 30 days** (O5);
  - the account is not closing or suspended;
  - the category preference;
  - no block between the recipient and the actor;
  - chat: `conversation_access`;
  - the chat throttle with its trailing send.
- `unread_counts_for(profile)`: badge = Bell + Messages.
- The badge pass of §3.5: dirty marking, per-account serialisation, generation `g`, badge syncs sent with **TTL 0** and `clear` carrying the revs read (R1).
- Account closing deletes devices and pending pushes **when closing starts**.
- New generic push texts (D10): three category texts plus the grouped-chat text; `push_text` / `push_text_booking` are no longer used for pushes. The in-app notice bodies are unchanged.
- `push_events` (append-only, no unique index, no foreign keys; §3.5) feeds the outbox and the badge pass.
- Sender sessions run with `lock_timeout 1s` and `statement_timeout 10s`. Only one sender run at a time (`pg_try_advisory_lock`); the others exit at once.
- Read provenance and the revoke of the direct `update (read_at)` grant (§2.1).
- `push_health` (read-only):
  - items unsent after 2 min;
  - escalations;
  - failures and deactivated tokens in 24 h;
  - receipts not checked.

**Sender:**
- `/api/internal/push/send`, protected by a bearer secret; batches of 100 to Expo.
- **Timing:**
  - within seconds: a `pg_net` webhook after commit (a new notice, a new message, a read change); no data in it, its secret in Supabase Vault;
  - recovery: a Vercel cron every minute.
- **Expo answers:**

  | Answer | Action |
  |---|---|
  | ok | store the ticket |
  | `DeviceNotRegistered` (ticket or receipt) | deactivate the device |
  | 429 / 5xx / timeout / `MessageRateExceeded` | retry with backoff, capped, then escalate |
  | `InvalidCredentials` / `MessageTooBig` / `InvalidPushToken` / `MismatchSenderId` | no retry; alert (code only); deactivate where it applies |

  A receipt pass runs 15+ min after sending.
- A crash between Expo's answer and our record repeats at most one push per key; the collapse id makes the phone replace it.
- Alerts: priority **high**, TTL **24 h** (O11); badge syncs: TTL 0 (§3.8). Within Expo's limits: 100 per request, 600 per second.
- Kill switch `PUSH_ENABLED` (off until activation); the Expo token is a server-only Vercel variable.
- Texts only from the fixed generic set (D10).
- Tokens are never logged.

### 3.8 Platform behaviour, verified: guaranteed versus best effort (Aux, 6 Dec, late night)
Checked against Expo's push documentation, Expo's `expo-notifications` SDK reference, Supabase's `signOut` reference, Apple's APNs documentation and DTS answers, and Firebase's message-type and lifespan documentation.

| Behaviour | Status | Basis | Consequence for the design |
|---|---|---|---|
| Expo delivery | **Best effort, at least once.** Duplicates are more likely than losses; an `ok` ticket or receipt is not device delivery; no SLA | Expo push docs | The unique outbox keys plus collapse/tag make duplicates replace on the phone. **The Bell and Messages remain the source of truth; push is never the only signal** |
| `collapseId` | Android: coalesces **in transit only** (FCM `collapse_key`). iOS: also **replaces a displayed** notification (`apns-collapse-id`) | Expo push docs | Use `collapseId` for both, plus **`tag`** on Android to replace a displayed one |
| `tag` (Android) | Replaces a notification already shown with the same tag | Expo push docs | Chat grouping and notice refresh on Android |
| `threadId` | Groups visually, replaces nothing. On Android it applies only to notifications shown by `expo-notifications` ≥ 58.1.1, not to FCM's own background display | Expo push docs | Use it for iOS grouping only; don't rely on it for Android |
| `badge` in a push | **iOS only**, and only if the user allowed badges | Expo push docs | Android badges come from the app (`setBadgeCountAsync`) and the launcher |
| Android `setBadgeCountAsync` | Returns `false` when the launcher has no badge support; the docs name no launchers | Expo SDK reference | **One UI numeric badge = best effort, to verify on the A17** ([V5]). The acceptance accepts a dot by user choice |
| APNs offline storage | **One notification per app per device** is stored; a later one (any type) replaces it | Apple docs and DTS | An offline iPhone receives only the **last** push. Badge syncs with TTL 0 so they never displace an alert. The Bell carries everything else |
| APNs expiration 0 | Delivery attempted **once, not stored**; it can still arrive with some delay | Apple DTS | Badge syncs use TTL 0; an offline phone re-bases at the next opening |
| FCM offline storage | Notification messages are collapsible (one per collapse key; at most **4 collapse keys** stored per device, which ones not determined). Non-collapsible data messages: up to 100, then all dropped. **No delivery-order guarantee** | Firebase docs | An offline Android phone can get only some alerts. Ordering is handled by `g`. The Bell is the source of truth |
| Android priority | `normal` may be delayed (Doze); `high` is needed for timely alerts. TTL 0 is "delivered immediately, best effort" | Expo push docs, Firebase | **High** priority for alerts; badge syncs high with TTL 0 |
| Android data messages to a killed app | Only a **data-only** ("headless") message runs the app's background task. The OS may not deliver some (Doze, or too many) | Expo SDK reference | **Alerts are sent as notification messages** (reliable OS display). Badge syncs are data-only, best effort (Samsung battery optimisation, [V4]) |
| iOS background wake (`contentAvailable`) | Requires the `remote-notification` background mode; delivery is throttled by iOS | Expo SDK reference, Apple | **Not used** for badges: iOS applies `badge` itself even when the app is closed |
| Token rotation | Rare; the old token becomes invalid | Expo SDK reference | `addPushTokenListener` re-registers |
| Supabase local sign-out | Clears the local session first, then a **best-effort** refresh-token revocation. Offline, the server keeps the session. Access tokens cannot be revoked before they expire | Supabase reference | §3.2: the session check does not cover an offline sign-out; O2, O4, O5 and O6 do |
| Dismissing delivered notifications | `dismissNotificationAsync` and `getPresentedNotificationsAsync` (Android ≥ 6.0) | Expo SDK reference | Tray cleanup on read, sign-out and switch, by key and version |

**To verify on the devices before acceptance** (cannot be settled from documents):
- [V4] Galaxy A17 with battery optimisation: delivery of data-only badge syncs to a killed app.
- [V5] One UI's numeric badge from `setBadgeCountAsync`.
- TTL-0 badge syncs on both phones.
- Duplicate and stale delivery under airplane-mode cycling.

### 3.9 Notifications, badges and connectivity cannot affect booking, cancellation or payment safety (Paul, 6 Dec, late night)

| Layer | Guarantee | Test |
|---|---|---|
| Database | Booking and payment transactions only **write the notice**, as today. The 0123 trigger runs at commit inside an exception handler with NOWAIT locks; a failure queues the notice or records it, and the booking or payment still commits. **Inside a booking or payment transaction, push code only appends a `push_events` row** (no unique index, no foreign keys, exception-guarded, `lock_timeout 100ms`: it cannot fail the transaction, and its wait is bounded, §3.10) and a statement-level `pg_net` wake. All other push and badge work runs after commit, in the sender. The exclusion constraint and one-transaction credit/booking rules are untouched | 0123 failure injection (booking committed); 0124 dirty-trigger failure (action committed); the existing booking-safety suites unchanged and green |
| Sender | Runs after commit in its own route. It reads; it never writes bookings, payments, fee charges, payouts or credit (no grants, no call to any booking or payment function). `lock_timeout 1s`, `statement_timeout 10s`, `SKIP LOCKED` claims, one run at a time. Push retries only resend a push | static test: the push functions' dependencies (`pg_depend` and the source) and the route's RPC list contain no booking or payment writer. Concurrency test: 50 bookings and 200 chat messages in parallel while the sender loops and Expo fails → zero lock waits on push objects; booking race suites identical with push on and off. Fault injection: `push_events` unwritable and `pg_net` absent → every action commits |
| App: reserve, cancel, pay | Their flows do not read counts, Realtime, push state or the badge. The **strict** connectivity check immediately before sending and the retry token (`client_token`) are unchanged. The offline display fix (§5) changes only the warning and paused reads | existing reserve/cancel/pay tests unchanged; new tests: offline display states never relax the strict pre-send check |
| App: taps and links | Opening a push only **navigates** to a screen. It never reserves, cancels, pays, accepts or marks anything. The payment-return route (`payment-return`) is not a push destination | routing tests: no action call on open |
| App: Realtime and badge handlers | Invalidate reads and set the badge only; no writes besides mark-read | handler tests |
| Load | The push worker and badge passes are serialised per account and rate-limited; Expo rate limits (600/s, 100 per request) are respected by the sender | sender tests |

### 3.10 Bounded lock behaviour in user transactions, and fault injection (revision 6, independent review finding 1)

**Correction:** append-only inserts **reduce** contention; they do not guarantee zero waiting.

**Where an insert can still wait:**
- a table-level lock that conflicts with `ROW EXCLUSIVE`: `LOCK TABLE`, `TRUNCATE`, `VACUUM FULL`, `CLUSTER`, a non-concurrent index build, most `ALTER TABLE`;
- extension, `pg_net` queue or catalogue locks;
- I/O and WAL pressure (not a lock; it affects every statement equally).

**Bounds:**

| # | Measure | Effect |
|---|---|---|
| B1 | Every push and provenance function that runs inside a user's transaction is declared with `SET lock_timeout = '100ms'` (function-level, restored on return). Its body is one multi-row insert per table, in an exception handler that catches `lock_not_available` and every other error | **Each lock wait ≤ 100 ms.** PostgreSQL's `lock_timeout` limits **each lock acquisition**, not the statement or the transaction (revision 6g; corrects the earlier "≤ 200 ms"). One insert can wait on more than one lock: the table, each of its indexes, the `pg_net` queue, catalogue or extension locks. The added time is therefore ≤ 100 ms × the number of acquisitions that actually wait, and there is **no absolute bound**. In normal operation none waits (B3). A timeout is caught: never an error for the user, and the event is dropped (B2) |
| B2 | **Events are an optimisation, not the source of truth.** The one-minute recovery sweep re-derives pending work from the source tables (unread notices without an outbox row, messages past each member's cursor, accounts whose badge differs from the last sent), within a 24 h horizon. A dropped event delays a push to the next sweep; it never loses it | correctness does not depend on the insert succeeding |
| B3 | Operations never take strong locks on push tables during service: pruning is batched `DELETE` (row locks only); no `TRUNCATE`, `VACUUM FULL` or `CLUSTER` in jobs. Schema changes to push tables run only in migrations, applied by the existing staging-db workflow (which already runs outside traffic), with `lock_timeout` set | the B1 timeout is a backstop, not routine |
| B4 | Sender sessions: `lock_timeout 1s`, `statement_timeout 10s`, `idle_in_transaction_session_timeout 15s`, short transactions, `SKIP LOCKED` claims, `pg_try_advisory_xact_lock` per account, one run at a time | the sender never holds locks a user transaction needs (it locks only push tables, and only rows) |
| B5 | `notice_outbox` and 0123 keep 0119's NOWAIT profile locks; 0123's deferred trigger has `lock_timeout 100ms` on its own inserts | the same per-acquisition bound for the booking confirmation path; a missed confirmation is recovered from the booking (§1.1) |

**Fault-injection tests (database suite, deterministic gates as in 0119/0121):**

| # | Injected fault | Must hold |
|---|---|---|
| F1 | Another session holds `ACCESS EXCLUSIVE` on `push_events` (`LOCK TABLE`) | a booking, cancellation, payment confirmation, chat send and mark-read each **commit**; the event is dropped; the next sweep sends the push. **Measured and recorded:** the added time, and how many lock acquisitions waited (from `pg_locks` sampling). Pass: one waiting acquisition, added time ≤ 100 ms + 50 ms margin |
| F2 | The same on the `pg_net` queue table | as F1; the cron sends within 1 minute |
| F3 | `push_events` unwritable (privilege revoked mid-test) | every action commits; `push_health` counts the failures |
| F4 | `pg_net` extension absent | every action commits; pushes go out on the sweep |
| F5 | The sender killed mid-claim, and a sender holding its locks for 30 s | no user transaction waits on push rows (`pg_locks` shows no user backend blocked by the sender) |
| F6 | Load: 50 bookings and 200 chat messages in parallel, with the sender looping and Expo failing | the booking race suites give results identical to push off; p99 added latency per user transaction ≤ 5 ms with no strong lock present (local measurement, recorded) |
| F7 | A strong lock held for 5 s on `notice_read_audit` | `mark_notices_read_v` commits; the mark stands; the audit row is skipped. Measured as F1; pass: one waiting acquisition, ≤ 100 ms + 50 ms margin |
| F8 | **Several strong locks at once:** `ACCESS EXCLUSIVE` on `push_events`, a non-concurrent `REINDEX` of one of its indexes, and a lock on the `pg_net` queue, each held for 5 s | every action **commits**. Measured and recorded: added time and the number of waiting acquisitions. Pass: added time ≤ 100 ms × waiting acquisitions + 50 ms. This is the test of the per-acquisition rule, not of a fixed total |

### 3.11 Unique logical jobs versus external delivery (revision 6, independent review finding 4)

Two different guarantees:

| Layer | Guarantee | How |
|---|---|---|
| **Logical job** (ours) | **Exactly one** outbox row per (device, notice, rev), per (device, conversation, seq) and per (device, badge generation) | unique keys; retries reuse the row; a superseded rev is skipped at claim (§12.7) |
| **Hand-over to Expo** (ours) | **At least once while not acknowledged**, at most N attempts with backoff, then escalation | a crash after Expo accepted but before we recorded the ticket repeats that **one** job once. Expo's API offers **no idempotency key**, so this cannot be made exactly-once |
| **Delivery to the phone** (Expo, Apple, Google) | **Best effort**: it can be delivered once, more than once, late, out of order, or **not at all** (§3.8; Apple stores one per app offline, FCM may drop or reorder) | not under our control. Duplicates are **replaced** on the phone where `collapseId` (iOS) and `tag` (Android) apply. A lost push is covered by the Bell, Messages and the badge re-base at opening |
| **Display** (the phone's system) | **Best effort**: Focus, Do Not Disturb, the user's permissions and the launcher decide | — |

**Wording rule:** the plan, the tests and the acceptance criteria say "exactly one **job**" or "one **send**" for ours, and "best effort, duplicates replaced" for delivery. **Never "exactly-once delivery".**
- §10A tests our jobs and sends from the send log.
- §10B records delivery and display.

## 4. App 0.8.0 contents (Aux; one native release)

| Item | Section |
|---|---|
| `expo-notifications` and its config plugin; `POST_NOTIFICATIONS` allowed; three Android channels; iOS push entitlement | §3 |
| Permission flow; Profile → Notifications with three switches | §3.3 |
| Ownership: installation id and device secret, forget before sign-out, offline forget retried on reconnect and at launch, offline sign-out warning, re-bind on sign-in, tray and badge cleanup, the `p` guard, token rotation, deletion | §3.2 |
| Tap routing with the account guard; foreground suppression | §3.3 |
| Badge: heartbeat re-base, generation check, set and clear; delivered-notification clearing by key and version; Android headless task for badge syncs | §3.5, §3.8 |
| Read rules: every notice read only when its content was on screen (not just the screen open); Activity marks seen rows only; highlight; counters on reconnection; last counts kept on failure; privacy-safe diagnostics | §2.1–2.2 |
| False offline on reopening | §5 |
| Android status-bar strip on the tab pages | §6 |
| Photo flows rechecked against 0117 with uploads on | §7 |
| R1–R3: version-safe marking and clearing; foreground-only timers; one channel, folded reads, bounded retries | §2.3 |
| **M1 security fix:** personal booking and payment reads through owner-only functions (`my_booking`, `my_postable_bookings`, `my_booking_payment`, `my_bookings_money`); cancel through `cancel_booking`, which becomes owner-only on the server (L2; no separate `cancel_my_booking`); owner check on every returned row; refusal screen for links, notification taps and payment return; account-bound mutations; account id in personal query keys; static guard against direct `bookings`/`payments` reads | X12; M1 doc §7 |
| Version **0.8.0**: new runtime, so the 0.7.0 builds keep OTA 2 and never receive 0.8.0 code | — |

**Estimate:** about 4 working days of app work plus one build cycle (push about 2 days; sync, preferences and the read rules about 1.5 days; offline and status bar half a day), after the root cause is confirmed and the plan approved.

## 5. False offline warning on reopening (0.8.0)
Causes and the fix are in "A20 findings and plan (6 Dec)" §2. In short:
- within 3 s of resuming, a "not connected" report is shown only if it is still true after a re-check;
- the grace window starts on any change away from background;
- "connected but unreachable" is shown only after two failed checks, or a failed request to our server with no answer;
- reads are not paused by one slow probe.

**Unchanged:**
- the strict signal used immediately before reserving, cancelling and paying;
- a real loss of connection still shows at once outside the 3 s window and still stops sending.

**Evidence wanted before coding:** a screenshot of Profile → Test tools → Connection log right after the next false warning.

## 6. Android Profile under the status bar (0.8.0)
- An opaque strip in the page colour, the height of the status bar, on the tab pages (Profile, Bookings, Courts, Games). Scrolled content passes under it, not under the clock.
- Checked at the largest text size, with the offline bar and the test-mode strip.
- A screenshot (at rest, or scrolled?) confirms the case before the fix.

## 7. Profile-photo activation (with Main)

**Current state:**
- 0117 is on staging: automatic screening at upload, published at once or refused, no pre-approval, no photo notices.
- Uploads are **paused** (`photo_uploads_paused = on`).
- There is a global daily screening cap (`take_photo_screening_unit`, default 500).

**Remaining before uploads go on:**

| # | Step | Owner |
|---|---|---|
| F1 | **Decision:** the Vision billing protection, kill switch 6b (budget → disable billing on a screening-only project). Quotas lowered. **Revision 6d:** planning approved (V1); exact steps in `docs/profile-photo/GCP-RUNBOOK.md` | Paul |
| F2 | The Google Cloud project for screening only, the budget, the kill switch, the Vision API with lowered quotas, and federation (no key). **Done by Paul, 6 Dec:** project `matchslot-photo-screening`, free trial (3,061 SEK, to 7 Mar 2027), billing linked, 100 SEK monthly budget on that project only, alerts at 50/90/100 % actual. **Remaining:** `GCP-RUNBOOK.md` steps 0–10, each approved; first the budget must measure cost **before** credits (step 1), or nothing fires during the trial | Paul, guided by Main |
| F3 | The key as a Vercel server variable (staging first); the screening thresholds calibrated on test images; screening and publish tests green | Main |
| F4 | The 24-hour photo-report response rule; the admin hide path verified | Paul, Main |
| F5 | The privacy text: "Photos are checked automatically…" | Main, counsel |
| F6 | **Staging:** uploads on (`photo_uploads_paused = off`), own authorization | Paul |
| F7 | **Device acceptance** on the A17 and iPhone 11, with 0.8.0 or the 0.7.0 builds; the app already supports these flows: <br>• normal photo published, visible to game partners only; <br>• replace twice quickly (the latest wins); <br>• a refused photo (the server's sentence, nothing published); <br>• remove; <br>• daily-cap and paused answers; <br>• a blocked player doesn't see it; <br>• an admin hide; <br>• a report reaches admins | Paul |
| F8 | Production: separately, at the public-pilot gate | Paul, Main |

**Dependencies, explicitly:**
- F2 needs F1;
- F3 needs F2;
- F6 needs F1–F5;
- F7 needs F6;
- F8 needs F7, plus the public-pilot gate (legal pages, production roll-forward).
- **Not** dependent on 0.8.0, push, 0123 or 0124: photo activation is server configuration, and the 0.7.0 app handles every answer.
- **Current blocker:** F1, Paul's Vision billing decision. **Revision 6:** Paul approved **planning** the isolated project, the budget alerts and the automatic billing cut-off (V1). Nothing is configured.
- **A Google budget is not a spending cap.**
  - It sends alerts, and Google's notifications arrive with a delay (several times a day, not in real time).
  - The cut-off acts only when a notification arrives, so spending continues until then. It is bounded meanwhile by our own limits (500 screenings a day, about $0.75 a day at Google's price) and by the lowered Google quotas.
  - After the cut-off, uploads answer "screening unavailable", and nothing is published.
  - The plan and the privacy and operations documents must say this. Nowhere is the budget described as a hard limit.

**Remaining requirements and costs (Main, revision 5; details in `docs/profile-photo/VISION-AUTH.md` §3 and `VISION-CONFIG.md`):**

**Decision for F1/F2:** how the website authenticates to Google.
- **Recommended:** Workload Identity Federation. There is no stored key; the code is already on int (`src/lib/playerPhoto/googleAuth.ts`), inert until configured.
- **Alternative:** an API key restricted to Vision.

**In force today, in code and the database:**
- one image × one feature (SafeSearch) per request;
- 10 uploads an hour per account;
- **500 screenings a day** in total, taken before the call;
- no retries;
- one switch pauses all uploads.

**Google configuration (Paul, guided, each approved; never pasted in chat):**
1. a screening-only project with billing linked;
2. the Vision API only;
3. federation (or the key);
4. quotas lowered to the minimum;
5. a **$10/month** budget with alerts at 50/90/100 %;
6. the **billing kill switch** (budget → Pub/Sub → a small function that unlinks billing for this project only), tested first on a throwaway project.

**Exact steps (revision 6d):** `docs/profile-photo/GCP-RUNBOOK.md`. The function is `ops/gcp/billing-cutoff/` at `d9865b86` (10 tests; not deployed). Its identity is Project Billing Manager on the screening project only. Google's sample instead grants Billing Account Administrator, which could unlink any project on the account. The 100 SEK budget is ≈ $10; the plan's "$10/month" means this.

**Costs (Google's price list, checked 6 Dec):** SafeSearch is free for the first 1,000 images a month, then $1.50 per 1,000.

| Case | Cost |
|---|---|
| Pilot: a few hundred photos a month | **$0** |
| Our own daily cap reached every day (about 15,000 a month) | **about $21 a month** |
| Kill-switch function, Pub/Sub, budget | inside the free tiers |
| Storage of 640 px copies (Supabase), Vercel time | negligible |

**Main's work before F6:**
- the Vercel variables (staging);
- calibration on the non-personal fixtures (`scripts/photo-screening-fixtures.mjs`);
- tests green;
- the 24-hour report rule (F4) with the admin hide path;
- the privacy text (F5), for counsel.

About half a day, outside the 0.8.0 build.


## 8. Sequence (each step separately authorized)

| # | Step | Owner | Gate |
|---|---|---|---|
| 1 | 0.7.0 closed (A0–A21 done) | — | done |
| 2 | **Bell incident evidence** (§2.1): the corrected Swedish-time query, **run by Paul on 6 Dec (results in §2.1 and X1)**; optionally, the API-log check of which client marked it, available until about 13 Dec. Supporting evidence only | Paul, Main + Aux | **Done** (the optional check stays open); the fixes go in 0.8.0 either way |
| 3 | **Main confirms §12**; **this plan reviewed by ChatGPT**; corrections folded in; **Paul approves** and authorizes implementation | Main, ChatGPT, Paul | Written approval |
| 4 | **Main, one integration candidate:** 0123 and 0124 (preflights, postchecks, undo), the sender inert, D9 admin, website read rules (§2.4). **M1 is an isolated change set (Paul, 6 Dec late night):** its own migration, its own website commits and Aux's app commits, in a separate pull request with its own ChatGPT review and its own tests, never mixed with 0123/0124. It joins the integration candidate only after that review passes. **It is released in three separately authorized stages, expand → switch → restrict, with a forward-only rollback (§8.1).** No reliance on client versions. ChatGPT review; frozen | Main | Review passed |
| 5 | **Aux, the 0.8.0 app branch** (§4), in parallel. ChatGPT review | Aux | Review passed |
| 6 | **Compatibility:** stage-compat for 0.8.0 against 0124; OTA 1, OTA 2 and the installed builds at 0123/0124, all 0 missing, regressions and refusals | Main + Aux | CI green |
| 7 | **Staging database:** backup verified, 0123, 0124, health; website deploy and deployed acceptance | Paul authorizes; Main runs | Own phrases |
| 8 | **Configuration:**<br>• APNs key and Push capability;<br>• Firebase and FCM v1 key in EAS;<br>• Expo token in Vercel;<br>• `pg_net` enabled and the webhook secret in Supabase Vault (staging) | Paul, guided | Separate approvals; never pasted in chat |
| 9 | **0.8.0 staging builds**, Android and iOS (EAS), installed over 0.7.0 | Paul authorizes | Build guard green |
| 10 | **Push on, staging only** (`PUSH_ENABLED`, webhook on) | Paul | — |
| 11 | **Device acceptance** (§10) on the Galaxy A17 and iPhone 11, website alongside | Paul, with Aux's checklist | All pass |
| 12 | **Photo uploads on, staging** (§7 F6–F7), after F1–F5; independent of 0.8.0 | Paul | — |
| 12a | **M1 gate (Paul, 6 Dec late night):** **before onboarding any real club staff or expanding public testing**, the three M1 stages (§8.1: expand, switch, restrict) are completed on live, in that order, and its postcheck **verifies the legacy read and cancellation paths closed** (catalogue checks; rolled-back probes with a temporary staff row and as the admin). This covers every installed app version, with no client version relied on. Legitimate personal operations from old and new apps (own bookings: read, pay, cancel) keep working: the old-app replay probe passes. Until then: no staff account and no other admin on live | Paul, Main | M1 tests in §9 and §10A pass; live postcheck recorded |
| 13 | **Public-pilot gate:** production migrations and builds; store privacy declarations (push token, photo screening); legal L1–L10 | Paul, Main, counsel | — |

### 8.1 M1 release sequence: expand → switch → restrict (revision 6g; independent review, blocker 1)

Two migrations and one website change, applied in this order on each environment (staging first, then live), each
stage separately authorized. The migration numbers are assigned at merge; PR #287's tentative 0125/0126 are not used
for this.

| Stage | What | Changes nothing existing? | Verified before the next stage | Rollback of this stage |
|---|---|---|---|---|
| **E. Expand** (migration `M1-expand`) | Adds the new functions only:<br>• L1, for staff and admin: `club_cancel_booking`, the desk reads (calendar day, one booking, occupancy, payment states) and the admin lookup by reference;<br>• L4, for players: `my_booking`, `my_postable_bookings`, `my_booking_payment`, `my_bookings_money`. | **Yes**: no policy, grant or existing function is changed | Postcheck: every new function exists and returns only what its role allows (probes as a player, staff of A, staff of A+B and an admin). Stage-compat: the current website, OTA 1, OTA 2 and the installed builds give 0 regressions | Drop the new functions. Allowed **only while S is not deployed** |
| **S. Switch** (website deploy) | The staff and admin pages use L1 instead of table reads: `staff/[slug]/page.tsx`, `landed.ts`, `DayCalendar.tsx` (including occupancy and Cancel through `club_cancel_booking`), `lib/staffPayments.ts`, `PlatformFault.tsx`. Player pages are unchanged (they read only their own rows). The 0.8.0 app uses L4 when it ships | **Yes** for the database; the legacy table access still exists, so a website rollback is harmless | 1. A **CI static guard**: no `.from("bookings")` or `.from("payments")` under the staff and admin code, and no `cancel_booking` call there.<br>2. **Rehearsal of R in CI:** the website's integration tests run against a database with E **and** R applied; all green.<br>3. **Deployed acceptance on staging:** the staff calendar (book, move, cancel with both choices, payment states, occupancy) and the admin fault lookup.<br>4. The S deployment's ID is recorded in the release record as the **minimum website for R** | Redeploy the previous website. E stays; nothing reopens or breaks |
| **R. Restrict** (migration `M1-restrict`) | L2: `cancel_booking` becomes owner-only (its staff branch removed). L3: the `bookings` and `payments` read policies narrowed to the owner, **admins included**. **G (implementation, PR #294):** the three trigger guards that read `bookings` become SECURITY DEFINER; otherwise the club settings could deactivate a court a player booked | No: this is the closing step | **Preflight (aborts if any fails):** the E functions exist; **the website actually serving traffic on that environment** answers `/api/health/m1` `switched`, three times, from one deployed commit that contains the reviewed switch commit (Paul, 6 Dec: not a release record alone; `.github/scripts/m1-served-website.mjs`). **Postcheck:** the catalogue test (no read policy on `bookings`/`payments` mentions `is_staff_of` or `is_admin`; `cancel_booking` has no staff branch); rolled-back probes with a temporary staff row and as the admin; the old-app replay (own bookings: read, pay, cancel) passes | **Forward only.** There is no undo that widens table reads again or restores the staff branch, so a rollback can never reopen M1 |

**After R, if something breaks:**
- **A staff or admin page lacks a read:** add the missing L1 function (expand again), then switch that page. Never re-grant table reads.
- **The website must be rolled back:** only to a deployment at or after S's recorded ID. Earlier deployments read the tables as staff and would fail after R, so the runbook forbids promoting them.
- **Old apps:** unaffected for the player's own bookings. As staff or admin, they now see only their own rows, which is the fix.
- **The undo file for R** is a forward-fix template; a static test checks that it contains no `create policy` that mentions `is_staff_of` or `is_admin`, and no staff branch in `cancel_booking`.

**Order constraints:**
- S is never deployed before E's postcheck passes on that environment, because the switched pages call E's functions.
- R is never applied before S's acceptance on that environment.
- On live, the gap between S and R is harmless: there are no staff accounts and only Paul's admin account (point 16). All three stages still complete before any staff account or second admin exists (step 12a).

**Critical-defect exception:** only a defect that blocks bookings or payments, or risks data, gets an immediate separate fix (an OTA on 0.7.0 or a hotfix migration), under its own authorization.

**Effort:**
- Main: about 3.5 days. That covers 0123, 0124 (devices and secret, events, outbox, badge model, provenance, grant revoke), the sender, D9 and the website read rules (about 1 day of it).
- Aux: about 3.5–4 days.
- Plus configuration, one build cycle and acceptance.

## 9. Regression coverage

**M1 security fix (X12; full matrix in the M1 doc §3):**
- Database (Main): for a player, staff of club A, staff of A+B and an admin, every `my_*` function **and the narrowed tables** return **only the caller's own** rows; `cancel_booking` on another's booking → `not_found` for all four, and `p_club_caused = true` from a player → `forbidden`; on their own → cancelled. `club_cancel_booking` works for staff of that club (both choices) and is refused otherwise. OTA 2's exact calls, replayed as a player, staff and an admin against the new migration: own data and cancel work, others' are gone. A catalogue test: no `select` policy on `bookings`/`payments` mentions `is_staff_of` or `is_admin`; `cancel_booking` has no staff branch. Anonymous callers are refused.
- **Sequence (§8.1):** after E alone, stage-compat and the current website give 0 regressions; after E + S, the website suite is green with legacy access still present; after E + S + R, the website suite and the old-app replay are green; the static guard on staff and admin code; the static check of R's undo file.
- App (Aux): staff and admin fixtures see only their own data in every personal screen; a forged answer with another player's row is refused; another's booking by link, notification tap or payment return → refusal screen, no Cancel, no payment read; account switch during a read (answer dropped), between open and Cancel (nothing sent), and during Cancel (answer not applied); booking and payment queries empty after sign-out and switch; staff and admin own bookings work; the static guard.

**Database and sender (Main):**
- 0123: §1 of Main's doc (exactly once on every path and under retries; never fails a booking), plus §1.1 recovery C1–C9.
- 0124:
  - token move and isolation;
  - forget;
  - several devices;
  - a session-ended device skipped;
  - unique sends under overlapping claims;
  - re-checks (read, blocked, chat access revoked, closing account, preferences per category);
  - the trailing chat send (no message lost; a fresh alert after a read);
  - badge pass: coalescing, per-account serialisation, monotonic generation, TTL-0 syncs, heartbeat re-base;
  - append-only events: never a lock wait inside a booking, payment or chat transaction (§3.9 concurrency and fault-injection tests);
  - read provenance and the revoked direct `update (read_at)`;
  - health.
- Sender:
  - mocked Expo (ok, `DeviceNotRegistered`, 429, 5xx, partial batch);
  - a crash between send and record (at most one repeat, collapsed);
  - no token in logs.
- Stage-compat: OTA 1, OTA 2 and the 0.8.0 app at 0123 and 0124, all 0 missing, regressions and refusals.

**App (Aux, jest):**
- Permission granted and refused; register on sign-in and on token change; forget before sign-out and on switch; offline forget; revoked permission.
- Payload routing for every kind, and for another account's payload; unknown kind.
- Foreground suppression: the chat on screen; a request with its game open.
- Badge set and clear; delivered-notification clearing by key; silent sync handler.
- Preferences UI and calls.
- Read rules: the §2.2 test list.
- R1–R3: the §2.3 test list.
- Ownership: the §3.2 test list.
- Non-interference: the §3.9 tests (offline display states never relax the strict pre-send check; push open performs no action).
- Offline: the three reopening paths no longer show; a real loss still shows; booking, cancel and pay guards unchanged.
- Status bar strip.
- **Every existing suite stays green** (1,830 tests today), notably: chat read-through, counts, Messages inbox, Realtime, booking safety, account isolation and the photo flows.

## 10. Acceptance criteria (0.8.0 device session: Galaxy A17 + iPhone 11), revision 4

The criteria are split by what we control.
- **Part A** is our application's behaviour, and every item must pass.
- **Part B** is operating-system and provider behaviour, which is best effort by design (§3.8). It is measured and recorded against targets, and a miss is a defect only when our server or app is shown to be at fault, judged by the send log and the Connection log.

### 10A. Guaranteed application behaviour (must pass)
| Area | Criterion |
|---|---|
| Server sends | For each event kind (§3.1), our server creates exactly one **logical job** per (device, notice, version) or (device, conversation, seq) and hands it to Expo (once, or again only after an unacknowledged attempt, §3.11), within 10 s with the wake (70 s on the sweep only), as recorded in `push_outbox`. None for: the player's own actions, a muted category, a blocked actor, a removed player, a signed-out installation, a closing account |
| M1 ownership | As a staff and an admin account: the picker shows only your own bookings; a link or notification to another player's booking shows "This booking isn't in your account" with no actions; your own bookings, payments and cancellation work; the website staff calendar can still cancel a player's booking. The server refuses the personal functions on others' bookings (probes) |
| Generic texts | Every push text is from the fixed generic set (§3.6). **No name, message content, amount, sport, court, location, game date or time**, checked in the send log and on screen |
| Chat grouping (server) | Five messages in 1 minute → at most one alerting send per 30 s, plus one trailing send; the last send carries the newest count; none dropped. A message after a read → a new alerting send |
| Taps | Each kind opens its destination. A join request shows the requests section. Another account's payload opens Home only. Opening or receiving a push marks nothing read |
| Preferences | Each switch stops only its category's sends. The in-app Bell, Messages and Activity are unchanged with all three off. OS permission off → the app works and says so |
| In-app counters | Bell and Messages always equal the server's counts after an opening, a reconnection or SUBSCRIBED. A failed refresh never shows 0 |
| Badge when the app runs | After opening, and after every read made on this phone, the app sets the badge to Bell + Messages within 2 s (where the OS lets the app set a badge) and clears delivered notifications whose content was read (by version) |
| Read rules | The organiser on the game page with the request row off screen → the Bell keeps the request; scrolled into view → highlighted, then read. Activity with more notices than fit → only the rows seen lose their dot. Unknown kinds are never marked by a game page |
| Version safety (R1) | Marking an old version never clears a newer one: on the server, in the app cache and in a clear request |
| Foreground timers (R2) | Locking, switching apps or tabs, or scrolling away within 1 s of a notice appearing → it stays unread |
| No storms (R3) | 20 quick app switches and airplane mode cycles → one Realtime channel, folded reads, bounded retries (Connection log) |
| Website parity | The read-rules scenarios give the same unread state on the website as in the app |
| Accounts | Online sign-out, switch and deletion → no further sends to that installation (send log). On sign-out and switch: delivered notifications removed and badge set to 0 by the app. Another account's content never opens from a tap |
| Offline sign-out | The forget is sent on reconnect or at the next launch (send log shows sends stop after it); the 30-day lease applies; texts are generic |
| Booking confirmation | Exactly one confirmation per booking (database); amount and payment status in the app only; the tap opens the booking |
| Offline warning | 20 reopenings on Wi-Fi with no false warning; airplane mode still shows it and blocks reserve, cancel and pay |
| Status bar | Android Profile, Bookings, Courts, Games: nothing under the clock, at rest or scrolled, at the largest text size |
| Booking safety | All A20 §1 booking, cancellation and payment tests pass with push on, notifications arriving during the actions, and under airplane-mode cycling |
| Regression | A20 checklist §1–8 pass on 0.8.0 |

### 10B. Best-effort operating-system behaviour (measured against targets, recorded)
| Area | Target (not guaranteed) | Why best effort |
|---|---|---|
| Arrival on the phone | Within 10 s of our send, with the app in front, in the background and closed, on both phones | APNs and FCM delivery; Doze, Low Power Mode, Focus |
| Offline phone | On reconnecting, at least the most recent notification is shown | APNs stores one per app; FCM collapses and may reorder |
| Duplicates | None visible; a repeat replaces the earlier one | Expo's at-least-once delivery; replacement depends on collapse and tag support |
| Replacement and grouping | One visible notification per conversation, updated in place | iOS `apns-collapse-id`, Android `tag`; OS grouping rules |
| Badge from a push (iOS) | Equals Bell + Messages at send time | Applied by iOS only if badges are allowed; a late push can carry an older number until the next one or an opening |
| Badge on Android (A17) | A number equal to Bell + Messages, or a dot | Launcher support ([V5]) |
| Badge after a read on the other phone | iPhone within 10 s; A17 within 60 s; otherwise corrected at the next push or opening | TTL-0 syncs are not stored; Samsung may not run a closed app ([V4]) |
| Clearing delivered notifications on the other phone | Within 60 s on the A17 if its background task runs; on iPhone at the next opening | Background execution limits |

## 11. Outstanding defects and requirements register (revision 5)

| # | Item | Source | Owner | Section | Dependencies | Status |
|---|---|---|---|---|---|---|
| X1 | Bell badge missing once for a join request: **intermittent**, already read at 18:23 | A20 | Aux (+ Main website) | §2 | — | **SQL investigation completed (Paul, 6 Dec):** test 1 created 18:22:14, read 18:22:24 (10 s) by a mark of 1 notice in 1 game, version 1, not queued; test 2 created 18:39:53, read 18:40:07 (14 s), the same pattern. Server write and count were correct; one mark-read call covering only that notice marked it within 10 s, before the 18:24 reopening. A single-notice mark does not show the screen: a game page, a list showing only that unread row, or another session all fit. **Which client or screen is not established** (timestamps are supporting evidence; the optional 7-day API-log check stays available until about 13 Dec). The fixes cover every candidate (Option A, `SeenMarker`); read provenance records it for the future |
| X2 | False "offline" warning on reopening (iPhone) | A20 and earlier reports | Aux | §5 | — (a Connection log screenshot is welcome) | Planned |
| X3 | **Android content under the status bar**: Profile at least; Bookings, Courts and Games share the pattern | A20 | Aux | §6 | a screenshot (at rest or scrolled) to confirm | Planned, 0.8.0 |
| X4 | No confirmation for pay-at-the-club and own-confirmed bookings | A20 | Main | §1 | — | 0123 planned, with recovery from committed bookings (§1.1) |
| X5 | Native push, icon badges, cross-device sync, preferences | Paul | Main + Aux | §3 | APNs key, FCM key, Expo token, Vault secret (Paul); [V4]/[V5] on devices | Planned |
| X6 | Read rules: content seen, rows seen, exact version, foreground timers, bounded retries; website parity | Paul | Aux + Main | §2.2–2.4 | — | Planned |
| X7 | Ownership limits: offline sign-out window (at most about 31 days after the last signed-in use: the lease plus the alert TTL; generic texts; §3.2) | Paul | Main + Aux | §3.2 | — | **Accepted by Paul (L1)** |
| X8 | Admin interface usability (D9 website batch) | Paul's staging test | Main | Main's doc | — | Approved; in Main's candidate |
| X9 | **Profile-photo activation** | Paul | Paul + Main | §7 | (1) Vision billing protection: **planning approved (V1)**; (2) Google Cloud project, budget, cut-off function and federation: project, billing and a 100 SEK budget created by Paul; `GCP-RUNBOOK.md` steps 0–10 remaining, starting with the budget measuring cost **before** credits; (3) calibration on test images; (4) the 24-hour report rule; (5) privacy text and counsel; (6) staging switch; (7) device acceptance. **Not** dependent on 0.8.0 | Configuration in progress (§7 F2); nothing live |
| X10 | **Club management access in the native app**: a separate review track, not in 0.8.0 scope. The app stays player-focused; an authorised management entry is to be considered after Main's permission audit | Paul | Aux + Main | project doc "Club management access in the native app" | Main's permission audit (C8 multi-club, C9 roles) | Separate |
| X12 | **Security defect M1 (mandatory; blocker before club staff onboarding or wider public testing):** the app's personal player workflows ("Post a game" picker, booking details, payment read, cancel) show and can act on other players' bookings for staff and admin accounts; the server lets staff run the **player** cancel path on any booking at their club (`cancel_booking(…, false)`) | initial review of revision 3; Paul 6 Dec late night | Main (server) + Aux (app) | §4, §8 steps 4 and 12a, §12 points 14–16; M1 doc revision 3 | **Production investigation complete (Paul, 6 Dec):** Paul is the only live admin; 0 staff; both upcoming bookings are at demo clubs, made by Paul with test accounts | **Approved by Paul for 0.8.0** (no emergency OTA); implementation subject to the final independent review and authorization |
| X13 | **Website marks notices on page load:** the Bell page marks the latest 50 unread; a game page marks all its notices, join requests included (W1, W2) | Main's audit | Main | §2.4 | — | Planned, 0.8.0 |
| X14 | Clients can still set `notifications.read_at` directly (a 0103 column grant), bypassing exact-version marking and provenance; no shipped client uses it | Main's audit | Main | §2.1 | stage-compat | Revoke in 0124 |
| X15 | **Club owner and staff access: backend and website audit** (Main; database, RPCs, routes, Storage), complementing X10 | Paul, ChatGPT | Main | `docs/club/ACCESS-AUDIT.md` (PR #287) | Paul's review | Separate workstream; not in 0.8.0 |
| X11 | Launch items L1–L10 (legal pages, deletion, Apple revocation, store records, certificates, production roll-forward, Play testing, listing, age policy) | launch audit | Paul, Main, Aux | launch pack | various | Public-pilot gate, not 0.8.0 staging |

## 12. Points with Main (all answered; superseded answers marked, revision 6f)
| # | Point | Main's answer |
|---|---|---|
| 1 | Bell data | Corrected query in §2.1 (Europe/Stockholm; v3's +02:00 window would have missed both requests). **Run by Paul; results in §2.1 and X1.** **Supporting evidence only**; the cause cannot be proven retrospectively; read provenance closes this for the future |
| 2 | `join_request.actor_id` | **Confirmed** on a replica of int: set by `notify()` to `auth.uid()`; `authenticated` can select the column; RLS limits rows to the recipient. Null only on the queued path |
| 3 | Website read rules, R1–R3 parity | **Confirmed, with the work in §2.4:** today the website marks on page load (W1, W2). About 1 day |
| 4 | Offline sign-out | **Confirmed:** device secret; O2 retry on reconnect; **O5 30-day lease** (claim check on the heartbeat age); deletion of devices and pending pushes **when closing starts** (in the closing pipeline's first transaction). Added: **O10** OS unregistration (to verify, [V6]) and **O11** alert TTL 24 h |
| 5 | Payload with `r` and `g` | **Confirmed** as in §3.1 |
| 6 | Trailing chat send; texts | **Confirmed.** Texts follow D10 (fully generic lock-screen texts; it supersedes D9) and D3 (amounts only in the app), **both approved by Paul (§0.3)** |
| 7 | Send-time re-check at the current rev | **Confirmed:** the claim compares the outbox row's rev with the notice's current rev. A superseded rev is skipped; the newer rev has its own key and is sent |
| 8 | Badge syncs with TTL 0 | **Accepted.** It is better than v3's trade-off: a TTL-0 sync is not stored, so it can never displace a stored alert. An offline phone re-bases at its next alert or opening |
| 9 | Alerts as notification messages on Android (O8 not adopted) | **Accepted.** v3's "Android drops another account's push before display" was **wrong**: with the app in the background or closed, the OS displays title/body notifications without running app code (Expo, "About notification types"). Content minimisation (D3, D9), O5, O10 and O11 bound it instead |
| 10 | Three preference columns | **Confirmed** |
| 11 | Sequence and effort | **Confirmed:** §8. Main about 3.5 days. 0123 ships in the one 0.8.0 candidate |
| 12 | Fully generic push texts (D10) | **Confirmed; approved by Paul (§0.3).** 0124 adds one `push_category_text(category, grouped)` returning the four fixed texts. The sender uses only that; `push_text` and `push_text_booking` stay for in-app bodies and e-mail. Simpler than D9: no per-kind wording to review |
| 13 | M1 audit: staff-wide reads of `bookings` and `payments`, the staff path in `cancel_booking`, `matches` read policies | **Answered** in `docs/club/ACCESS-AUDIT.md` (PR #287), with probes on a replica of int:<br>• staff read bookings, payments and payouts **of their own clubs only**, by design for the desk; other clubs give 0 rows;<br>• `cancel_booking(…, true)` refuses anyone who is not staff of that booking's club (`forbidden`);<br>• `matches: read` also lets club staff read every game at their club (`is_staff_of`). That is acceptable for the desk, but it is why the app's player screens must filter to the signed-in player (M1).<br>The gap is inside a club: no owner, manager or reception roles (S1); separate track |

| 14 | **[Partly superseded by points 15–16:** no `cancel_my_booking`; `cancel_booking` itself becomes owner-only (L2), the staff path moves to `club_cancel_booking` (L1), and no version gate is used. The production-exposure question is closed in point 16.**]** **M1 server enforcement (Paul: client filtering is not a boundary):**<br>• owner-only `my_booking`, `my_postable_bookings`, `my_booking_payment`, `my_bookings_money`;<br>• `cancel_my_booking`, with the website player Cancel switched to it;<br>• `cancel_booking` unchanged for the staff workflow. Note: the 0.7.0 player path today calls `cancel_booking(…, false)`, which staff may run on **any** booking of their club; Main's probe covered only `(…, true)`;<br>• optional hardening (refuse non-staff in `cancel_booking`) only once 0.7.0 installs are retired or version-gated;<br>• **confirm no production exposure** (live `club_staff` and admins; no live app channel) | **Answered (Main, revision 6b):**<br>• **Agreed:** the server enforcement as specified (owner-only `my_*` functions, `cancel_my_booking`, the website's player Cancel switched to it, staff `cancel_booking` unchanged), in the 0.8.0 candidate, with Aux's app half.<br>• **Correction to Main's earlier probe:** it tested only `cancel_booking(…, true)`. With `false` (the player path), staff can also cancel any booking at their club; that is the staff calendar's legitimate "player asked" path, which is why the player app must stop using `cancel_booking` (Aux's `cancel_my_booking`).<br>• **Production exposure: Main cannot confirm "none", and the repository shows there can be some.** The **live** app exists: the `preview` channel ("CourtBook on Paul's test phones, live database") received updates from 20–23 Nov (`mobile-update` runs 33–57), and a `pilot` channel exists for Google Play closed testing. Both carry the M1 code: the picker since 0.3.0 (20 Nov), booking details since 0.2.0 (14 Nov). So live exposure exists exactly when the **live** database has admin or `club_staff` accounts that use those apps.<br>• **Main has no live database access.** Paul runs the read-only count below on the **live** project; if it shows only Paul's own admin account, the exposure is Paul seeing other test players' bookings in his own app |

**M1 production check (completed by Paul, 6 Dec; results in point 16 and the M1 doc §7.4, §8). The query, kept for the record:**

```sql
-- READ ONLY. Who could see other players' bookings in the app's player screens (M1), on this database.
select (select count(*) from profiles where 'admin' = any(roles))                  as admin_accounts,
       (select count(distinct profile_id) from club_staff)                          as staff_accounts,
       (select count(*) from bookings where status = 'confirmed' and start_at > now()) as upcoming_confirmed_bookings,
       (select count(distinct player_id) from bookings
         where status = 'confirmed' and start_at > now())                           as players_with_upcoming_bookings;
```

- **Result:** 1 admin (Paul), 0 staff; the 2 upcoming bookings are Paul's test bookings at demo clubs. Paul's condition is met; M1 stays in 0.8.0, with no OTA (point 16).

| 15 | **M1 legacy path: retirement without client versions (Paul, 6 Dec late night; Aux proposal, M1 doc §7):**<br>• closing the database path does **not** break old apps, which only touch their own bookings, so no version gate or retirement wait is needed;<br>• L1 staff/admin functions and website switch → L2 `cancel_booking` owner-only (replaces `cancel_my_booking`) → L3 table reads owner-only, **admins included** (PR #287's "own rows plus admin" would keep the old app's exposure for admins) → L4 `my_*`;<br>• applied on live before any staff or second admin account exists there.<br>**Live check (Paul, 6 Dec):** 1 admin, 0 staff, 2 upcoming confirmed bookings, 1 player with them. Still to confirm (M1 doc §7.4): the admin is Paul, and that player is a test account | **Answered (Main, revision 6d):**<br>• **L1–L3 confirmed, with one order constraint:** L3 (table reads owner-only, admins included) breaks every website page that reads `bookings`/`payments` directly as staff or admin. So L1 must be live, and the website switched to it, before L3. **[Superseded in revision 6g by §8.1:** not one migration but three stages, expand (L1, L4) → switch (website) → restrict (L2, L3), with a forward-only rollback.**]**<br>• **Website inventory (int, 6 Dec)**, direct table reads that depend on staff or admin-wide access and move to L1 functions:<br>&nbsp;&nbsp;– staff: `staff/[slug]/page.tsx:56`; `staff/[slug]/landed.ts:25,32,35`; `staff/[slug]/DayCalendar.tsx:216,244,305,340,668` (line 340 is the occupancy read); `lib/staffPayments.ts:13` (payments);<br>&nbsp;&nbsp;– admin: `components/PlatformFault.tsx:54` (any booking by reference).<br>• **Player-own reads, unaffected by L3** (they read only the signed-in player's rows): `bookings/[id]`, `pay/[id]`, `pay/return`, `me`, `club/[slug]/matches`, `api/pay/simulate`, `lib/payments/startFlow.ts`.<br>• **Cancel:** the staff calendar (`DayCalendar.tsx:678`, both club-caused and player-asked) → `club_cancel_booking` (L1); the website player Cancel (`CancelButton.tsx:29`) and the app (`mobile/lib/cancel.ts:53`) keep `cancel_booking`, owner-only after L2.<br>• No Realtime subscription reads `bookings` or `payments` (only `notifications`), so L3 breaks no live update.<br>• The money pages use SECURITY DEFINER functions (`payments_summary`, `payments_list`, `refunds_due`, `club_balances`), so L3 does not affect them. Each filters with `is_staff_of` (that club's staff, or an admin), not with the player's own rows. Narrowing them to owner rank is matrix row 18 in PR #287 (C1), not M1.<br>• Live check: Paul is running the §7.4 confirmation (the admin is Paul; the player is a test account) |

| 16 | **M1 production exposure and release decision** | **Closed (Paul, 6 Dec late night):** Paul is the only administrator on live; zero club staff accounts; both upcoming confirmed bookings are at demo clubs and were created by Paul with test accounts (queries in M1 doc §7.4). **Decision:** M1 stays in 0.8.0; no emergency OTA. **Condition:** the legacy database read and cancellation paths are closed and verified on live (§8 step 12a) before any real club staff is onboarded or public testing is expanded; legitimate personal booking operations stay backward compatible |

## 13. Questions for the independent review (ChatGPT)
1. Are the read rules (§2.2–2.4) sufficient to rule out marking unseen content, on both clients, including races between a refresh and a timer?
2. Is version safety (R1) complete across the server, the app cache, delivered notifications and badge syncs?
3. Do R3's limits prevent duplicate channels, overlapping reads and retry storms, including on rapid foreground and background changes and account switches?
4. **Ownership (§3.2):** do O1–O7 bound the offline-sign-out window acceptably? Is the device secret sound (storage, guessing, replay)? Is the 30-day lease right? Should O8 or O9 be in the pilot?
5. Can the outbox, its unique keys, the trailing send, receipts, TTL-0 syncs and crash safety produce duplicates, lose an alert, or leave a badge permanently wrong?
6. Are the platform statements in §3.8 accurate, and is anything marked "guaranteed" actually best effort?
7. Is the offline fix (§5) unable to weaken the strict pre-send checks? Is §3.9's non-interference complete?
8. Privacy: payload IDs, the fully generic lock-screen texts (D10), diagnostics fields, store declarations.
9. Is the sequence (§8) correctly gated, and is anything missing from the register (§11)?
10. **Evidence (§2.1):** is the corrected query, read as supporting evidence only, the right use of the database? Is read provenance (`read_session`, `read_via`) proportionate for future incidents?
11. **Non-interference (§3.5, §3.9):** is "append-only events, no unique index, no foreign keys, exception-guarded, sender with lock and statement timeouts and no write path to money" sufficient? Can push or badge code ever make a booking, payment or credit operation wait, fail or repeat?
12. **Alert TTL 24 h (O11):** is the trade-off right (bounded delayed delivery versus no banner for a phone offline longer than 24 h)?
13. **Revision 6:**
    - Are B1–B5 and F1–F7 sufficient bounds on waiting in user transactions?
    - Is O12 (a secret rotated on every bind, with an atomic conditional delete) free of races?
    - Is the exposure bound (§3.2) complete?
    - Is the job/delivery distinction (§3.11) stated correctly everywhere?
    - Is the provenance store sufficiently restricted?

## 14. Ownership
| Part | Owner |
|---|---|
| 0123, 0124, sender, health checks, website read rules, D9, runbook, review pack for the backend | Main |
| App read rules, offline fix, status bar, push, badges, routing, sync handling, diagnostics, app tests, device checklist | Aux |
| Decisions, credentials, authorizations, device testing | Paul |
| Independent review | ChatGPT |
