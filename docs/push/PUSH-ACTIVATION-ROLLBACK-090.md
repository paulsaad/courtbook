# Push notifications: server-side activation and rollback, evidence at the 0.9.0 stage (WS3, 13 Dec)

**Status: prepared. Push is OFF on staging and live, and nothing here turns it on.** Each step in §3 and §4 needs Paul's
separate authorization. Server evidence is local, on scratch databases; nothing is sent to Expo.
This document completes `BADGE-ACTIVATION-WS7.md`: the same guarantees, re-proved at the 0.9.0 stage, plus a read-only
"inactive" check, a rollback postcheck and the device plan for Aux.

## 1. Evidence at the 0.9.0 stage (0001–0135 + the 14 files, 0149 last; legacy doors closed)

The core suite is `run.sh` with `EXTRA_MIGRATIONS` = the 14 files in manifest order and `LEGACY_CLOSED=1`: **407 checks, 0 failures**. The push suites then run on that database:

| Suite | Result |
|---|---|
| `push.sh` | **124 of 124** |
| `push_off.sh` | **30 of 30** |
| `p801.sh` (stolen-token claims) | **21 of 21** |
| `push_controls.sh` | **9 of 9 planted faults caught** |
| `badge_ws7.sh` | **9 of 9** |
| `push_undo.sh` | **11 of 11** |

The same suites at 0135 (13 Dec, earlier): 124 / 30 / 21 / all caught / 9. **0.9.0 changes nothing in push.**

| Paul's requirement | Where it is proved |
|---|---|
| Delivery (what is queued, for whom, when; nothing after 24 h; preferences respected) | `push.sh` N1–N9b, H6–H10 |
| Badge totals = Bell + Messages unread, computed by the server | `badge_ws7.sh` W1, W1c; `push.sh` B0, B1a |
| Generation ordering (an older read can neither mark a newer one read nor clear its alert) | `badge_ws7.sh` W3, W3b; `push.sh` R2b, B2, B2b, B4 |
| Retries (bounded: 5 attempts; a permanent refusal is never retried; receipts after 15 min) | `push.sh` Q5, Q6, Q10 |
| Deduplication (two senders claim disjoint jobs; concurrent prepares never duplicate; a newer revision supersedes the old) | `push.sh` Q1, Q11, H10, N6, N6b |
| Cross-device sync (a read on one phone clears the others; all read: badge 0 everywhere) | `push.sh` B1, B1b, B1c; `badge_ws7.sh` W2 |
| Revoked sessions (claim re-checks the auth session: `session_gone`; lease 30 days; closing; suspended) | `badge_ws7.sh` W4 (control `nosession` caught), W5; `push.sh` R10–R10f |
| Account switching on one phone (refused until the phone shows the old account's secret; another account cannot take a binding without proof) | `push.sh` R6, R9, R10, R10d, R10f, R12h, R14a–f; `p801.sh` |
| Stale tokens (old secret: `stale`; DeviceNotRegistered disables the device; a dead holder protects nobody) | `push.sh` R3b, R9b, Q7, Q10, R12k |
| Completely inactive while off (nothing claimed by any role; no registration, refresh, transfer or challenge; unregister still works) | `push_off.sh` O1–O5b; `supabase/live/push_inactive_check.sql` (below) |

## 2. The read-only "inactive" check (new)

`supabase/live/push_inactive_check.sql` is run with `.github/scripts/run-check.sh <db> … status`. Rows: item | detail | OK or STOP. Counts only. It checks:
- `push_delivery` = `off`;
- the owner-only guard trigger is present;
- nothing sent in 24 h;
- nothing claimed now;
- no receipt waiting;
- no device registered or refreshed in 24 h;
- no proof challenge pending;
- for information: devices on record, and queued jobs.

Local results:
- a 0135 staging-like database: every row OK;
- control `push_delivery = on`: STOP, named.

It is ready to be added to the staging workflow as a read-only action (a reviewed PR; not done).

## 3. Activation (when authorized; none done)

**Preconditions:**
- the 0.8.0 device fixtures are removed and verified (WS6, in progress);
- `push_inactive_check.sql` passes on the target;
- Aux's physical-device qualification (§5) has passed on a build with push credentials;
- the iOS build has the Push capability. Build #22 failed without it.

**Steps, in order:**
1. **Phone credentials (Paul + Aux):**
   - the APNs key in EAS;
   - FCM `GOOGLE_SERVICES_JSON`;
   - a staging build that includes them.
2. **Sender credentials (Paul):**
   - `SUPABASE_PUSH_SENDER_JWT` and `EXPO_ACCESS_TOKEN`, as server-only variables of `courtbook-staging`;
   - never in the repository, logs or chat.
3. **Sender schedule:** the one-minute call of `/api/internal/push/send` (Bearer `CRON_SECRET`), in a reviewed commit. This is a schedule activation.
4. **Website:** `PUSH_ENABLED=1`, staging only.
5. **Database switch, staging, owner only:** in the Supabase SQL editor of the staging project:
   `update app_settings set value = 'on' where key = 'push_delivery';`
   - The guard refuses every other role.
   - Alerts queued more than a day earlier expire unsent.
6. **Postcheck (read only):** `select * from push_health();`
   - unsent after 2 min = 0;
   - failed in 24 h = 0;
   - disabled in 24 h as expected;
   - receipts unchecked = 0 after 15 min.
7. **Devices (§5)** on the activated staging, with Paul watching.

## 4. Rollback (any time, one statement first)

1. `update app_settings set value = 'off' where key = 'push_delivery';` (staging SQL editor, owner). The very next claim hands out nothing (`push_off.sh` O5b). Nothing queued is sent.
2. `PUSH_ENABLED=0` on the website, then remove the sender schedule (reviewed commit).
   - **Monitoring (WS12, 14 Dec):** at the same time, deactivate (or mute) the push monitor that was chosen at activation (Sentry `push-sender`, the push condition in `/api/health`, or the Healthchecks.io check). Otherwise a deliberate stop is reported as a missed or failed scheduler.
3. **Rollback postcheck:** `push_inactive_check.sql`.
   - Every row must be OK, except "nothing sent in the last 24 h". That row STOPs, correctly, until 24 h after the last send.
   - "nothing claimed now" must be OK at once.
4. Credentials may stay stored; with the switch off they reach nothing. Rotating them is a separate decision.

**Never:**
- push on live before staging has passed §5;
- a fixture account receiving pushes after its retirement (W4: a retired account has no session, so nothing is claimed for it);
- text in a badge sync.

## 5. Physical-device qualification (Aux, with Paul)

These rows are for Aux's device register. Expected server results come from §1.

| # | Scenario | Expected |
|---|---|---|
| D1 | One account, one phone: a booking notice | an alert; the icon shows Bell + Messages; it opens the right screen |
| D2 | One account, two phones: read on phone A | phone B's badge drops to the new total without a new alert; all read → both 0 |
| D3 | Two accounts on one phone (sign out A, sign in B) | after sign-out, A's pushes stop at once. B registers only with proof; B never sees A's number |
| D4 | Phone offline during sign-out, then another account signs in | B's registration is refused until the phone has forgotten A (R10) |
| D5 | Reinstall (new token) | the old token is retired (DeviceNotRegistered or stale); exactly one device row is active |
| D6 | Session revoked on the server (sign out everywhere / retirement) | nothing more is delivered to that phone (W4) |
| D7 | Preferences off (bookings / messages) | the matching pushes are not sent (N7, H9) |
| D8 | Many messages in one conversation | one alert per window; after a read, the next one alerts at once (H6) |
| D9 | Push switched off mid-session | nothing more arrives; the in-app Bell still works |
| D10 | iOS and Android, each | D1–D9 on both platforms |
