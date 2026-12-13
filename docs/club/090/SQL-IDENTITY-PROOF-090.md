# WS8 — The SQL tested, fingerprinted and proposed for promotion is the same SQL (13 Dec, Main)

Backend revision: `club/090-c8` (successor of #461 `a8a690c7`, adds the retired-club correction). Manifest
`docs/club/090/backend-manifest-090.json`: 14 files, base 0135, local_build **`ae0d9b0491245be5e59a8613edd449c6`**.

## Draft → numbered migration (one table, from the manifest)

| Draft | Promoted as | sha256 (first 12) |
|---|---|---|
| 0140_club_roles | 0136_club_roles | 02815d7638d6 |
| 0141_club_money | 0137_club_money | 4832cba1c726 |
| 0142_club_portal_reads | 0138_club_portal_reads | e669c8b32eb8 |
| 0143_club_desk | 0139_club_desk | 94ec49c1bea5 |
| 0150_first_owner | 0140_first_owner | 341b88c2f42b |
| 0145_booking_notes | 0141_booking_notes | f83a1fb9762e |
| 0146_late_arrival | 0142_late_arrival | 213f1795b0ef |
| 0147_staff_close | 0143_staff_close | f072ba514603 |
| 0148_shorten_booking | 0144_shorten_booking | ea2453cb5dd8 |
| 0149_reschedule_proposals | 0145_reschedule_proposals | 2849b392b7d3 |
| 0151_club_customers | 0146_club_customers | a6620ccc544d |
| 0152_desk_history | 0147_desk_history | 6b5305202b3e |
| **0153_club_onboarding** | **0148_club_onboarding** | **fa80714706c8** |
| 0144_internal_helper_grants | 0149_internal_helper_grants | 6fdf089f1b0d |

Draft numbers are names, not order: the order is the manifest's (= the last stage of `stage_plan.txt`), 0144 last.
"0153" is promoted as **0148**; nothing else is renumbered.

## The chain of identity

1. **Tested** — every suite builds the database from the draft files themselves (`supabase/tests/club090/build.sh`,
   the core suite's `EXTRA_MIGRATIONS` in the reviewed order, CI `database-regression` and `browser-journeys` the same).
2. **Fingerprinted** — `attest.py verify` checks every draft's sha256 against the manifest (PASS);
   `fp_build.sh` applies 0001–0135 then exactly the manifest's files in order and prints `ae0d9b04…`, the manifest's
   `local_build`.
3. **Promoted** — `supabase/tools/promotion/promote_090.sh` refuses unless each draft's sha256 equals the manifest
   (line 28), writes the numbered file, and re-checks the numbered file's sha256 (line 50). The staging workflow
   refuses a file whose sha256 differs from the manifest (`staging-db.yml` 443–446) and refuses a run whose files differ
   from the reviewed promotion commit (`expected_sha`, G6–G8 in the rehearsal).
4. **Closed loop** — the promotion rehearsal applies the promoted files one by one through the workflow's own steps
   and ends with **Z1: the end schema equals a straight build of the promoted tree (`ae0d9b04…`)**.
   Run on `prep/090-final-2` (code `f74f2d8a`), 13 Dec: **59 of 59**. Live path from 0093 through 0149, with
   interruptions: **97 of 97**.

No previously applied migration (0001–0135) is edited by any of these revisions.
