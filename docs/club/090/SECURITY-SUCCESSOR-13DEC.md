# MatchSlot 0.9.0 — security successor proposal, 13 Dec (Main)

**This is a proposal only.** Nothing is merged, frozen, promoted, applied to staging, deployed or activated. #441
`6c1b7da5` and #457 `1446c1a5` are preserved as they were.

> **Superseded in part (13 Dec, after the independent review): the backend is now `club/090-c6` `983b821b`, `local_build` `393d0c55…`. The F-A1 masking below was bypassable (md5 keys, admin prefix search, desk calendar): see `SECURITY-REVIEW-458-CORRECTIONS.md`. The rest of this record stands as history.**

## 1. Exact revisions

| Role | Branch / PR | Commit | Content |
|---|---|---|---|
| **Proposed final backend (one revision for Aux)** | `club/090-c6`, PR #458 (DO NOT MERGE; base #441) | **`a9ce934de6279001e1b52179a1d630a545c7e3bd`** | #441 + F-R1/R-2/F-A1 in drafts 0140, 0151, 0153 + their tests + the canonical price journey + the regenerated privileges inventory. Drafts are identical to `ee395cb8` (named to Aux first) |
| **Final release preparation tree** | `prep/090-final`, PR #459 (DO NOT MERGE; base int) | head of #459 | #457 + #458; promotion postchecks for 0136 and 0146 regenerated; documents |
| Separate proposal (not release-critical) | `proposal/090-late-walk-in` | `c6028c07` | G-17a: controlled late entry of same-day walk-ins |
| Backup instructions | #453 `ops/backup-daily-prep` | `c0768565` | `docs/ops/BACKUP-FINAL-VERIFICATION-090.md` |
| Manifest | `docs/club/090/backend-manifest-090.json` | — | 14 files. Changed: 0136 `dfadd9e1d1b83d0a`, 0146 `5c71969cd420bf33`, 0148 `45392c8ed48d57fc`. **`local_build` `12183c9428bf3079c579d9e07db35b18`** (#441: `bf891d4d`; the method reproduces `bf891d4d` on `6c1b7da5`) |

## 2. The correction (release-critical, narrowly scoped)

**F-R1 and R-2: accounts under closure or suspended hold no club power.**

A new internal helper, `club_powers_barred(p)`, is true when:
- closure has started (`deletion_requested`: requested, closing, closed, held, data removed); or
- the account is suspended (`account_suspensions`).

Every club authorization helper asks it first:
- `club_rank` (returns 0), `club_rank_at_least` (both versions), `club_can`;
- `club_member_can`, `club_member_rank_at_least`, `admin_may_change_club`;
- `is_staff_of` (0001's gate, now replaced in 0140);
- `assert_club_editor_as` (both versions) and `club_setup_admin_as` (the website's service-key media path and onboarding).

Every client-callable function that reads `club_staff` directly was reviewed, and so were all row policies (none
reads `club_staff` directly). What remains outside the bar:
- the person's own membership list (`my_clubs`) and invitation acceptance (which grants nothing while barred);
- platform-admin operations. Admins cannot be suspended (0082 `bad_target`) and cannot request closure (0086 `admin_role`).

Membership is untouched: lifting a suspension restores the person's powers.

**Correction of the overnight report.** F-R1 was overstated. The product refuses a closure request from club staff
(0086 `staff_role`, both their own request and an admin-recorded one). The lockout also refuses a closing account's
own acceptance of an invitation. A closing club member could therefore arise only through an admin's `add_club_staff`
or a direct database change. **R-2 was the routine exposure:** any staff member could be suspended and keep every
club power.

**F-A1: platform admins' customer reads are recorded and masked.** This covers `club_customers`,
`club_find_bookings`, `club_booking_contacts` and `club_recent_guests`. For an admin who is **not a member** of
the club:
- every read is recorded in `admin_support_access` (four new actions);
- phones are shown as `•••` plus the last 3 digits;
- walk-in customer keys become opaque.

The minimum support access stays as it was: an admin still finds a customer by name or phone, and sees the
visits Find lists and the desk calendar (recorded); customer money history stays members-only (OD-3). Members of any rank see exactly what they saw before. Access gates are unchanged: 0140's rank gate,
proven by `gate_audit`. No new grant. The four functions become VOLATILE because they write the record, as
`desk_bookings` already does.

**Client contract.** There are 492 client-executable functions. Their names, arguments, results and grants are
identical before and after. Only those four change, from stable to volatile; the website and the app call them by
POST.

## 3. Proof — refusal with an existing valid token

`supabase/tests/club090/revocation_api.sh`, **35 of 35**, runs through the real API (local PostgREST). One token per
person is signed once and reused for every call:
- **Suspension (through the API, `admin_suspend`):** the receptionist's token is refused at once for customers, Find,
  contacts, the desk calendar, a walk-in and a payment. After `admin_unsuspend`, the same token works again.
- **Closure started:** the manager's token is refused at once for money day, customers, Find, the desk calendar,
  an invitation, a drawer and a walk-in.
- **Control:** the owner's token works throughout.
- **F-A1:** the admin's four reads are masked and each is recorded once. The owner reads the same 16 customers
  unmasked, and nothing is recorded.

The access matrix now includes removed, demoted, closing and suspended callers by default: **826 checks, 0 failed**.
Closing and suspended accounts are refused on all 59 paths; removed and demoted accounts get exactly their new rank.

## 4. Qualification of the proposed final backend (local unless marked)

| What | Result |
|---|---|
| Every club090 suite (`matrix_ee395cb8`; the drafts of `a9ce934d` are the same) | **53 of 53 passed** (incl. access_matrix 826, revocation_api 35, gate_audit, draft_definitions, conservation, money_races, matrix_races, privacy, privacy_races, reconcile, perm_races, migration_interrupt, promotion_manifest, portal, perf_scale, sustained) |
| Core suite with the drafts in the reviewed order | **407 / 0** |
| Privileges | helper grants 4/0, strict 5/0; inventory regenerated: 515 functions, 268 client, 18 revoked; draft 0144 unchanged; PASS |
| Planted-defect controls (`supabase/tests/club090/controls/run.sh`) | **59 / 59 caught** (§8) |
| Promotion rehearsal (staging's own apply step, every file, X1–X12 attacks, 0.8.0 checks at every stage; int's suites) | **55 of 55**. Z1: end schema `12183c94…` = straight build = manifest |
| Live path (interruptions, `live_interrupt_090.sh`) | **97 / 0** |
| CI | #458 and #459: all green except the by-design website stage-compat (60 missing at 0135, 0 regressions). browser-journeys passed on a Beirut Sunday with a Saturday target |
| One defect found by the qualification and fixed | `gate_audit` G1/G2 caught that the F-A1 redefinitions of the two contact reads had put back the pre-0.9.0 gate. Fixed to 0140's exact gate (`ee395cb8`) |

## 5. N1 — final 0136–0149 sequence

See `docs/club/090/N1-DECISION-090.md` (table of the 14 files and hashes). The legacy restrict stays parked in
`supabase/staged/`, outside every promotion set.

## 6. G-17a — separate proposal (not in the release set)

`staff_book_late`, on `proposal/090-late-walk-in`; test **14 of 14**. It is not a draft and not in the manifest. It
enters the release only if you approve it separately; it would then be promoted as 0150 in its own change.

What it allows:
- **Who:** a manager or owner only (member; the F-R1/R-2 bar applies).
- **When:** a walk-in whose start is more than 2 h ago, on the club's current day, already ended.

Safeguards:
- **Conflicts:** the desk's lock order, slot validator and exclusion constraint (`slot_taken`).
- **Reasons:** fixed codes only, no free text.
- **Audit:** recorded in `club_access_log` as `late_walk_in`; one entry per request, and a replay returns the same booking.

**Money:** it is priced like a walk-in and paid afterwards through the normal desk call, into today's drawer. The test
shows the payment in the manager's open drawer on today's club day, with nothing left owed.

## 7. Census — reconciliation

`docs/release/device-fixtures/census-v2/WS1-CENSUS-DISCREPANCY.md`, final section. **T** (the fixture operations
changed no real row) is proven inside the removal's own transaction. **S** (scheduled cleanup removed the 17
`push_events` rows) is plausible and consistent with every piece of evidence, but not proven. The two pending
read-only queries can confirm the cleanup is running; they cannot prove it removed those rows. If they show it is not
running, the 17 rows are unexplained.

## 8. Planted-defect controls on the proposed backend

**59 of 59 caught, 0 not caught, 0 not applied** (`CLUB090 CONTROLS: PASS`; privacy, races, reconcile, dfx090, migration interrupt,
decisions, customers equivalence, setup boundaries incl. the `generic` control the overnight trial broke, and the rest).

## 9. Coordination with Aux (on #456)

- **Exact backend revision:** comment 7670230689 named `ee395cb8`. A follow-up names `a9ce934d` (same drafts; documents
  only), with the manifest hashes and `local_build`, and asks Aux to re-attest:
  - `attest.py compare`;
  - the native contract 82/83;
  - the matrix.
- **Lost-response device switch:** requirements are sent, all enforced in code:
  - staging app variant only;
  - refused by the release guard in any live/pilot build;
  - active only for a dfx-090 fixture account **and** a dfx-090 fixture club;
  - it discards only the client's copy of the reply after the server answered, so nothing server-side changes.

  Aux proposes the smallest version, as a separate change, for your approval. Main checks the database outcome after
  each session.
- **Saturday journey:** blob `33338cc6` everywhere: #458, #459, #457, p9.

## 10. Remaining release blockers

| # | Blocker | Who | Unblocks |
|---|---|---|---|
| 1 | Accept this successor (#458 → the backend; #459 → the preparation tree) or ask for changes | **Paul** | Aux's final candidate, the freeze |
| 2 | Aux re-attests on `a9ce934d` (three hashes, `local_build`, native contract) and gives one final candidate | Aux | the freeze |
| 3 | Scope freeze of one tree: Main's backend + Aux's candidate | **Paul** | promotion |
| 4 | Census S: the two read-only queries on staging (`deletion_worker`, overdue `push_events`) | **Paul** | closing the 0.8.0 fixture item |
| 5 | Backup environments: three screenshots, then the protection settings (`BACKUP-FINAL-VERIFICATION-090.md`) | **Paul** | the staging backup before promotion, and the live gate |
| 6 | Promotion authorization: merge the promotion PR, fresh staging backup, then 0136 … 0149 one run each (approve only the listed commit) | **Paul**, then Main | 0.9.0 on staging |
| 7 | 0.8.0 date rollover D1–D4 on the phones | **Paul** | closing 0.8.0 |
| 8 | 0.9.0 staging builds and the device sessions (booking safety, money, security first) | **Paul**, Aux | pilot readiness |
| 9 | Pre-pilot gates: a fresh approved live backup (none since 20 Nov); legal pages final on production before any store submission; the live database path past 0112 | **Paul**, lawyer, Main | the pilot |

Decisions that are **not** blockers: G-17a (separate), the lost-response switch (device testing aid), push (off
for the pilot unless decided).
