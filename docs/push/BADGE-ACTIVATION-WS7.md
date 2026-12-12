# App-icon badge: server evidence and activation procedure (WS7, 13 Dec)

Status: **evidence only. Nothing is activated.** Push delivery stays `off` on staging and live (0135's default).
Every step under "Activation" needs Paul's separate authorization. It is not part of the 0.8.0 fixture work.

Paul reconfirmed that notifications must appear on the MatchSlot icon. Aux qualifies the app's half. This document
covers the server's half.

## 1. What the server guarantees, and where it is proved

All suites run locally on scratch copies, and nothing is sent. The 0124 and 0135 files are byte-identical on the
0.8.0 line (`int/pilot-26nov-staging`) and on #441 (sha256 `a7256a44…`, `6dde2a6e…`).

| Requirement | Server rule | Evidence (local, 13 Dec) |
|---|---|---|
| **Server-authoritative unread totals** | The badge sent is `push_unread_count(account)`, the account's Bell + Messages unread, computed in the database. A badge sync always carries a number from the server; the phone never computes its own | `badge_ws7.sh` W1, W1c; `push.sh` B0, B1a |
| **Generation ordering** | Every heartbeat and badge sync carries a strictly newer generation `g` per account. An older revision's read can neither mark a newer one read nor clear its alert | `badge_ws7.sh` W3, W3b; `push.sh` R2b, B2, B2b, B4 |
| **Cross-device read sync** | A notice read on one device queues a sync that clears it on the account's other phones, even when the total is unchanged | `push.sh` B1, B1b, B1c |
| **Badge reset** | Everything read on any device: every phone of the account is sent badge 0 | `badge_ws7.sh` W2 |
| **Account isolation** | A job is only ever addressed to a phone of the same account. Each account's phones hold its own total. A phone can only be taken over with proof of possession (0135) | `badge_ws7.sh` W1, W1b; `push.sh` R6–R12k, R14a–f; `p801.sh` |
| **Revoked device or session** | Before anything is sent, the claim re-checks: device disabled, lease (30 days), **auth session still exists** (`session_gone`), account closing, suspended. DeviceNotRegistered from Expo disables the device. Sign-out forgets the device (O2 secret) | `badge_ws7.sh` W4 (control `nosession` caught), W5; `push.sh` R10–R10f, Q10 |
| **Nothing while push is off** | `push_delivery = off` (owner-only switch): nothing is claimed by any role; no new registration, token refresh, transfer or challenge; unregister still works | `push_off.sh` O1–O5b (30/30); `badge_ws7.sh` W6 |
| Payload | Badge syncs carry no text (TTL 0, no title or body). Alerts carry only v, t, id, r, k, b, p, g | `push.sh` B5, N2b |

Results on 13 Dec:
- `push.sh` 124/124;
- `push_off.sh` 30/30;
- `p801.sh` 21/21;
- `push_controls.sh`: every planted fault caught;
- `badge_ws7.sh` 9/9, with `CONTROL=nosession` caught (W4).

The fixture retirement bans the accounts and deletes their sessions and refresh tokens. By W4, nothing more can then
reach a fixture phone, even with push on.

## 2. Activation, when authorized (none of this is done)

Preconditions:
- the 0.8.0 device fixtures are removed and verified (WS6);
- Aux's app-side badge qualification has passed;
- the iOS build has the Push capability. Build #22 failed because its profile lacked it; see the c9 staging build doc.

1. **Phone credentials (Paul + Aux):**
   - iOS: the APNs key in EAS;
   - Android: FCM `GOOGLE_SERVICES_JSON`;
   - then a staging build that includes them.
2. **Sender credentials (Paul):**
   - the `push_sender` JWT and the Expo access token;
   - stored as server-only variables on `courtbook-staging` (`SUPABASE_PUSH_SENDER_JWT`, `EXPO_ACCESS_TOKEN`);
   - never in the repository or the logs.
3. **Schedule (reviewed commit):** the one-minute call of `/api/internal/push/send`. This is a schedule activation and is **not authorized now**.
4. **Website switch:** `PUSH_ENABLED=1` on staging only.
5. **Database switch, staging, owner only:**
   - in the Supabase SQL editor of the **staging** project: `update app_settings set value = 'on' where key = 'push_delivery';`
   - the trigger refuses every role but the database owner;
   - alerts queued more than a day earlier are skipped as expired, not sent (O5).
6. **Device checks:**
   - the icon number equals the Bell + Messages total;
   - reading on the other phone resets both to 0;
   - signing out stops pushes to that phone;
   - another account on the same phone never sees the first account's number.
7. **Health:** read-only `select * from push_health()`: unsent after 2 minutes, failed in 24 h, disabled in 24 h, receipts unchecked.

**Turning it off:**
- `update app_settings set value = 'off' where key = 'push_delivery';` The very next claim hands out nothing (O5b).
- Then set `PUSH_ENABLED=0`.

Queued jobs expire after 24 h.

**Live:** the same steps, separately authorized after staging, with live's own credentials. Not prepared here.
