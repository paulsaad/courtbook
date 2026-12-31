# 0.9.0 staging migration execution plan: per file (WS3, 13 Dec)

**Prepared, not authorized.** Nothing is promoted or applied. N1 as recommended and accepted in principle:
- 0136–0149 exactly as below;
- the legacy restrict stays parked in `supabase/staged/`, outside every promotion set, never applied or renumbered unless
  separately authorized;
- no applied migration is ever edited;
- G-17a (late walk-ins) stays outside 0.9.0.

Backend revision: `club/090-c6` **`983b821b`** (PR #458). Manifest `docs/club/090/backend-manifest-090.json`,
`local_build` **`393d0c55294e71d6892f262c9f33d789`**. Detail per file (recovery text, rehearsal): `PROMOTION-SEQUENCE-090.md`.

## Authorization is pinned to the reviewed commit (new on #459, 13 Dec)

Before today, each apply checked the file against `backend-manifest-090.json` **in the same branch**. A later commit
could change the file and the manifest together, and the byte check would still pass. Each 0.9.0 apply now also
requires:
- `expected_sha` = the **full reviewed promotion commit**;
- the file, its preflight, its postcheck and the manifest byte for byte equal to that commit's;
- the checked-out files unchanged from their commit.

Rehearsed (`staging-promotion-090.sh`):
- G6: no `expected_sha` → refused;
- G7: a pin to another commit → refused;
- **G8: file and manifest changed together in a later commit → refused by the pin, although the byte check alone passes.**

Paul copies `expected_sha` from the freeze record, never from the branch.

## The same for every file

- **Run:** Staging database → `apply`, `migrations` = the one number, `authorize` = `apply <n> <name with spaces> on
  staging`, `confirm_ref` = staging ref, `expected_sha` = the reviewed promotion commit.
- **Refused before anything is written:**
  - two numbers;
  - a skipped number or broken order;
  - a wrong phrase;
  - bytes not the manifest's;
  - bytes not the reviewed commit's.
- **Preflight (read only, `supabase/live/c090_<n>_preflight.sql`):** STOP if any of these:
  - the previous file is not applied, this one is applied, or anything later is recorded;
  - push is on or sent in the last day;
  - a non-demo club takes money online;
  - legacy doors open;
  - any 0.8.0 device fixture;
  - a transaction open > 60 s, or a lock waiter.
- **Apply:** the file and its record in **one transaction**.
- **Postcheck (`c090_<n>_postcheck.sql`):**
  - the record;
  - every function the file defines;
  - every table it creates has row security and no client grant;
  - `reserve_quoted` still callable; doors closed; push off;
  - the items below.
- **Verification commands:** the run itself prints `every required check ok` twice and `applied 1 migration(s)`. Between
  runs, read-only `check` lists `staging_meta.applied`.
- **Compatibility, every file:** installed 0.8.0 apps (Android #21 `b4a7498d`, the OTA candidate `31002d48`), the 0.8.0
  release website `56e79127` and the staging website on int `e7209cba`: stage-compat **0 missing / 0 regressions at
  every stage p0136–p0149**. The 0.8.0 smoke and cancel suites pass in full after every file (rehearsal C-lines).
- **Failure:**
  - STOP in a preflight → nothing applied; fix the cause and run again.
  - Connection lost before COMMIT → rolled back, not recorded; **retry is safe**.
  - Answer lost after COMMIT → **do not retry**: `check` first. It shows the file recorded, and its postcheck is run
    separately.
  - Postcheck failure → the file IS applied; stop and report; forward fix only (no 0.9.0 undo exists).
- **Next file:** only after this file's postcheck is OK. Pausing between any two files is safe for 0.8.0 clients.

## Per file

| # | File (sha256, first 16) | Needs | Database changes | Specific postcheck | Retry if rolled back | Recovery if a defect is found after it |
|---|---|---|---|---|---|---|
| 0136 | `0136_club_roles.sql` (**`02815d7638d60532`**) | 0135; S1 done; 0.8.0 fixtures removed | roles owner/manager/receptionist; `club_staff.staff`→`manager`; access log, invitations, ownership transfers; rank gates on 36 functions and the policies; closure/suspension bar; setting `admin_club_changes=refused` | 3 tables RLS, no client grant; admin club changes refused | yes | roles reassigned by a fix file (old split in the pre-step backup); never automatic owners |
| 0137 | `0137_club_money.sql` (`4832cba1c7265f6a`) | 0136 | drawers, ledger (append-only), money day; `cancelled_cause` backfill | ledger and drawers unreadable directly by clients; visibility helper server-only | yes | ledger never edited; correcting entries only |
| 0138 | `0138_club_portal_reads.sql` (`35aed70fd3c79af6`) | 0136, 0137 | read functions only | functions present | yes | redefine in a fix file |
| 0139 | `0139_club_desk.sql` (`94ec49c1bea5a293`) | 0136–0138 | weekly/date hours, block series; four 0.8.0 validators redefined; no-show undo setting | 3 tables; undo window set | yes | restore the 0135 validator bodies by a fix file if a 0.8.0 flow breaks |
| 0140 | `0140_first_owner.sql` (`341b88c2f42b5679`) | 0136 | first-owner assignment (MatchSlot only) | functions | yes | same function corrects a wrong owner |
| 0141 | `0141_booking_notes.sql` (`f83a1fb9762ea30a`) | 0136, 0137 | notes; retention runs; `customer_removed_at` on former players' bookings | 2 tables; column; every former-player booking marked | yes | erasures irreversible by design; backup holds values |
| 0142 | `0142_late_arrival.sql` (`213f1795b0efa98d`) | 0139 | desk events | table | yes | fix file |
| 0143 | `0143_staff_close.sql` (`f072ba514603265c`) | 0139 | staff cancellation/close functions | functions | yes | fix file |
| 0144 | `0144_shorten_booking.sql` (`ea2453cb5dd8a97e`) | 0139 | booking changes; `shorten_overpaid=refuse` | table; setting | yes | fix file |
| 0145 | `0145_reschedule_proposals.sql` (`2849b392b7d3ac68`) | 0139 | proposals | table | yes | fix file |
| 0146 | `0146_club_customers.sql` (**`a6620ccc544dfb96`**) | 0141, 0137 | customers, Find, guest removal requests; **F-A1** admin masking, recording, no admin phone search; desk calendar masking; contacts/recent guests gate | table; **19** functions present | yes | removals irreversible; search is functions only |
| 0147 | `0147_desk_history.sql` (`6b5305202b3e99df`) | 0142 | desk history reads | functions | yes | fix file |
| 0148 | `0148_club_onboarding.sql` (`45392c8ed48d57fc`) | 0140, 0146 | onboarding, approval, publication guards; every existing club approved and marked in service; retired-fixture gate; 14 policies | every club approved; transition mark only on those clubs | yes | marks corrected by a fix file (not settable by a signed-in user) |
| 0149 | `0149_internal_helper_grants.sql` (`1be5a2eaa711f020`) | every file above | grants only; **strict**: refuses if any unreviewed client function exists | exactly 268 client functions; 18 helpers not executable by clients | yes (it refuses as a whole) | if it refuses: compare the named function with the repository; never widen on staging |

Bold hashes: changed by today's corrections (0136: the rewrite drops `or is_admin()` from read gates; 0146: F-A1
review). Rehearsed again on this revision: see the qualification table of the convergence report.
