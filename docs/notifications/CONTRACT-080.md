# 0.8.0 backend ↔ app interface contract (Main → Aux, 6 Dec, late night)

**Binding for both implementations.** A change to anything here is a commit to this file, announced on PR #292, before
code depends on it. Plan: `docs/release/080-final-plan.md` (approved at `cdac306c`).

Conventions:
- Every function is called through PostgREST `rpc`.
- Refusals are PostgreSQL exceptions whose **message is the code**: `not_authenticated`, `forbidden`, `not_found`,
  `bad_items`, `bad_input`, `installation_bound` (§3, revision 2).
- Times are ISO 8601 with offset. Money is `numeric` and arrives as a JSON number; the app already accepts strings too.
- "Own" always means `player_id = auth.uid()` (or `profile_id`). It is **never widened** for staff or admins.

## 1. M1 (migration `0125_m1_expand`; the app may rely on these once 0125 is on the environment)

| Function | Arguments | Returns | Replaces in the app |
|---|---|---|---|
| `my_booking` | `p_booking uuid` | **0 or 1 row**: `id, player_id, club_id, court_id, status, start_at, end_at, hold_expires_at, price_usd, fee_usd, club_name, club_slug, club_timezone, club_cancel_cutoff_hours, club_location_url, club_payment_mode, club_lat, club_lng, court_name, court_sport`. No row unless own | `useBooking` (`bookings.ts:21`) |
| `my_postable_bookings` | — | own bookings, `status = 'confirmed'` and `start_at > now()`, ordered by `start_at`: `id, player_id, club_id, start_at, end_at, club_name, club_timezone, court_name, court_sport, game_id` (`game_id`: the live, non-cancelled game on that booking, or null) | `usePostBookings` (`postGame.ts:97`) |
| `my_booking_payment` | `p_booking uuid` | 0 or 1 row: `id, booking_id, profile_id, status, total_usd, kind, provider`. Own booking's payment only (`profile_id` = the caller) | `usePayment` (`bookings.ts:105`) |
| `my_bookings_money` | `p_ids uuid[]` (at most 200) | one row per **own** booking among `p_ids`: `id, player_id, price_usd, fee_usd, cancel_cutoff_hours, payment_kind, payment_status` (both `null` when there is no payment). Others' ids are silently absent | `useCourtTerms` (`bookings.ts:173,177`) |
| `my_booking_by_token` | `p_token uuid` | 0 or 1 row: `id, player_id, status`. Own only | `findByToken` (`reserve.ts:130`), so the static guard can forbid every direct `bookings` read |
| `my_booking_money` | `p_booking uuid` | **unchanged** (0114) | — |
| `cancel_booking` | `p_booking uuid, p_club_caused boolean default false` | **Signature unchanged.** Until `0126_m1_restrict`: as today. **From 0126: owner-only.** Another's booking → `not_found` for everyone, staff and admins included; `p_club_caused = true` → `forbidden`. The app keeps calling it with `false` for the player's own booking | — |

Staff and admin functions (`club_cancel_booking`, `desk_*`, `admin_booking_summary`) are **website-only**. The app must
not call them.

**Revision 2 (7 Dec, Aux's request of 6 Dec 20:57; Paul §7):** the owner columns above (`player_id`, `profile_id`,
`booking_id`, `court_id`) and `game_id` are added. **Every column is returned on every row**; the app refuses a row whose
owner is not the signed-in account. Old shape (#294 `e04b3d93`) → new shape: additions only, no column renamed or removed.

**Anonymous callers:** every `my_*` raises `not_authenticated`.

## 2. Booking confirmation (migration `0123`)

- **Notice:** one `notifications` row per booking, ever.
  - `kind = 'booking_confirmed'`; `booking_id` set; `match_id` null; `actor_id` null; `rev = 1`.
  - `body`: the in-app text, with court, day, time, club, amount, currency and payment status.
- **When:** at the commit of the booking's confirmation (desk booking, pay-at-the-club hold, or an online or demo
  payment confirming a hold). Recovery may deliver it later, at the player's next count read or within about
  17 minutes.
- **Read:** like any booking notice. The booking screen marks it by `booking_id` (§4 `read_via = 'app-booking'`).
- **No app change is required**; OTA 2 already routes it to `/booking/[id]`.

## 3. Push devices and preferences (migration `0124`)

| Function | Arguments | Returns | Notes |
|---|---|---|---|
| `register_push_device` | `p_installation uuid, p_token text, p_platform text` (`'ios'` or `'android'`), `p_build text` (≤ 40 chars), **`p_rotate boolean default false`**, **`p_current_secret text default null`** (revision 2, 7 Dec) | `jsonb {device_secret: text or null, badge: int, g: bigint}` (`device_secret` is JSON `null` on a heartbeat, never absent) | Signed in. **Bind** when the installation is new, or bound to the caller under another auth session, or `p_rotate` is true: issues a **new** `device_secret` (64 hex characters) and replaces the stored hash. **Heartbeat** when it is the same account and the same session and `p_rotate` is false: `device_secret` is `null`. The app stores a returned secret in SecureStore, replacing the previous one. `badge` and `g` re-base the icon. **Another account's binding** is taken over only with proof: `p_current_secret` equal to that binding's secret, or that binding's lease ended (30 days), or its auth session no longer exists. Otherwise the refusal **`installation_bound`**: send the stored pending forget first, or pass the secret the phone holds. `p_rotate = true` whenever the phone has no stored secret or its last register got no answer |
| `forget_push_device` | `p_installation uuid, p_device_secret text` | `text`: `'forgotten'` or `'stale'` | Callable **without a session** (`anon`). Deletes only where the installation and the secret's hash both match. `'stale'` means nothing matched: discard the pending forget, never retry it |
| `push_preferences` | — | **one JSON object** (not a list, through PostgREST): `{messages, games, bookings}` (booleans; default `true`) | Signed in |
| `set_push_preferences` | `p_messages boolean, p_games boolean, p_bookings boolean` | the same object | Push only; in-app notices are never filtered. Null arguments: `bad_input` |

`p_token` is the Expo push token (`ExponentPushToken[…]`, ≤ 200 characters). Otherwise `bad_input`.

## 4. Read marking (0124 replaces the 0121 function; old callers keep working)

`mark_notices_read_v(p_items jsonb, p_read_via text default null)` → `jsonb {marked: int, stale: uuid[], unknown: uuid[]}`
(unchanged shape).
- `p_items`: `[{"id": uuid, "rev": int}]`, at most 200.
- `p_read_via`: one of `app-game`, `app-booking`, `app-activity`, `web-game`, `web-bell`, or `null`. Anything else:
  `bad_items`. It is stored only in the closed provenance table (§2.1 of the plan); clients never read it back.
- OTA 1, OTA 2 and the 0.7.0 builds call it with `p_items` only: still valid.

`unread_notice_counts()` → `{notices, messages}`: **unchanged** (0121).

## 5. Push payloads (the `data` object; sender → app)

| `t` | Shape | Meaning |
|---|---|---|
| `"n"` | `{v:1, t:"n", id, r, k, b?, m?, p, g}` | notice `id` at rev `r`, kind `k`; `b` booking id or `m` game id; `p` the recipient profile id; `g` the badge generation |
| `"c"` | `{v:1, t:"c", m, s, p, g}` | conversation of game `m`, up to message seq `s` |
| `"r"` | `{v:1, t:"r", p, g, badge, clear:[{n, r} or {c, s}]}` | badge sync; TTL 0; `clear` at most 50 items; apply `badge` only if `g` is newer; **always** apply `clear` (version-checked, R1) |

- Alerts carry `collapseId` and, on Android, `tag` = `n:<id>` or `c:<match>`.
- Titles and bodies are only the four D10 texts.
- `v` other than 1: the app ignores the payload (and still opens nothing).

## 6. Versioning

- The app detects a missing function as today (`isMissingFunction`) and keeps the old path only where §1 says the old
  path is still safe: **never for M1 reads after 0126**.
- 0.8.0 builds ship only after 0125 is on the target environment (stage-compat gate).
