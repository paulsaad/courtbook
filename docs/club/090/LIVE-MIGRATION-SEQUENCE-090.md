# Live migration sequence (reconciled 12 Dec, Paul's priority 4)

Preparation only. Nothing here is authorized: no migration is promoted or applied, no workflow is changed.

## 1. What is recorded

| Fact | Source | Value |
|---|---|---|
| Last recorded live stage | `.github/tests/website-stage-compat/deployed-stages.txt` | `live=0093` |
| Last recorded staging stage | same file (on this branch; #419 corrects it) | `staging=0122` → 0135 after #419 |
| Live workflow | `live-db.yml` on `int/pilot-26nov-staging` | reviewed steps up to `0112`; **not on `main`**, so GitHub lists no live database workflow and it has **never run** |
| `main` | GitHub, read-only | last commit `b3640276` (28 Nov) |
| Last verified live backup | run 44820813184, `db-backup.yml` on `main`, environment `live-backup` approved by Paul | 20 Nov, success; its artifact is no longer listed |
| Later live backup attempts | runs 44821085016 (rejected), 47662371834 (6 Dec: environment `staging-backup`, so a staging run) | no later verified live backup |

Conclusion: live is assumed at 0093 and nothing shows it received any of 0099–0135. The previous staging authorization
register (§D) assumed live at 0135; that was wrong and is corrected there.

## 2. The sequence from 0093 (34 numbered files, then the 14 drafts)

There are no files 0094–0098, 0113, 0120 or 0131.

| # | Step | sha256 (first 16) | Note |
|---|---|---|---|
| 1 | 0099_staff_moves_check_what_desk_saw | 5b5b2beafc1f613a | in live-db.yml's reviewed list |
| 2 | 0100_sports_catalogue | a68d33120fb7cbd5 | in the list |
| 3 | 0101_player_photos | 9412551215a8ebb9 | in the list |
| 4 | 0102_chat_notices_without_text | 0cd01d13fe712db7 | in the list |
| 5 | 0103_table_privileges | ee0f7158e2130bfa | in the list |
| 6 | 0104_matchslot_player_texts | cc178b06ea18ec2e | in the list |
| 7–12 | 0105 fee_online_payments, 0106 payment_reconciliation, 0107 service_fee_whole_cents, 0108 closed_account_fee_payments, 0109 m12_late_charges_release_actor, 0110 m12_court_price_never_online | 42020d26f69cdd81, c62708a948120fc7, 5746b6c7c6826dfc, f3d494f4f00da36e, f8ce46e7aa421811, 4617f29b2c51b40b | **decision L1** (inert payment schema; no online payment is activated) |
| 13 | 0111_photo_preapproval | ff8cca33b7ace46d | in the list |
| 14 | 0112_apple_token_revocation | 28c04c1883ea85c1 | in the list |
| 15 | 0114_m12_platform_fault_and_owed_back | d1659aa42e061fbc | **decision L1** |
| 16–20 | 0115 booking_notices, 0116 coach_reports, 0117 photo_screening, 0118 payment_refund_backlog, 0119 notice_delivery_retry | 450e6800c6839797, 90637788fadf1cb0, 7cc119c577098aae, cb95e01deaae4584, 19f97a4ec7e64e02 | 0115 and 0118 need L1 (a) |
| 21–30 | 0121 conversations_read_state, 0122 notifications_realtime, 0123 booking_confirmations, 0124 push_infrastructure, 0125 m1_expand, 0126 m1_restrict, 0127 booking_cutoff_snapshot, 0128 staff_book_requests, 0129 availability_api, 0130 price_acceptance | 11169da0c13b3453, d8d373c7d3ed9037, c2eee0851880eb31, a7256a44b05ee5a1, 364c0798c5d3cd9b, fa973f52861563b1, 687ba31a536f6fd5, bcfd384ef24c8253, 58b21fe57054eae9, d9eda83114a499e2 | 0126 narrows the bookings policy: the live website must be at ≥ 0.8.0's M1 before it (stage-compat) |
| 31–34 | 0132 payment_state, 0133 legacy_booking_expand, 0134 lock_order_fixes, 0135 push_token_possession | 542da5b63ee645df, 9936889a3da9f4b1, 053a6a591cf2b36d, 6dde2a6eceffd4bf | 0132 needs L1 (a); 0133 keeps the legacy doors **open** on live until a separate live S1 |
| 35–48 | the 0.9.0 drafts as 0136–0149 (promotion manifest), 0144 last | `backend-manifest-090.json` (regenerated with the #439 successor) | after staging B1–B8 |

The 0.8.0 legacy door closure (S1) was done on **staging** only. Live would need its own decision and its own step.
Push and online payments stay off on live whatever the stage.

## 3. Local proof (this branch)

`supabase/tests/live/live_sequence_090.sh` builds a scratch database at exactly 0093, applies the 34 files above one per
transaction, then the 14 drafts (0144 last), and compares the read-only schema fingerprint at 0135 and at the end with
a straight build of the same files.

First run (12 Dec, `club/090-c5` before the regenerated 0144): all 34 numbered files and the 13 club drafts applied;
**0144 refused** — the four new client functions of Paul's decisions (`owner_close_cash_session`, `club_open_drawers`,
`club_cancel_after_arrival`, the new `club_remove_guest_details`) were not yet in its reviewed list. That is 0144
working as designed (strict). After regenerating 0144 (268 reviewed client functions: +4, −1 old signature):

| Point | Live path from 0093 | Straight build |
|---|---|---|
| 0135 | `f0eef8cd610598d938bb738f6dc5f11b` | `f0eef8cd610598d938bb738f6dc5f11b` |
| after the 14 drafts | `c2eb1ca8ee0dd7729ba029fd99eddb72` | `c2eb1ca8ee0dd7729ba029fd99eddb72` (= `backend-manifest-090.json` `local_build`) |

`LIVE SEQUENCE 090: PASS` — 48 steps after 0093, each in its own transaction. The 0135 value is also the local
reference for staging's B2 calibration.

With decision L1 (b) (no payment schema on live), `supabase/tests/live/live_path.sh` lists the blocked steps (0115,
0118, 0130, 0132) and 0.9.0 cannot reach live.

## 4. Before any live step (none authorized)

1. Paul decides L1.
2. A verified live backup under 12 hours old (`db-backup.yml`, source live, on `main`).
3. A read-only live schema fingerprint, compared with a local **0093** build (`schema_fingerprint.sql`; calibrate first,
   as for staging). Different: stop and compare per part. It would mean live is not at 0093.
4. `live-db.yml` brought to `main` and its step list extended past 0112, one file per step with its sha256 and its own
   live phrase (a reviewed PR).
5. One file per run, in the order above, each with its live preflight and postcheck; the live website and app at a
   version that works at each stage (stage-compat).
