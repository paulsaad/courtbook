# Live database steps after 0112: what is ready, what blocks, and what Paul decides (Main, 9 Dec; WS10)

Status: preparation only. Nothing here is applied, and `live-db.yml` is **not** changed. Live is at **0093**
(`.github/tests/website-stage-compat/deployed-stages.txt`). Its workflow lists the reviewed steps
`launch1 … 0093, 0099, 0100, 0101, 0102, 0103, 0104, 0111, 0112`. By its own header, the payment migrations "are not a
step and never will be one here".

## 1. Finding L-1: 0.8.0 cannot reach live as the workflow stands

`supabase/tests/live/live_path.sh` builds a scratch database exactly along the live path (0001–0104, 0111, 0112, with
no payment migrations) and tries every later migration in order:

| Migration | Result on the live path | Missing |
|---|---|---|
| 0115 booking notices | **blocked** | `platform_fault_cancellations` (0114) |
| 0118 refund backlog | **blocked** | `fee_charges` (0105) |
| 0130 price acceptance | **blocked** | `payments.kind` (0105) |
| 0132 payment state | **blocked** | `payment_attempts` (0105) |
| everything else 0116–0135 | applies | — |

0.8.0's B group (0130, 0132, the legacy doors) and the confirmations (0115 → 0123) need the payment schema. This holds
even for **pay-at-club only**: no money moves, but the tables, columns and functions must exist.

**Decision L1 (Paul):**
- **(a)** Allow 0105–0110 and 0114 on live as their own separately authorized steps, with their own live phrases. They
  stay inert: no real club on `fee_online`, the 0133 trigger refuses it while the legacy door is open, no provider
  credentials, `NATIVE_PAYMENTS` off.
- **(b)** Keep live at 0.7.x, and treat 0.8.0 as staging-only until payments are approved.

**Recommendation:** (a). It has no commercial effect and keeps one schema across environments. The workflow header's
"never" was written when those files carried live money semantics; it should be changed only by an explicit decision,
not silently.

## 2. Per-migration plan (live)

Every step has these properties:
- one file;
- the exact sha256 below, which the reviewed step must match;
- its own live phrase, distinct from the staging phrase, so a staging approval never applies anything here;
- its own **live** preflight and postcheck. The staging ones read `staging_meta.applied`, which live does not have;
  live proves its order from the schema (the previous step's postcheck plus this step's preflight).

All of it runs inside the existing guards, each already tested:
- branch `main` only;
- `confirm_ref`;
- a verified backup under 12 hours old;
- `LIVE_DB_URL` only in the protected environment;
- verified TLS;
- all-or-nothing;
- an interrupted or lost commit is settled by `txid_status`;
- a failed postcheck is reported as applied, never undone automatically.

The next table gives what each step depends on.
- **Website** is the website that must be serving before the step is applied.
- **Native** is what the store app sees.

| Step | File (sha256, first 16) | After | Website | Native |
|---|---|---|---|---|
| 0105 | `0105_fee_online_payments.sql` (42020d26f69cdd81) | 0112 | any (inert) | any |
| 0106 | `0106_payment_reconciliation.sql` (c62708a948120fc7) | 0105 | any | any |
| 0107 | `0107_service_fee_whole_cents.sql` (5746b6c7c6826dfc) | 0106 | any | any |
| 0108 | `0108_closed_account_fee_payments.sql` (f3d494f4f00da36e) | 0107 | any | any |
| 0109 | `0109_m12_late_charges_release_actor.sql` (f8ce46e7aa421811) | 0108 | any | any |
| 0110 | `0110_m12_court_price_never_online.sql` (4617f29b2c51b40b) | 0109 | any | any |
| 0114 | `0114_m12_platform_fault_and_owed_back.sql` (d1659aa42e061fbc) | 0110, 0112 | any | any |
| 0115–0122 | `0115_booking_notices.sql` (450e6800c6839797), `0116_coach_reports.sql` (90637788fadf1cb0), `0117_photo_screening.sql` (7cc119c577098aae), `0118_payment_refund_backlog.sql` (cb95e01deaae4584), `0119_notice_delivery_retry.sql` (19f97a4ec7e64e02), `0121_conversations_read_state.sql` (11169da0c13b3453), `0122_notifications_realtime.sql` (d8d373c7d3ed9037) | in order | 0.7.0 website | 0.7.x OTA 2 |
| 0123 | `0123_booking_confirmations.sql` (c2eee0851880eb31) | 0122 | A website | 0.7.x and 0.8.0 |
| 0124 | `0124_push_infrastructure.sql` (a7256a44b05ee5a1) | 0123 | A | any |
| 0125 | `0125_m1_expand.sql` (364c0798c5d3cd9b) | 0124 | A | any |
| 0126 | `0126_m1_restrict.sql` (fa973f52861563b1) | 0125, **website switched** | A (M1 switch), checked | 0.7.x OTA 2 |
| 0127 | `0127_booking_cutoff_snapshot.sql` (687ba31a536f6fd5) | 0126 | B | any |
| 0128 | `0128_staff_book_requests.sql` (bcfd384ef24c8253) | 0127 | B | any |
| 0129 | `0129_availability_api.sql` (58b21fe57054eae9) | 0128 | B | any (falls back) |
| 0130 | `0130_price_acceptance.sql` (d9eda83114a499e2) | 0129 | B | 0.8.0 |
| 0132 | `0132_payment_state.sql` (542da5b63ee645df) | 0130 | B | 0.8.0 |
| 0133 | `0133_legacy_booking_expand.sql` (9936889a3da9f4b1) | 0132 | B | 0.7.x keeps booking (door open) |
| 0134 | `0134_lock_order_fixes.sql` (053a6a591cf2b36d) | 0133 | any | any |
| 0135 | `0135_push_token_possession.sql` (6dde2a6eceffd4bf; changed 10 Dec: F-801-A/B, push-off switch; 8 Dec A1: registration refused while off) | 0134 | any | 0.8.0 |
| S1 | the switch (no file) | 0133 | B | 0.7.x refused |
| 0136 | staged | after S1 is accepted | B | 0.8.0 only |

The next table gives each step's checks and its way back.

| Step | Proposed live phrase | Preflight (live) | Postcheck (live) | Flags | Failure or recovery |
|---|---|---|---|---|---|
| 0105 | `apply 0105 payments on live` | to write | to write | no real club `fee_online` | undo `0105_down` |
| 0106 | `apply 0106 payments on live` | to write | to write | — | `0106_down` |
| 0107 | `apply 0107 payments on live` | to write | to write | — | `0107_down` |
| 0108 | `apply 0108 payments on live` | to write | to write | — | `0108_down` |
| 0109 | `apply 0109 payments on live` | to write | to write | — | `0109_down` |
| 0110 | `apply 0110 payments on live` | to write | to write | — | `0110_down` |
| 0114 | `apply 0114 payments on live` | to write | to write | — | `0114_down` |
| 0115–0122 | `apply <n> <name> on live` | the staging `r070_*` checks, adapted (no `staging_meta`) | adapted | 0117 and 0111: uploads paused | per staging: forward only for 0117 |
| 0123 | `apply 0123 booking confirmations on live` | adapt `b080`-style | adapt | — | `0123_down` |
| 0124 | `apply 0124 push infrastructure on live` | adapt | adapt | push off | `0124_down` (refused once a device registered in the last day) |
| 0125 | `apply 0125 m1 expand on live` | adapt | adapt | — | `0125_down` before the switch |
| 0126 | `apply 0126 m1 restrict on live` | adapt, plus served-website check | adapt | — | forward only |
| 0127 | `apply 0127 booking cutoff snapshot on live` | adapt `b080_0127_*` | adapt | — | `0127_down` |
| 0128 | `apply 0128 walk-in request ids on live` | adapt | adapt | — | `0128_down` with the M1-switched website kept (never a pre-M1 website after 0126) |
| 0129 | `apply 0129 availability api on live` | adapt | adapt | — | `0129_down` |
| 0130 | `apply 0130 price acceptance on live` | adapt | adapt | — | `0130_down` (the website fails closed) |
| 0132 | `apply 0132 payment state on live` | adapt | adapt | — | `0132_down` |
| 0133 | `apply 0133 legacy booking expand on live` | adapt | adapt | door open | `0133_down` |
| 0134 | `apply 0134 lock order fixes on live` | adapt `b080_0134_*` | adapt | — | `0134_down` |
| 0135 | `apply 0135 push token possession on live` | adapt `b080_0135_*` | adapt | push off | `0135_down` |
| S1 | `close the legacy booking doors on live` | `b080_switch_preflight` minus `staging_meta` | `b080_switch_postcheck` | — | reopening is a separate decision |
| 0136 | its own phrase | — | — | — | `0136_down` (never reopens) |

0133's sha256 is not listed: its guard was added on 9 Dec. Its value is taken when the step is written.

## 3. Negative tests the new steps inherit (already in `.github/tests/live-db-*.sh`)

| WS10 case | Where it is proven today |
|---|---|
| incorrect migration number or order | `live-db-rehearsal.sh`: "before X: apply Y is refused"; 0085 before launch-1 refused |
| incorrect phrase; the staging phrase on live; another step's phrase | rehearsal: 0111 without, with the staging phrase, with 0112's |
| incorrect branch; repository-level secret; wrong `confirm_ref` | guard job (`live-db.yml`), `live-db-steps.py` |
| unexpected database state | each preflight STOP: nothing applied |
| already applied | "apply X again: refused" |
| partially applied | one transaction: "a failure in 0083 rolls back 0078–0082" |
| concurrent attempt | `concurrency` group in `live-db.yml` (one run at a time) |
| applied but postcheck failed | `live-db-interrupt.sh` I3, I4 |
| interrupted before apply | I0, I1 |
| interrupted after apply (commit lost) | I2, I2b |
| wrong environment; staging and live credentials crossed | `live-target.py` (exact live pooler host and user), `live-db-tls.sh`; staging uses its own `DB` and refuses without `staging_meta` |

**Each new step adds one rehearsal case:** apply in order, again refused, and the previous step required. The live
preflight and postcheck files are the work left to do. They are blocked on L1, because the payment group decides what
every later preflight may assume.

## 4. 10 Dec: the L1 expansion prepared (qualification §5; nothing applied, workflow unchanged)

**Sequence on live:**
1. `0099`–`0104`, `0111`, `0112` (already listed).
2. Then, one step each: **`0105` `0106` `0107` `0108` `0109` `0110` `0114`**.
3. Then `0115`–`0135` (§2).
4. Then S1, then 0136.

**Per step** (`supabase/live/l080_<n>_{preflight,postcheck}.sql`, generated by `gen_l080_payments.py`):
- The preflight checks:
  - the previous step's own schema marker is present (live has no `staging_meta`);
  - this step's marker is absent;
  - the invariants hold.
- The postcheck checks this step's marker and the invariants.
- The invariants, in both files:
  - every active non-demo club takes payment at the desk;
  - the database's provider is the simulated one;
  - no payment row names a real provider;
  - after 0105: no payment attempt and no recorded charge;
  - each payment table has row-level security on, no visitor privilege, and no direct write by signed-in users.

**Workflow change, prepared and not applied:** `docs/release/live-steps-payments.diff`.
- It adds the seven steps to `live-steps.sh` and to `live-db.yml`'s options.
- Each step gets its own phrase, `apply <n> payments on live`, and requires the previous step's postcheck, as every live step does.
- It is applied only after Paul decides L1.

**Rehearsal:** `supabase/tests/live/live_expand.sh`, **20 of 20**. It builds the live path with a live-like pilot (a real club at the desk, players, a booking) and checks:
- Each step's preflight passes, it applies, its postcheck passes, and its preflight then refuses a second run.
- Controls:
  - X1: a real club off the desk → STOP;
  - X2: a real provider configured → STOP;
  - X3: a step out of order → STOP.
- R1: 0115–0135 all apply afterwards (nothing blocked).
- A1–A8:
  - online payments stay off;
  - the 0.7.x door and the 0.8.0 path both book the pilot club, with no payment row;
  - the earlier booking is untouched;
  - payments are private (owner 1, other player 0, visitor refused);
  - a real club cannot go online while the door is open;
  - the legacy and push switches move only for the database owner;
  - no schedule exists except the deletion retry, and the payments sweep is gated on a configured provider;
  - push is off.
