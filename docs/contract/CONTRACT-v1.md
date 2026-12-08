# MatchSlot server ↔ native contract, v1 (7 Dec 2026)

**Version:** `v1`. Changes are additive: new calls, new optional arguments and new answer fields. A removal or a changed meaning needs `v2`, plus a release where both work.

**Scope:** the calls the native app (Aux) makes, or will make, against the database (PostgREST `/rest/v1/rpc/<name>`) and the website (`/api/...`).

**Baseline:** 0.8.0 candidate 2 (`cand/080-2`, #326: 0122–0127).
- Calls marked **PROPOSED** exist only on draft branches: 0128 (#325), 0129 (`feat/availability-api`). Their absence answers `PGRST202`, and the app falls back as stated.

**Fixtures:** `docs/contract/fixtures/*.json`.
- These are real answers from a local database: synthetic data, candidate 2 + 0128 + 0129. Regenerate them with `fixtures/make.sh`.
- Ids and times change on every run; shapes and codes do not.
- **Use them in local tests now; no staging is needed.** Aux's harness (`mobile/e2e/db`) can also run on candidate 2 directly: 28/28 checks on 7 Dec.

## Conventions (all calls)

- **Auth.**
  - `anon`: the publishable key only.
  - `user`: the player's own Supabase access token.
  - `server`: the service role (never in the app).
  - **Signing out never needs the server**, except `forget_push_device`.
- **Errors.**
  - Database calls answer HTTP 400 with `{ "code": "P0001", "message": "<reason>" }`. **Branch on `message`, never on text shown to people**. Example: `fixtures/error_slot_taken.json`.
  - `PGRST202` means the call does not exist in this deployment (an older stage).
  - Website routes answer `{ "error": "<reason>" }` with the HTTP status shown.
- **Time.** Every `timestamptz` is ISO-8601 with an offset. Clubs are displayed in their `timezone` (`Asia/Beirut`).
- **Money.** `numeric`, in USD with 2 decimals, for display only. **The app never sends a price**; the server quotes and checks.
- **Privacy.** No call returns another player's booking, payment, phone or e-mail.
  - Staff calls are not in this contract (the desk is web-only).
  - An id that is not yours answers the same as a missing one (`not_found`, `null` or empty).

## 1. Court discovery

| | |
|---|---|
| Call | `club_discovery(p_sport?, p_governorate?, p_district?, p_query?)` (existing) |
| Auth | anon / user |
| Answer | rows: `club_id, name, slug, town, district, governorate, district_code, governorate_code, sports[], price_from, next_free_at, next_free_court, next_free_court_id, cover_url, location_url, open_time, close_time, is_demo` (`fixtures/club_discovery.json`) |
| Errors | none |
| Privacy | club facts only. Demo clubs are hidden from visitors |
| Courts list for a day | **PROPOSED (revised 7 Dec, §5)** read the list as ONE listing: `club_day_order(p_date, p_sport?, p_governorate?, p_district?, p_query?)` → `{ids uuid[], total, as_of}` (every club the list shows, in its order, ids only), then pages of up to 100 ids with `club_day_summary_for(p_date, p_sport, p_governorate, p_district, p_query, p_ids)`: one row per club, in the order of `p_ids`, with `free_starts, courts_free, first_free_at, longest_free_minutes, first_starts` (**the first three** distinct start times) `, start_times` (how many distinct times); `total_clubs` is null (use `total`). A club renamed or moved while the list is read keeps its place; one unpublished (or no longer matching the filters) is simply absent from its page; one published or added later is in the next listing (a refresh). Nothing is skipped or repeated within a listing (#339 B4f–B4k; keyset paging cannot promise that: B4h). Clubs with no free time are listed with `start_times` 0: show "No free times this day". `bad_ids`: more than 100 ids or none. The older `club_day_summary(…, p_limit, p_offset, p_after)` stays (same rows, `first_starts` now also three) for builds that use it. The club's courts at a time and its other times: `club_slots` on a tap. Fallback: `club_day_slots` |

## 2. Slot availability

| | |
|---|---|
| Call | **PROPOSED** `club_slots(p_club, p_date, p_sport?)` → `court_id, start_at, free_minutes` (`fixtures/club_slots.json`). Existing: `club_day_slots(p_date, …)` (all clubs; `fixtures/club_day_slots.json`), `next_free_slot(p_club, p_sport?)` |
| Auth | anon / user |
| Errors | `club_not_found` (unknown, inactive, or a hidden demo club); outside the booking window → no rows |
| Meaning | `free_minutes` = the longest booking possible from that start (grid steps, capped at the club's maximum). Shown free is **not** a promise: the hold re-checks |
| Migration | 0129 (proposed) |

## 3. Pricing

| | |
|---|---|
| Call | `quote_price(p_court, p_start, p_end)` → number (`fixtures/quote_price.json`). **PROPOSED** `quote_prices(p_items: [{court, start, end}], max 400)` → rows `court_id, start_at, end_at, price, error` (`fixtures/quote_prices.json`) |
| Auth | anon / user |
| Errors | `bad_range`, `club_not_found`, `court_not_found`, `no_price_rule`, `too_long`. In the batch, a bad item gets its own error (`bad_item` when unparsable), and the others are priced. `bad_items` / `too_many_items` refuse the whole batch |
| Rule | every batch item **is** `quote_price`, so there is one price rule. The hold re-quotes; the app never sends a price |

## 4. Booking creation and holds

| | |
|---|---|
| Online club | `hold_slot(p_club, p_court, p_start, p_end, p_token)` → `booking_id, payment_id, amount_usd, fee_usd, total_usd, hold_expires_at, already` (`fixtures/hold_slot.json`, `hold_slot_replay.json`) |
| Pay at the club | `book_at_desk(p_court, p_start, p_end, p_token)` → `booking_id, price_usd, already` |
| Auth | user |
| Idempotency | **`p_token` is one UUID per tap.** A retry with the same token returns the same booking with `already: true` (no second booking). After a lost answer: `my_booking_by_token(p_token)` → `id, player_id, status` (`fixtures/my_booking_by_token.json`). A token reused with other details gives `token_reused` |
| Errors | `slot_taken`, `slot_in_past`, `bad_duration`, `bad_range`, `beyond_booking_window`, `too_many_upcoming`, `hold_conflict`, `token_required`, `token_reused`, `wrong_payment_mode`, `payments_not_configured`, `club_not_found`, `court_not_found`, `account_closed`, `not_authenticated` |
| Safety | the database's exclusion constraint decides; a stale availability answer can only cause `slot_taken` |
| Booking | `my_booking(p_booking)` (`fixtures/my_booking.json`). From 0127 (P-323), `club_cancel_cutoff_hours` is the cutoff **that will be enforced for this booking**: the smaller of the one recorded at booking and the club's current one. Show this value, not `clubs.cancel_cutoff_hours`, on booking pages. `my_bookings_money(p_ids[])` (`fixtures/my_bookings_money.json`) is the same |

## 5. Payment initiation (booking fee; off unless `NATIVE_PAYMENTS=1`)

| | |
|---|---|
| Call | `POST /api/native/pay/start` with `{ paymentId, requestKey }` and `Authorization: Bearer <access token>` |
| Idempotency | `requestKey`: one UUID per attempt, reused on retry |
| Answers | 200 `{ redirect: <provider page> }` (open the page), or `{ attempt, outcome }` (already settled), or `{ attempt, state }` (this tap is over). Errors: 400 `bad_request`, 401 `not_authenticated`, 404 `not_found`, 409 `payment_in_progress` / `wrong_payment_mode`, 502 `gateway_error` / `payment_uncertain`, 503 `payments_not_configured` / `payment_status_unavailable` |
| Database | `start_payment_attempt(p_payment, p_request)` (user); errors `attempt_in_progress`, `attempts_exhausted`, `hold_expired`, `not_payable`, `token_required`, `wrong_payment_mode`, `account_closed` |
| Today | demo clubs simulated, no real provider (Whish not connected) |

## 6. Payment status

| | |
|---|---|
| Call | `POST /api/native/pay/status` `{ paymentId }` (Bearer), or `my_booking_payment(p_booking)` → `id, booking_id, profile_id, status, total_usd, kind, provider` (`fixtures/my_booking_payment.json`) |
| Rule | the provider's return page proves nothing; only the status call does. `status`: `pending`, `paid`, `expired`, `refund_due`, `refunded`, `failed` |
| Privacy | someone else's payment → `null` |

## 7. Booking cancellation

| | |
|---|---|
| Call | `cancel_booking(p_booking)` (user; the player's own booking only) |
| Errors | `not_found` (also another player's booking: no disclosure), `not_confirmed`, `booking_started`, `forbidden` (`p_club_caused` is staff-only) |
| Money | the server settles. Before the enforced cutoff → owed back; a fee-only payment keeps the fee on a player's own cancellation. The answer carries no money: re-read `my_booking_payment` |
| Notices | your own cancellation creates no notice to yourself; a club cancellation does (`booking_cancelled`) |

## 8. Notifications

| | |
|---|---|
| Counts | `unread_notice_counts()` → `{ notices, messages }` (`fixtures/unread_notice_counts.json`). This call also delivers your queued notices and recovers your owed booking confirmation (0123) |
| List | the `notifications` table, read through RLS (your own rows only): `id, kind, rev, body, booking_id, match_id, created_at, read_at` |
| Kinds | `booking_confirmed`, `booking_cancelled`, `booking_changed`, the game kinds, … (CONTRACT.md §3a) |

## 9. Read acknowledgements

| | |
|---|---|
| Call | `mark_notices_read_v(p_items: [{id, rev}], p_read_via?)`, at most 200 → `{ marked, stale: [ids], unknown: [ids] }` (`fixtures/mark_notices_read_v.json`) |
| `p_read_via` | `app-game`, `app-booking` or `app-activity` (app); `web-game` or `web-bell` (website) |
| Rule | mark only what the person has seen (`rev` must match). `stale` means it changed since; re-read and show it |
| Errors | `bad_items`, `not_authenticated` |

## 10. Push-token registration (0124)

| | |
|---|---|
| Calls | `register_push_device(p_installation, p_token, p_platform, p_build, p_rotate?, p_current_secret?)` → `{ g, badge, device_secret }` (`fixtures/register_push_device.json`); `forget_push_device(p_installation, p_device_secret)` (**anon**: works signed out) → `forgotten` / `stale`; `push_preferences()` and `set_push_preferences(p_messages, p_games, p_bookings)` (`fixtures/push_preferences.json`) |
| Rules | the first bind (`p_rotate: true`) returns a 64-hex `device_secret`. Keep it on the device; heartbeats prove it. Another account without proof gets `installation_bound` |
| Errors | `bad_input` (token format `ExponentPushToken[…]`, platform `ios` / `android`), `installation_bound`, `forbidden` (account closing), `not_authenticated` |
| Delivery | push sending is **off** (not authorized) |

## 11. Profile photos

See `docs/profile-photo/API-CONTRACT.md` (unchanged). `POST/DELETE /api/player-photo` with Bearer; `GET /api/player-photo/<id>?v=`. Uploads are **paused** (`uploads_paused`).

## 12. Account deletion

| | |
|---|---|
| Call | `request_account_deletion(p_via='app')` → jsonb with status; `cancel_account_deletion()`; website `POST /api/account/close` (same-site, `{confirm: true}`) |
| Errors | `staff_role`, `admin_role` (club staff and admins are refused; the account must leave the club first), `invalid_via`, `not_authenticated` |
| Apple | `POST /api/account/apple-token`, `/api/account/apple-delete/intent`, `/api/account/apple-delete` (Bearer) |

## 13. Sports catalogue

| | |
|---|---|
| Read | the `sports` table (anon): `code, name_en, active` (`fixtures/sports.json`). Display alphabetically by `name_en`; offer only `active` ones for new choices |
| Rules | `code` never changes. An unknown code from an older app is refused (`unknown_sport`); an inactive one gets `sport_inactive`. **A new sport needs no app rebuild** if the app reads names from this table (fallback: show `code`) |

## 14. Matchmaking

| | |
|---|---|
| Calls | `open_matches(p_sport?, p_fit?, p_from?, p_to?, p_governorate?, p_district?, p_limit=50)` (`fixtures/open_matches.json`); `match_detail(p_match)` (`fixtures/match_detail.json`); `post_match(…, p_token)`; `join_match(p_match)` → `accepted` / `requested` (`fixtures/join_match.json`); `leave_match(p_match)`; `decide_join(p_match, p_profile, p_accept)` (organiser) |
| Idempotency | `post_match` takes `p_token` (one UUID per post) |
| Errors | `match_full`, `match_closed`, `join_declined`, `organizer_cannot_join`, `too_many_requests`, `match_started`, `not_found`, `booking_not_found`, `booking_already_posted`, `sport_mismatch`, `bad_level_range`, `bad_players_needed`, `too_many_games`, `too_far_ahead`, `note_too_long`, `bad_join_mode` |

## 15. Coach discovery

| | |
|---|---|
| Calls | `coaches_directory(p_governorate?, p_district?)` (user) (`fixtures/coaches_directory.json`); `coach_availability(p_coach, p_club, p_from, p_days)` |
| Privacy | a coach's WhatsApp is shown because coaches publish it for players to contact them |

## Migration dependencies

| Call | Needs |
|---|---|
| `unread_notice_counts` recovery, `booking_confirmed` | 0123 |
| push calls | 0124 |
| `my_booking*` owner-only answers | 0125/0126 (M1) |
| `club_cancel_cutoff_hours` = the enforced rule | 0127 (P-323, optional) |
| desk request ids | 0128 (proposed, website only) |
| `club_slots`, `club_day_summary`, `club_day_order`, `club_day_summary_for`, `quote_prices` | 0129 (proposed) |
