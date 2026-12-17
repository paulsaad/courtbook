# MatchSlot 0.9.0: final qualification and release readiness (WS1–WS15, 16 Dec night)

Main's consolidated report. Nothing has been merged, applied, deployed, built or published, and no DNS or external
configuration was changed. #508 `e4af0b01` stays the recovery point. Push, photos and online payments stay off. No paid
service was added.


## 0. Review round (Paul, 16 Dec night): status
| Item | Outcome |
|---|---|
| N-1 deletion wording | **Fixed** (`src/app/profile/DeleteAccount.tsx`): `staff_role` now says the club role changed during the close, nothing changed, try again. Test updated. Aux to mirror the text in the app if it has its own |
| N-2 suspended or closing admin | **Confirmed, fixed.** Before: a suspended admin, or one whose deletion was held, could call `admin_ownership_handovers`, `admin_resolve_ownership_handover` and `admin_report_clubs` (direct calls, tested). Now these and `approve_ownership_transfer` check `club_app_admin()`, as 0150's registration admin functions do. `admin_eligibility.sh` E1–E3. Older admin functions (for example `admin_reports`) keep `is_admin()`: unchanged 0.8 behaviour |
| N-4 ineligible new owner | **Confirmed, fixed.** Before: request → accept → approve to a suspended member, with the old owner kept as `none`, left a **published club whose only owner was suspended** (no operational owner). Now 0151 re-creates the three 0136 transfer functions (the preflight pins their bodies): request, acceptance and approval each refuse a new owner who is suspended or closing, 18+ unconfirmed or e-mail unconfirmed (`owner_*` codes, the registration rule). `admin_eligibility.sh` E4–E9; control `no_rule` reproduces the ownerless club (E9) |
| Moderation policy (Paul, 16 Dec night) | **Implemented in 0151, server-side.** (1) Suspending an owner who leaves a club without an *eligible operational owner* (an owner neither suspended nor closing) hides it at once: trigger on `account_suspensions` → `club_hide_without_owner`, which takes the members lock, then the club row (`FOR NO KEY UPDATE`), then reads the owners. Hidden clubs take no new booking, from players or the desk (`club_not_found`). (2) With another eligible owner the club stays published. (3) Bookings, records and staff roles stay; the desk still reads and cancels existing bookings. (4) Nobody is promoted. (5) Logged in the club's access log (`club_unpublished`, system, reason, the suspended owner) and in the administrators' moderation log (new action `club_hidden`). (6) Lifting the suspension republishes nothing; publishing needs an eligible owner (`club_onboarding_rows`), and `admin_set_club_published` refuses a club hidden by this rule (`owner_must_publish`): its owner republishes. Also: removal or demotion of the last eligible owner of a published club is refused (`club_keeps_an_owner`, `last_owner`) |
| Hand-over eligibility | **Fixed.** `admin_resolve_ownership_handover` (owner present), `staff_close_internal` (sole owner) and `staff_leave_for_deletion` (last owner) counted any owner membership; a suspended or closing co-owner counted. All three now use `club_operational_owner_exists`. Before: a co-owner suspended, the other deleting → the deleting owner left and the club stayed published with only a suspended owner (M9) |
| Deletion boundary (Paul, 16 Dec late night) | **Gap found and fixed.** When the last eligible owner closed the account and the deletion was held for a hand-over, the club stayed published and took new bookings (M12 reproduced it: a player booked during the hold). Now `staff_close_internal` hides each club waiting for a hand-over in the same transaction (before the deletion row, which locks the person out of writes). Existing bookings, staff and records stay; the hand-over outcome republishes nothing; the new owner publishes it. M12, M12b; control `no_hold_hide` |
| Concurrency | `moderation_owner.sh` M1–M13, real overlapping sessions: two co-owners suspended at once (M4); suspension vs transfer approval (M7), vs publication (M8), vs account deletion (M10), each in both orders. Controls: `no_trigger`, `no_lock` (M4, M7, M8, M10 fail), `membership` (M3, M9, M11), `admin_republish` (M6, M12b), `no_hold_hide` (M10, M12, M13) |
| 1. Maintained tests | The #512 suites and the WS12 ports are on #511 (cherry-picked). `run_all.sh` builds and checks the s9 release stage: 78 suites, all pass except portal P5 (L-5). The formerly ineffective checks are in it: audit A0–A3, draft_definitions D0–D5 (50), the WS12 controls |
| 4. Attestation and acceptance | **Corrected.** The update gate checks the named run **and the latest staging-db runs** (rules A, D, F). `deployed_accept` after `stage_attest` made the gate depend on the acceptance run: it would be accepted if that run kept an attestation with the same set, but would be unverifiable if it stopped before its read, and the 24 h clock would run from it (gate tests: "a later … same set" proven; "the newest run by ID has no artifact" refused). New order: website → `deployed_accept` → `stage_attest` (last staging run) → record → update. `stage-attestation-check.test.mjs` 91/91 |
| 5. Final candidate | Pending: Aux to build it on the frozen #511 (§1) |

## 1. Candidate
| | Value |
|---|---|
| Final candidate | **`cand/090-c6` `6e8e142989282a9e4c48529f990fa648d99992df`**, root tree `fec8ad11aef78cf7d976a18ff36941a0846448b7` (#508 `e4af0b01` + #511 `2be2abb1` + #510). `supabase/migrations` `5ca09e19`, `src` `541f2b36` (= #511 `2be2abb1`); `mobile` `88aa6ca2`; `mobile/config` `61edfaba` (= `58318699`). **Qualified by Main, 17 Dec 00:40Z** (§1a). This record is a later docs-only commit on #511; the candidate itself is unchanged |
| Freeze (AUTH-1, Paul, 17 Dec) | **Done 08:31Z.** `int/pilot-26nov-staging` fast-forwarded `58318699..6e8e1429` (tree `fec8ad11`). After: release-verify (numbered, and integrated) PASS; post-freeze check PASS (0 changed paths); both Vercel projects "Canceled by Ignored Build Step"; backup implementation of the frozen commit = the reviewed digest (`backup-proof-real-tree.sh`); nothing deployed, built or applied |
| §1a Main's qualification of c6 | identity (contains #508 and #511; supabase and src identical to #511) ✓; s9 shas 9e349544 / ca32a0a0 / 1683355f / a67a9b10 ✓; fingerprint `5cccb8f8` PASS; release-verify (numbered, integrated) PASS, negative with c5's contract FAIL as required; staging s9 steps 16/16; core 408; club090 run_all 79 suites, all pass except portal P5 (L-5), incl. moderation_owner 19/19 and staff_deletion 18/18; website tsc and lint clean, vitest 2610; browser journeys 1,334 / 0 and 10/10 controls caught (the first full run's route_access control produced no journey output while the environment was restarting; rerun caught it, and CI's browser-journeys with controls is green); mobile-stage-compat at 0153: 0 missing, 0 regressions, 0 refusals, 0 manual (at 0149 the app's s9 calls are missing, as expected: s9 must be applied before the update); CI on the head 17/17 green. Native fingerprints unchanged per Aux (staging android `858f6a5aacd2`, ios `36abc53a4268`) |
| Superseded | c3 `3e4abf58` (qualified, §3); c4 `06bc1154` (journeys 1,517/0, 9/9 controls; core 408; release-verify PASS; CI mobile `check:shared` red); c5 `3cd48edb` (built before the N-2/N-4 corrections) |
| #511 local (`15c50bdf`) | run_all on the same functions: 79 suites, all pass except portal P5 (L-5) and staff_deletion S3/S9 (they asserted the old "stays published"; updated, now 18/18); `moderation_owner` 19/19, 5 controls caught; core 408; steps 16/16; fingerprint `5cccb8f8` PASS; s9 permissions (553, 286 client); vitest 2610, tsc and lint clean |

## 2. Database contract
| File | sha256 |
|---|---|
| `0150_club_applications.sql` | `9e3495444911f6b84a3e1537a6bfa17e69f9752d92a09754e7b5d10aef171231` |
| `0151_staff_account_deletion.sql` | `ca32a0a0aac7fd9fd542aaabc64b635ba973db4f2f9c3082c46bdef82742fd01` (N-2, N-4, moderation policy) |
| `0152_club_reports_policy.sql` | `1683355ff872f7300aa98f8681bbbb92f0ee216b6091b84cbaf469b84296476f` (N-2) |
| `0153_s9_internal_helper_grants.sql` | `a67a9b1004627d71169819cac907d77371f14f3e4b1b6445870571949da6b611` (+3 helpers in the hardening) |

- Order: 0150 → 0151 → 0152 → 0153, after 0149.
- Manifest: `docs/club/090/backend-manifest-0150.json`, one phrase per file.
- Schema fingerprint: `ae0d9b0491245be5e59a8613edd449c6` (0149, staging today) → **`5cccb8f848906d0a61a639596593ae17`** (was `5ed71fcd` before the deletion boundary, `e7a9c2c0` before the moderation policy, `d9213db5` before N-2/N-4; client functions unchanged at 286).
- **286 client-callable functions:** 271 at 0149, plus 12 from 0150, 2 from 0151 and 1 from 0152 (`admin_report_clubs`).
- **18 internal helpers** are callable by service_role only (15 + `club_operational_owner_exists`, `club_hide_without_owner`, `account_suspensions_hide_clubs`).
- Reviewed list of every public function's grants: `docs/club/090/s9-permissions-reviewed.txt`, 553 functions (the diff from 550 is exactly the three helpers, service_role only).
- No conflicting numbers remain:
  - Aux's former 0152 hardening is 0153;
  - #505's proposed "0150" stays outside 0.9.0;
  - the drafts' old numbers are mapped only in `backend-manifest-090.json`.

The app and the website use the same database functions for registration, publishing, reporting and deletion. The
rules are enforced in the database, so they are identical for every client. Admin decisions are website-only.

## 3. Results on `3e4abf58` (exact commit, local worktree; before the N-2/N-4 corrections)
| Check | Result |
|---|---|
| `schema-fingerprint.sh 3e4abf58` | `d9213db5` PASS |
| `release-verify 3e4abf58 numbered` | PASS; negative control (contract of `b903ff13`) FAIL, as required |
| Staging steps (staging-db.yml logic for 0150–0153, backup gate, preflights and postchecks) | 16/16 |
| Core suite | 408/408 |
| club090 suites on s9 | 60 of 67 pass. The other 7 are explained in §6 |
| Browser journeys (exact c3 build) | 15 journeys, 1,517 checks, 0 failed; 9/9 controls caught |
| Website | vitest 2,610 passed, 1 skipped; tsc clean; lint 0 errors |
| Stage-compat | c3 website at 0153: 0 findings. Deployed website `b25abf11` at 0153 vs 0149: 0 missing, 0 regressions, 0 refused. Installed app `58318699` at 0153 vs 0149: all 0 |
| Aux (reported) | mobile 4,003/4,003; planted-fault proofs 10/10; OTA negatives 25/25; release-manifest fingerprints unchanged |

## 4. New qualification (#512 on the same migrations, tree `2295ed82`)
| WS | Suite | Result | Negative controls (each made the suite fail) |
|---|---|---|---|
| 1/5 | `s9_permissions` (S6 = the whole after-state against the reviewed list) | 6/6 | stray_grant |
| 5 | `s9_role_matrix`: the 15 new client functions called directly by 11 kinds of caller | 15/15 | open_admin, open_publish |
| 2 | `club_applications` | 76/76 | noreplay, nodeclclear |
| 2 | `club_app_races`: real overlapping sessions | 9/9 | nolock, noapprovelock |
| 3/4 | `new_club_lifecycle` | 12/12 | manager_publish, silent_hours |
| 4 | `booking_policy` | 12/12 | nobound, currentonly |
| 6 | `staff_deletion` + `deletion_races` | 18/18 + 6/6 | no_sole |
| 7 | `club_reports` + journey `club_report` | 14/14 + 4/4 | admin_report_clubs revoked (CR2) |
| 8 | `notify_090` (real sending code, real outbox, fake mailer) | 7/7 | no_backoff |
| 9 | `legal_site` (clean-env legal-only build) | 8/8 | — |
| 11 | `reliability_s9` | 6/6 | no_exclusion, no_token |
| 11/13 | `migration_interrupt`: 0136–0153 each interrupted before commit | 38/38 | commit |
| 13 | `s9_backup_restore` | 3/3 | — |

**WS2, club registration.** Covered:
- repeated first saves and a lost answer;
- two devices at once;
- stale or missing revisions;
- the declaration cleared by a change, kept by an unchanged save;
- approval racing a withdrawal, and racing a deletion (both orders);
- two claims at once, and claims of clubs that already have an owner;
- duplicate names;
- a minor or unconfirmed applicant, or named owner;
- a manager never made owner.

**WS3/WS4, new clubs and bookings.** A self-registered club runs from approval to publish, hide and republish:
- a manager configures it, but cannot publish or change roles;
- reception, another club's owner and a player are refused every set-up step.

An existing booking keeps its price, times and notice when the club changes price, grid, lengths, hours or notice. Hours
that would exclude bookings need an explicit acknowledgement. A cancellation frees the slot. Contention, staff blocks,
quotes, walk-ins, holds and interrupted requests are covered by the existing suites, all passing (§3):
- `booking_safety_ws5` 41;
- `contention`;
- `hours_races`;
- `matrix_races`;
- `money_races`;
- `reschedule`;
- `shorten`;
- core section 108;
- journeys `price_acceptance` and `walkin_ids`.

**WS5, permissions.** Also covered:
- the existing `access_matrix`, `route_matrix`, `revocation_api`, `app_functions` and `perm_races` suites (all pass);
- table writes refused (`club_reports` C8).

**WS6, deletion and ownership.** Covered:
- a transfer approval racing the recipient's deletion (both orders);
- the sole owner of two clubs, through both hand-overs and the worker;
- past bookings kept without the person;
- no active club left without an owner (two layers: even with the planted defect, `would_leave_club_without_owner`
  refused);
- Apple revocation: website tests 203/203 (`src/lib/apple`, `api/account`).

**WS7, reports.** Covered:
- the report is tied to the club's id;
- a renamed club is still found;
- staff of every role are refused;
- no forging and no reading through the tables;
- 15 parallel reports leave one open report;
- the lookup answers club reports only.

Flooding is bounded by one open report per person per club; there is no per-day cap (pre-existing; §7 N-3).

**WS8, notifications.** Covered:
- a double submission gives one e-mail;
- the e-mail is a summary plus a sign-in link: no evidence, no phone, no decision link;
- a failure backs off and is retried, and after 12 attempts it is undelivered until "Send again";
- no header injection.

Prepared, not set: `ADMIN_NOTIFY_EMAIL=courtbook.contact@gmail.com` (staging website step, its own GO).

**WS9, legal-only site.**
- 4 pages answer 200;
- 21 other paths and API POSTs answer 307 → `/support`;
- no keys or project ids are served;
- the three decisions are still marked;
- the deletion page has no profile link;
- the layout and basic accessibility pass in Chrome at 320, 390, 768 and 1280 px.

Forwarding verification procedure: `LEGAL-SITE-PLAN.md` §6.

**WS10, closed test.** `CLOSED-TEST-BACKEND-090.md`:
- accounts and roles;
- demo-club seed and weekly reset scripts (staging-marker guard; tested locally);
- isolation evidence;
- tester issue procedure;
- answers to Aux's five items.

**WS13, rehearsal.** `C3-RELEASE-SEQUENCE.md` covers:
- the start point (staging 0149, recorded by run 382);
- backups at each stage;
- 0150–0153 with checksum, preflight and postcheck;
- the expected attestation;
- website order and deployed-client compatibility;
- OTA prerequisites;
- STOP and recovery rules;
- exact authorization texts.

Local rehearsal: 16/16 steps; interruption 38/38; backup and restore 3/3.

## 5. Remaining genuine blockers (before AUTH-1)
- **B1 (Aux): CI Mobile checks fail on c3.**
  - The `localdb*` suites need `pg` and a local database that the CI job lacks (`Cannot find module '/tmp/pgdeps/node_modules/pg'`).
  - `mobile-stage-compat` reports RESOLVE FAILED for 9 unmapped calls (`lib/clubApplications.ts` rpc wrapper; a spread
    in `lib/desk/manage.ts`). I checked all 9 by hand against s9: they match. The checker must still say so.
- **B2 (Aux): re-issue c3** with #511 `81b38579`, B1 fixed, and CI green.
- **B3 (Main, after B2):** repeat §3 on the re-issued head (same migrations, so the fingerprint and contract are
  expected unchanged).
- **B4 (review):** independent review of the final c3 head.

The CI failures on c3 that were mine are fixed in #511 `81b38579`. It is green for database-regression and
browser-journeys:
- five legacy fixtures set notices above the new 168 h ceiling;
- the journeys job expected the s8 schema.

## 6. The seven baseline failures (WS12): classified
| Suite | Class | Resolution |
|---|---|---|
| cancel_cause, onboarding, migration_interrupt, harness_gates_ws2, draft_definitions, gate_audit | **obsolete test assumption**: they read `supabase/drafts`, removed when the drafts were numbered 0136–0149 | They now read the numbered files through `draft_map.sh`, which refuses a missing or changed file (sha256 from `backend-manifest-090.json`). All 6 pass with the same assertions; `harness_gates_ws2` judges 7/7 variants |
| portal P5 | **known L-5**: the club page with photos (photos disabled); the quick booking lands at 959 px instead of within 844 | non-blocking; unchanged |

There are no genuine product defects among them. Fixing them exposed three **silent weakenings**, now fixed:
- `audit.sh` A1–A3 had passed on an empty function list (now 70 names, with an A0 guard);
- `draft_definitions` had run 3 checks instead of 50;
- the controls of `desk`, `desk_history`, `stress`, `test` and `onboarding` could not apply. They exited "not applied"
  instead of failing. All 8 controls are now caught.

## 7. Known non-blocking issues
- **N-1.** Fixed (§0): the deletion page's `staff_role` text.
- **N-2.** Fixed (§0): the s9 admin functions refuse a suspended or closing admin.
- **N-3.** Reports: no per-day cap per reporter (pre-existing for every kind). One open report per person per club
  bounds it; a cap would be a feature.
- **N-4.** Fixed: transfers (§0) and the suspension of a sole owner (moderation policy, §0).
- **N-5.** Portal P5 (L-5) above.
- **N-6.** The legal-only build still contains the app's code for other pages: unreachable (every other path answers
  307), with no keys or values.

## 8. Outstanding decisions (Paul)
1. Full legal name, postal address and governing law for the legal pages; then legal review. Kept pending; not needed for staging.
2. Decided (moderation policy, §0).
3. Every authorization in §9.
4. Closed test:
   - a staging owner account for the demo clubs;
   - a contact phone shown on them;
   - adding `matchslot://auth-callback` to staging's redirect list.

## 9. Ordered authorization checklist (staging; full texts in `C3-RELEASE-SEQUENCE.md`)
1. AUTH-1: fast-forward `int/pilot-26nov-staging` 58318699 → the final candidate C.
2. AUTH-2 to AUTH-5: a verified backup at the current stage, then 0150, 0151, 0152 and 0153, each with its own phrase.
3. AUTH-6: website W to staging-web, with `ADMIN_NOTIFY_EMAIL=courtbook.contact@gmail.com`.
4. AUTH-7: `deployed_accept`, then Paul's manual check.
5. AUTH-8: `stage_attest` (the last staging run before the update), expecting staging=0153, contiguous, 145 applied.
6. AUTH-9: stage record R on int.
7. Aux AUTH-10: the 0.9.0 staging update from R, within 24 h of AUTH-8, with no staging run in between.

The legal decisions (§8.1) do not block any of these: they gate the legal-only site and the store, not staging.

## 10. Recommended sequence after staging
1. Staging acceptance as in §9.
2. Legal decisions, then legal review; the legal-only site (L1–L7); forwarding verified.
3. The closed-test build (Aux) on staging: 14–16 testers for 14 days, with the demo clubs.
4. The production cutover:
   - live migrations (live-db.yml);
   - the production website;
   - production builds on live;
   - the domain moved to production.
5. Production access, then the store listing and release.
