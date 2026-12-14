# MatchSlot 0.9.0 — independent technical review package (Main, 14 Dec)

**Reviewed revision:** release candidate **#484 `rc/090-rc1` `3e72d1157072b0fd251ca07d3471e0d843b398cc`** (tree `aba813e4`).
Proposed follow-up **#485** `qual/090-backup-gate` `dcc02b25` (0136 requires a verified backup; two test-harness fixes): review its diff with the candidate. All links below point at the candidate commit. Base for line links: `https://github.com/paulsaad/courtbook/blob/3e72d115/`.

**Product specification:** *Court booking app — product spec v0.1* (Paul, 9 Nov 2026, project knowledge), as amended by
recorded decisions: at-desk payment for the pilot (13 Nov, roadmap v2 §4.1), native apps and push in scope (0.8.0/0.9.0
decisions), club roles reception/manager/owner (draft 0140, 9 Dec), online payment, push and photo uploads **off** for 0.9.0.

**How to read this:** each row names the code that enforces the property. Test evidence is listed separately (§14) and
is never a substitute for reading the code.

## 1. Inputs and mapping

| Input | Exact identity |
|---|---|
| Staging website today | `int/pilot-26nov-staging` `e7209cba` |
| Backend (reviewed) | #467 `852f69d3`; 14 drafts `supabase/drafts` tree `8e2f2d37`; applied `supabase/migrations` tree `c986c569` (0001–0135, blob digest `9d690edf56c022ce`) |
| Website + tooling | #481 `34510ed9` (src `789fb9a2`), corrections in #479, #480 |
| App | #483 `81c34c16`, app code `9a55ea86`, `mobile/` tree `66c156fa` |
| Manifest | [`docs/club/090/backend-manifest-090.json`](https://github.com/paulsaad/courtbook/blob/3e72d115/docs/club/090/backend-manifest-090.json) — 14 rows: draft → migration → sha256, in apply order |
| Schema fingerprint | `ae0d9b0491245be5e59a8613edd449c6` (method [`supabase/tools/attest/schema_fingerprint.sql`](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/tools/attest/schema_fingerprint.sql)) |

**Final migration mapping** (draft → numbered): 0140→0136 club roles · 0141→0137 money · 0142→0138 portal reads ·
0143→0139 desk · 0150→0140 first owner · 0145→0141 booking notes · 0146→0142 late arrival · 0147→0143 staff close ·
0148→0144 shorten · 0149→0145 reschedule proposals · 0151→0146 customers · 0152→0147 desk history · 0153→0148 onboarding ·
**0144→0149 internal helper grants, last.** "0144" alone is ambiguous: draft 0144 is the grants; final 0144 is shorten.

## 2. Booking overlap prevention

| What | Where |
|---|---|
| Exclusion constraint: one active booking per court and time | [`0012_payments.sql:54`](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0012_payments.sql#L54) `no_double_booking_court` (gist, `court_id =`, `period &&`, status confirmed/pending) |
| No booking over a closure, no closure over a booking (court row locked first) | [`reject_booking_over_block` 0090:23](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0090_late_confirmation_of_expired_hold.sql#L23), [`reject_block_over_booking` 0013:35](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0013_hold_ux.sql#L35), [`no_overlapping_blocks` 0076:55](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0076_staff_block.sql#L55) |
| Lock order (courts in id order, then booking) | [`lock_courts` 0014:7](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0014_lock_order.sql#L7), [`expire_stale_holds` 0134:52](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0134_lock_order_fixes.sql#L52) |

## 3. Quote and price acceptance

| What | Where |
|---|---|
| Player books only at the server's quote (refused `price_changed` with the real quote) | [`reserve_quoted` 0133:279](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0133_legacy_booking_expand.sql#L279), [`quote_prices` 0129:257](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0129_availability_api.sql#L257) |
| Desk moves at the shown price, against what the desk saw | [`move_booking_priced` 0099:84](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0099_staff_moves_check_what_desk_saw.sql#L84), [`quote_move` 0091:55](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0091_walk_in_price_follows_move.sql#L55) |

## 4. Reservation idempotency

| What | Where |
|---|---|
| Player reservation token (`client_token`): a retry answers the same booking | [`0133:310`](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0133_legacy_booking_expand.sql#L310) |
| Desk walk-in request ids and the outcome lookup | [`staff_book_req` 0128:39](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0128_staff_book_requests.sql#L39), [`desk_request_outcome` 0128:74](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0128_staff_book_requests.sql#L74) |
| Request ids on money, notes, shortening | [`club_ledger.request_id` 0141:82](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0141_club_money.sql#L82); `add_booking_note` [0145:41](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0145_booking_notes.sql#L41); `shorten_booking` [0148:36](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0148_shorten_booking.sql#L36) |

## 5. Financial recording and corrections (WS3)

| Property | Function, constraint, transaction boundary |
|---|---|
| A payment is recorded once, against the amount and ledger version the desk saw | [`record_reception_payment` 0141:221](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0141_club_money.sql#L221): booking row `FOR UPDATE`; `p_seen_outstanding_cents` and `p_seen_ledger_rev` must match or `payment_changed_elsewhere`; `request_id` replays |
| Corrections never delete history | [`void_reception_payment` 0141:268](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0141_club_money.sql#L268) inserts a **negative** `void` row linked by `voids_id`; own entry, 24 h, drawer open, never below what was refunded |
| Owner refunds, waivers, adjustments | [`owner_money_entry` 0141:325](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0141_club_money.sql#L325), rank 3 |
| What is owed per booking (one formula) | [`booking_money` 0141:110](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0141_club_money.sql#L110); a late cancellation owes per the decision stored at cancellation (`cancel_owes`) |
| Day report and the money window | [`club_period_report` 0141:493](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0141_club_money.sql#L493) (owed = completed bookings only), [`club_money_day` 0142:316](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0142_club_portal_reads.sql#L316), [`club_money_day_visible` 0141:174](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0141_club_money.sql#L174) |
| **Shortening cannot create an inconsistent price, destroy history or refund** | [`shorten_booking` 0148:36](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0148_shorten_booking.sql#L36), one transaction: court row then booking row `FOR UPDATE`; refuses if times differ from `p_seen_*` (`booking_changed_elsewhere`), if the server's price for the new length differs from `p_expected_price` (`price_changed`), and if collected money exceeds the new price (`collected_exceeds_new_price`, no automatic refund); then one `UPDATE` of times and price and one `booking_changes` audit row (old/new times, prices, money before/after, who, request). No ledger row is written or removed |
| **Accepting a proposal never releases the original unless the replacement succeeds** | [`accept_reschedule` 0149:131](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0149_reschedule_proposals.sql#L131): `lock_courts(seen, proposed)`, booking `FOR UPDATE`, proposal `FOR UPDATE`; expiry, status, seen times and price checked; the move is **one `UPDATE` of the same booking row** inside `BEGIN … EXCEPTION WHEN exclusion_violation → slot_taken / WHEN raise_exception → reason` — the sub-transaction rolls back and the original row is untouched; only then is the proposal marked accepted |
| End-of-day staff close (read only, reconciles with the day report) | [`club_staff_close` 0147:11](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0147_staff_close.sql#L11) |

## 6. Court closure and reopening

| What | Where |
|---|---|
| Close: rank ≥ 1, the court locked, no closure over a booking | [`staff_block` 0076:39](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0076_staff_block.sql#L39) (rank via `club_can`, 0140) |
| Reopen: a delete under the row rules (rank ≥ 1; read rule rank ≥ 1 is the second lock) | ["blocks: staff delete" 0077:21](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0077_blocks_through_functions.sql#L21), policy expression `club_rank_may_change(club_id, 1)` [0140:145](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0140_club_roles.sql#L145) |
| Weekly closures: rank ≥ 2 | [`staff_block_series` 0143:307](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0143_club_desk.sql#L307), [`staff_end_block_series` 0143:368](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0143_club_desk.sql#L368) |
| A refused removal is never reported as success | website: `removeBlock` / `blockGoneForMember` in [`DayCalendar.tsx`](https://github.com/paulsaad/courtbook/blob/3e72d115/src/app/staff/%5Bslug%5D/DayCalendar.tsx) (delete … returning; `my_clubs` re-read); app: `reopenCourt` in [`mobile/lib/desk/source.ts`](https://github.com/paulsaad/courtbook/blob/3e72d115/mobile/lib/desk/source.ts) |

## 7. Staff authorization and revocation

| What | Where |
|---|---|
| Rank of the caller at the club, checked inside every function | [`club_rank` 0140:76](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0140_club_roles.sql#L76), [`require_club_rank` 0140:158](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0140_club_roles.sql#L158) |
| Invitations, role changes, removal | [`create_club_invitation` 0140:263](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0140_club_roles.sql#L263), [`club_set_role` 0140:205](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0140_club_roles.sql#L205), [`club_remove_member` 0140:224](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0140_club_roles.sql#L224) |
| Which clubs a signed-in person may open (read afresh by both clients) | [`my_clubs` 0153:652](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0153_club_onboarding.sql#L652) |
| Team screen = these rules | [`src/lib/club/responsibilities.ts`](https://github.com/paulsaad/courtbook/blob/3e72d115/src/lib/club/responsibilities.ts) (each row names its rule) |

## 8. Coach visibility and moderation

Policies [`0020_coaches.sql:39`](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0020_coaches.sql#L39) and
[`0022_coach_privacy.sql`](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0022_coach_privacy.sql);
club decision [`decide_coach_club` 0022:65](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0022_coach_privacy.sql#L65);
platform block [`admin_block_coach` 0153:608](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0153_club_onboarding.sql#L608) (C-1–C-3, approved 13 Dec).

## 9. RLS policies and function grants

Final hardening [`supabase/drafts/0144_internal_helper_grants.sql`](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0144_internal_helper_grants.sql):
18 internal helpers lose EXECUTE for public/anon/authenticated; it **refuses to run** unless every reviewed client
function exists (applied out of order it stops: rehearsed, §14). Migration-only columns guarded:
[`clubs_onboarding_columns_guard` 0153:47](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/drafts/0153_club_onboarding.sql#L47) (no signed-in caller, admin included, can change `is_demo` or the fixture marks).

## 10. Production exclusion of test mechanisms (WS8)

**Lost-response faults (app).** Accepted at `2881a8ee` (13 Dec).

| File | blob | sha256 |
|---|---|---|
| `mobile/lib/testFaults.ts` | `c42ac1d7` | `ff5f297c2a1229a5…` |
| `mobile/lib/pendingReservation.ts` | `e9f8fa34` | `072a3a898ee098ec…` |
| `mobile/lib/testBuild.ts` | `ad42c4db` | `a9d92766f16c8cea…` |
| `mobile/lib/appIdentity.ts` | `c4cc01a9` | `436248220aecbabd…` |

Same at `5037e369`, `a1517d3d`, `81c34c16` and the candidate `3e72d115`.
- **Registration:** imported only by `app/(tabs)/profile.tsx` (the switch, inside `TEST_BUILD` and `faultsAvailable()`), `app/_layout.tsx` and `components/TestFaultBanner.tsx` (a strip while a fault is on), and `lib/pendingReservation.ts` (the reservation write and the token lookup are the only wrapped calls). Since `2881a8ee` those surroundings changed only in style (`profile.tsx`) and one line of `PendingReservation.tsx`, no logic.
- **Authorization:** available only when the **native bundle id** is the staging app (`installedVariant === "staging"`), which an over-the-air update cannot change; `setFault` refuses otherwise; even then a fault acts only for a dfx-090 fixture account (`df09…`, `@courtbook.test`) at a club whose `fixture_generation` starts with `dfx-090-`, both read fresh. That column can be set by **no signed-in caller** (guard above); a club owner's direct update changes 0 rows.
- **Production bundle:** the module is in every bundle but inert (no native staging id, no fixture data on live). `mobile/scripts/check-release-excludes.sh` (Mobile checks CI) proves the diagnostics/sample markers are absent from a release export.
- **Verification scripts:** [`verify-lost-response-files.sh`](https://github.com/paulsaad/courtbook/blob/3e72d115/docs/release/ws7/verify-lost-response-files.sh) (exactly four files; blob and sha256; self-test 10/10) and [`verify-lost-response-context.sh`](https://github.com/paulsaad/courtbook/blob/3e72d115/docs/release/ws7/verify-lost-response-context.sh) (importer set and gating statements word for word; 6 planted defects caught: new importer, availability widened, switch outside `TEST_BUILD`, test-build rule widened, a workflow mentioning faults, fixture-club test removed).
- **Server side (website):** no fault mechanism exists in `src/`; the reservation token makes a real lost answer safe ([`docs/release/ws7/server_idempotency.sh`](https://github.com/paulsaad/courtbook/blob/3e72d115/docs/release/ws7/server_idempotency.sh)).

Other test-only code: the desk sample club and emulator data are excluded from release bundles (same script).

## 11. Disabled feature switches

| Feature | Off by | Where |
|---|---|---|
| Push | route inert unless `PUSH_ENABLED=1` and credentials; no schedule in `vercel.json` (#468 not included) | [`src/app/api/internal/push/send/route.ts:23`](https://github.com/paulsaad/courtbook/blob/3e72d115/src/app/api/internal/push/send/route.ts#L23); app: `EXPO_PUBLIC_PUSH` never set by a build profile (`expected-delta.sh`, `release-verify.sh`) |
| Profile-photo uploads | server setting `photo_uploads_paused` | [`0117_photo_screening.sql:181`](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0117_photo_screening.sql#L181); app switch `EXPO_PUBLIC_PHOTO_UPLOADS` unset |
| Online payment | clubs at desk; fee-online requires enforcement | [`clubs_fee_online_needs_enforcement` 0133:361](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/migrations/0133_legacy_booking_expand.sql#L361); app `EXPO_PUBLIC_FEE_PAYMENTS` unset |

## 12. Release and promotion tooling

| Step | Tool |
|---|---|
| Promote drafts to 0136–0149 | [`supabase/tools/promotion/promote_090.sh`](https://github.com/paulsaad/courtbook/blob/3e72d115/supabase/tools/promotion/promote_090.sh) `promote` / `verify` (14 files byte-identical, 0136–0149 contiguous, 0149 last, **0001–0135 unchanged**, no own BEGIN/COMMIT, 28 checks generated) |
| Apply on staging, one number per run | [`.github/workflows/staging-db.yml`](https://github.com/paulsaad/courtbook/blob/3e72d115/.github/workflows/staging-db.yml) (own phrase per number; file = manifest sha256 **and** = the reviewed `expected_sha`; previous number applied; preflight/postcheck from [`supabase/live/c090_*`](https://github.com/paulsaad/courtbook/tree/3e72d115/supabase/live)) |
| App identity and delta | Aux: [`scripts/release/release-verify.sh`](https://github.com/paulsaad/courtbook/blob/3e72d115/scripts/release/release-verify.sh), [`expected-delta.sh`](https://github.com/paulsaad/courtbook/blob/3e72d115/scripts/release/expected-delta.sh), [`post-freeze-check.sh`](https://github.com/paulsaad/courtbook/blob/3e72d115/scripts/release/post-freeze-check.sh), [`mobile/scripts/release/number-stage.mjs`](https://github.com/paulsaad/courtbook/blob/3e72d115/mobile/scripts/release/number-stage.mjs); contract [`docs/release/090/release-contract-090.json`](https://github.com/paulsaad/courtbook/blob/3e72d115/docs/release/090/release-contract-090.json) |

## 13. Pull requests

#467 backend · #479 website reception and corrections · #480 qualification tooling · #481 Main's integrated tree ·
#483 app (Aux) · **#484 the candidate** · #466 B2 proposal (not in the candidate) · #468 push schedule (not in the candidate).

## 14. Test evidence (supporting only)

On `3e72d115`, final stage (draft 0144 last, schema `ae0d9b04`): see the run record on #484 and the final report —
club090 suites, planted-defect controls, harness gates (7 variants), core with `EXPECT_FINGERPRINT`, browser journeys
with controls, unit tests. Each suite's log records the database stage it ran on.
