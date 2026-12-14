# Push notifications: contract, reliability and monitoring readiness (WS11–WS12, Main, 14 Dec)

**Push stays OFF. #468 (schedule) stays isolated. No monitor was created, no subscription bought, no credential touched.**

## 1. Notification contract (shared with Aux), verified 14 Dec on the final schema

| Notice kind (database) | Category | Lock-screen text (generic: no name, club or time) | Android channel |
|---|---|---|---|
| booking_confirmed, booking_changed, booking_cancelled, booking_cancelled_platform | bookings | "You have a booking update." | `bookings` |
| join_request, join_accepted, join_declined, player_joined, player_left, player_removed, match_cancelled, match_full_waiting, booking_moved, booking_unlinked, court_resolved, court_lost | games | "You have a game update." | `games` |
| game chat message (one or several) | messages | "You have a new message." / "You have new messages." | `messages` |
| badge sync (`t:"r"`), token challenge (`t:"v"`) | — | none (data only) | none |
| any other kind | — | **no alert at all** (`push_category` returns null) | — |

- **Two layers.** The database picks the text (`push_text`/`push_category`). The sender (`src/lib/push/expo.ts`) accepts only the four texts and maps each to exactly one channel. An Android alert whose text has no channel is **refused**, never sent to Android's "Miscellaneous" fallback.
- `booking_moved` (the court booking of a *game* was moved) is correctly a **games** notice.
- **Deep links and unread state** stay with the existing notice ids (unchanged since 0124/0135). The app's destinations are Aux's (journeys PASS on p12).

## 2. Evidence run 14 Dec (fresh, on the final 0.9.0 schema)

| Suite | Result |
|---|---|
| `push/push.sh` (recipients, bindings, takeover refusal, badge, grouping, provider results, retries, invalid tokens) | **124 of 124** |
| `push/push_controls.sh` (5 planted defects: takeover, noclear, noguard, tokendelete, noproof) | **every planted fault caught** |
| `push/push_off.sh` (push disabled: nothing claimed, nothing sent, nothing queued for sending) | **30 of 30** |
| `push/push_undo.sh` | PASS |
| `push/badge_ws7.sh` | 9 of 9 |
| `push/p801.sh` (token possession, 0135) | PASS |
| Sender unit tests (`src/lib/push/*`, route, monitor) | 38 of 38 |

**Delivery guarantee (stated honestly).**
- **The database side.** It claims each job under a lease, records each provider answer once, and retries transient failures with a cap. A permanent answer (DeviceNotRegistered, …) disables the token. Concurrent senders cannot both claim a job.
- **External delivery is at-least-once.** If a run sends and then dies before recording, the job is retried and the phone may get the same generic alert twice. Collapse ids (iOS) and tags (Android) make the second one replace the first. Exactly-once delivery is **not** claimed.

## 3. Monitoring (#471): what each state looks like

| State | What happens | Seen as |
|---|---|---|
| Run OK, nothing queued | `in_progress` → `ok` | OK |
| Run OK, notifications delivered | `in_progress` → `ok` | OK (counts in the route's log, not in Sentry) |
| Run partly failed (some deliveries failed) | `failures > 0` → `error` | failed check-in; an issue after **2 in a row** |
| Run completely failed (prepare failed, sender misconfigured) | `error` | as above |
| Scheduler never runs | no check-in | **missed** after the 3-minute margin; an issue after 2 |
| Push intentionally disabled (`PUSH_ENABLED` not 1) | no check-in | **before activation:** nothing exists, nothing alerts. **After activation:** disabling looks like "missed" → see §5 (should-fix in the rollback) |
| Backlog not clearing (runs "ok", but jobs keep failing transiently or are not claimed) | `ok` or `error` depending on step results | **Not reliably detected by check-ins alone** → see §4, option B |

## 4. Sentry plan, quota and costs

**Plan.**
- Last verified read-only on 30 Nov: the free **Developer** plan, one member.
- The read-only re-check on 14 Dec could not be done: the built-in browser is not signed in to Sentry, and Main did not sign in. Paul can confirm in 10 seconds: Settings → Subscription.

**What the plan allows** (Sentry docs, 14 Dec):
- Every plan includes **1 cron monitor** and **1 uptime monitor**.
- Extra monitors cost $0.78/month each (cron) and $1.00 (uptime), but **only from a pay-as-you-go budget, which exists only on paid plans** (Team from $26/month).
- On Developer you cannot add a second cron monitor.

**Our one cron monitor is taken** by `deletion-retry` (staging and production as environments of the same monitor). The uptime monitor watches `/api/health` (W2a, alert A4).

**Consequence for #471.**
- As written, the push sender upserts a **second** monitor (`push-sender`). On the Developer plan its check-ins would be dropped for lack of quota.
- The "scheduler stopped" alert would **not** exist, and nothing would fail loudly.
- **This must be settled before push activation.** It is not a blocker for the freeze, because push is off.

**Options** (Paul decides at activation; each is one step):

| Option | What | Cost | Detects stopped scheduler? | Detects backlog? | New service? |
|---|---|---|---|---|---|
| **A (recommended if budget allows)** | Team plan + PAYG budget; keep #471 as is | $26/month + $0.78 | yes (3 min) | partly | no (existing Sentry) |
| **B (recommended at $0)** | Keep Developer. The existing **uptime monitor** on `/api/health` covers push too: when `PUSH_ENABLED=1`, health also returns 503 if the oldest unsent push alert is older than 10 minutes. #471's check-ins are then switched off (or kept for history; they do no harm when dropped) | $0 | **yes, whenever something is waiting to be sent** (a stopped scheduler with nothing to send harms nobody) | **yes** | no (existing uptime monitor) |
| C | Healthchecks.io ping per run (already used for the auth-mail monitor, L20) | $0 (free tier) | yes | no | existing account; one new ping URL (a credential) |

- **B needs a small reviewed code change** to `/api/health`: one extra read, no personal data, and the answer stays `{ok}` only. It is **not** made tonight, because push is off and the choice is Paul's.
- **Staging and production separation.** Sentry environments (`staging` and `production`) on the same project, as for `deletion-retry`. For option B, the uptime monitor watches production only; staging is checked by hand during the activation rehearsal.
- **Alert delivery.** Email to Paul is the only action on Developer. Slack and other chat need Team.

## 5. Findings

| Severity | Finding | Where | Correction |
|---|---|---|---|
| **Should-fix before push activation** | The `push-sender` cron monitor cannot exist on the Developer plan (the 1 included monitor is used by `deletion-retry`) | `src/lib/push/monitor.ts` (#471) | Paul chooses A, B or C (§4). Nothing to do while push is off |
| Should-fix (documentation) | The rollback plan disables push but does not say to mute or deactivate the push monitor. After activation, a deliberate disable would raise "missed" alerts | `docs/push/PUSH-ACTIVATION-ROLLBACK-090.md` §rollback | Add: "deactivate (or mute) the `push-sender` monitor" next to `PUSH_ENABLED=0` (written into the activation checklist; the doc is updated in this branch) |
| Accepted limitation | At-least-once delivery: a rare duplicate generic alert | sender | Collapse id / tag replace it |
