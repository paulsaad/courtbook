# Push notifications: Android channels, sender schedule and reliability (WS4, WS5; Main, 13 Dec)

**Push stays disabled.** Nothing here sets a credential, a variable, a schedule or `PUSH_ENABLED`.

## 1. Correction: the plan is Pro, not Hobby
On 13 Dec I wrote that the project was on Vercel Hobby. That was wrong: I inferred it from a test comment
(`src/lib/deletion/schedule.test.ts`, "fits Hobby") instead of checking. Verified today, read-only:
- the projects `courtbook` and `courtbook-staging` belong to the team `paul-bc50` (`team_XpW9nlwRfsTpp2Ow0NFJuPbC`, from
  the Vercel deployment notes on every PR);
- that team's billing page reads **Pro Plan**.

Official limits (Vercel docs, "Schedules Limits", beta): **Pro: every minute, with a 1-minute jitter window by default**;
Hobby: every 15 minutes at most (fixed 15-minute jitter). Cron Jobs (legacy) on Pro: once per minute. So the existing
plan supports the one-minute sender schedule; no new subscription and no database-side scheduler is needed.

## 2. Android channel mapping (Aux's proposal on #461, adopted)
`src/lib/push/expo.ts` (club/090-c9 `c96b067e`): the text chosen by the database decides the channel.

| Text (0124 `push_text`) | Notice kinds | Channel |
|---|---|---|
| You have a new message. / You have new messages. | chat | `messages` |
| You have a game update. | join_request, join_accepted, join_declined, player_removed, player_left, player_joined, match_cancelled, match_full_waiting, booking_moved, booking_unlinked, court_resolved, court_lost | `games` |
| You have a booking update. | booking_confirmed, booking_changed, booking_cancelled, booking_cancelled_platform | `bookings` |
| (none) | every other or unknown kind | no alert at all (push.sh L2–L3) |

- iOS, badge syncs and token challenges carry no channel. A text without a channel is refused, never sent to a fallback.
- **Compatibility:** 0.8.0 (candidate 9, `56e79127`) and 0.9.0 both create exactly `messages`, `games`, `bookings`
  (`ANDROID_CHANNELS` in `mobile/lib/push/PushRoot.tsx`); the test reads that list so the server can only name channels
  the app creates. An app without a channel would fall back to "Miscellaneous", as with "default" today.
- Tests: `expo.test.ts` 18/18 (4 new). Controls: the old `"default"` → 2 tests fail; games mapped to bookings → 1 fails.
  The third control (an unmapped text falling back to "default") is unreachable while the mapping covers all four
  texts, which a test enforces.

## 3. Schedule (prepared, not in the release tree)
`ops/push-schedule-090` (`b64658ef`, on c9): `vercel.json` `push-send` = `* * * * *`, GET `/api/internal/push/send`,
default jitter. Merged only at push activation step 3. Tests: the schedule's shape, the route's bearer check before the
kill switch, `maxDuration` 60.

## 4. Reliability review
| Requirement | Mechanism | Evidence |
|---|---|---|
| Scheduler authentication | `Authorization: Bearer CRON_SECRET`, compared in constant time (`bearerMatches`); the same mechanism the deletion-retry schedule already runs with | route.test 1 |
| Unauthorized invocation | no secret → 503 `not_configured`; wrong bearer → 401; nothing runs | route.test 1–3 |
| Concurrent runs | `push_prepare` takes a lock, a second run answers `busy` and stops; claims use SKIP LOCKED | push.sh Q11, Q1; sender.test "busy" |
| Duplicates | one job per (device, notice, rev), (device, conversation, seq), (device, generation) by unique indexes; hand-over to Expo at least once, collapsed on the phone by `collapseId`/`tag` | push.sh N3, H10, Q3 |
| Retries / temporary provider failure | transient codes retried at most 5 times (1, 5, 15, 60 min) | push.sh Q4–Q5; sender.test "Expo down" |
| Permanent failures | never retried; reported by code only | push.sh Q6; sender.test |
| Invalid device tokens | `DeviceNotRegistered` (ticket or receipt) disables the device; its other jobs are skipped | push.sh Q7, Q10 |
| Stuck jobs | a claimed job not recorded within 2 minutes is claimed again | push.sh Q3; sender.test "lost record" |
| Recovery after downtime | jobs expire after 24 h (never a stale push); each run drains up to 5 × 100 | push.sh; sender.test "maxBatches" |
| Lock-screen privacy | four fixed texts, payload of ids and the kind only | push.sh L1–L5; expo.test |
| Staging/production separation | per-Vercel-project server-only variables (`CRON_SECRET`, `PUSH_ENABLED`, `EXPO_ACCESS_TOKEN`, `SUPABASE_PUSH_SENDER_JWT`); production keeps `PUSH_ENABLED` unset; separate Expo projects per app variant (Aux) | route.test 2–4 |
| Disabled until authorized | no schedule in the release tree; route inert without `PUSH_ENABLED=1` and both credentials | route.test 2–3 |
| **Monitoring** | failures reported as `pushRunFailed` / `pushSendFailed` / `pushDeviceDisabled` (codes only); **Sentry cron monitor `push-sender`** (club/090-c10): every enabled run checks in `in_progress` → `ok` / `error`; a scheduler that stops calling the route is a **missed** check-in after 3 minutes; 2 failed or missed runs in a row open an issue | sender.test; route.test "monitoring" 4 cases; monitor.test 3; controls: no check-in, always ok, check-in while disabled → caught |

**Scheduler failure and a scheduler that stops entirely (Paul, 13 Dec): prepared.** Check-ins are sent only once
`PUSH_ENABLED=1` (while push is off no monitor exists, so no false alarm). At activation (PUSH-SENDER.md §4, after step
3): one Sentry alert rule on `push-sender` (missed or error) to Paul's email. Before adding it, check that the Sentry
plan's cron-monitor allowance covers a second monitor (deletion-retry is the first); nothing is created by this change.

## 5. Unread counts and badges (contract with Aux)
- Badge number = `push_unread_count` = unread notices (Bell, excluding chat notices) + unread conversations (Messages),
  the same two counts as the app's and website's bells.
- iOS: the number travels in alerts and silent badge syncs. Android: the app sets the badge from the data; **launchers
  differ** (some show a dot, some a number, some nothing), so identical numeric badges across Android launchers are not
  promised.
- Logout, account switch, suspension (`claim_push_work` skips suspended accounts) and closure (devices forgotten) are
  covered server-side by push.sh and on the phones by Aux's PQ rows (PQ-24–26).
