# MatchSlot 0.9.0: final qualification and release readiness (WS1–WS15, 16 Dec night)

Main's consolidated report. Nothing has been merged, applied, deployed, built or published, and no DNS or external
configuration was changed. #508 `e4af0b01` stays the recovery point. Push, photos and online payments stay off. No paid
service was added.

## 1. Candidate
| | Value |
|---|---|
| Qualified candidate | `cand/090-c3` = `3e4abf581a97e4bc67309e2f475e394b5c7b4c75`, root tree `73c67c0677bcb6ab573963c79edcccbc1f87b493` (Aux) |
| Contents | true merges of #508 `e4af0b01` and #511 `9962c91f`. `src` = #511's (`6dc5eab9…`); `supabase/migrations` = #511's (`2295ed82…`); `mobile` `09d643f9…`; `mobile/config` = `58318699`'s (`61edfaba…`) |
| To be re-issued | c3 must also take #511 **`81b38579`** (CI fix: tests and one workflow line) and Aux's two CI fixes (§5 B1–B2). Migrations and the fingerprint are unaffected; §3 is repeated on the new head |
| Baseline | #511 `club/090-onboarding` `81b38579` (was `9962c91f`). Qualification branch #512 `qual/090-final` (tests, tooling and docs only) |

## 2. Database contract
| File | sha256 |
|---|---|
| `0150_club_applications.sql` | `9e3495444911f6b84a3e1537a6bfa17e69f9752d92a09754e7b5d10aef171231` |
| `0151_staff_account_deletion.sql` | `8163b11d7872b018d40e3d9879f552fd0a429174cc4161e1af9d7b56431fe777` |
| `0152_club_reports_policy.sql` | `0adef7273a4677d616221cadca7e9999e654459bc865c00cd359f09b0e91ebb6` |
| `0153_s9_internal_helper_grants.sql` | `386e71bcde118bf1c1f5075317664605114493426abfd60411887ec8da9338ed` |

- Order: 0150 → 0151 → 0152 → 0153, after 0149.
- Manifest: `docs/club/090/backend-manifest-0150.json`, one phrase per file.
- Schema fingerprint: `ae0d9b0491245be5e59a8613edd449c6` (0149, staging today) → **`d9213db5c5ce046c73430214698be75d`**.
- **286 client-callable functions:** 271 at 0149, plus 12 from 0150, 2 from 0151 and 1 from 0152 (`admin_report_clubs`).
- **15 internal helpers** are callable by service_role only.
- Reviewed list of every public function's grants: `docs/club/090/s9-permissions-reviewed.txt`, sha256 `47cb6150…`
  (550 functions).
- No conflicting numbers remain:
  - Aux's former 0152 hardening is 0153;
  - #505's proposed "0150" stays outside 0.9.0;
  - the drafts' old numbers are mapped only in `backend-manifest-090.json`.

The app and the website use the same database functions for registration, publishing, reporting and deletion. The
rules are enforced in the database, so they are identical for every client. Admin decisions are website-only.

## 3. Results on `3e4abf58` (exact commit, local worktree)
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
- **N-1.** Race: a person approved as owner at the very moment they delete their account. The deletion is refused
  once as `staff_role`, then held for a hand-over on retry. Nothing is lost or stuck, but the website shows the old
  text ("can't be deleted here yet; contact support"). Wording only.
- **N-2.** Platform-admin functions (`admin_ownership_handovers`, `admin_resolve_ownership_handover`,
  `admin_report_clubs`) check `is_admin()`, like every existing admin function. The 0150 application functions also
  refuse a suspended or deleting admin. Consistent with the existing admin model.
- **N-3.** Reports: no per-day cap per reporter (pre-existing for every kind). One open report per person per club
  bounds it; a cap would be a feature.
- **N-4.** `approve_ownership_transfer` (0136) does not check whether the recipient is suspended. It is an
  admin-mediated decision, and deletion removes roles first (D2: the transfer closes as stale).
- **N-5.** Portal P5 (L-5) above.
- **N-6.** The legal-only build still contains the app's code for other pages: unreachable (every other path answers
  307), with no keys or values.

## 8. Outstanding decisions (Paul)
1. Full legal name, postal address and governing law for the legal pages; then legal review.
2. Whether to fix N-1's wording now (a one-line text change), or leave it.
3. Every authorization in §9.
4. Closed test:
   - a staging owner account for the demo clubs;
   - a contact phone shown on them;
   - adding `matchslot://auth-callback` to staging's redirect list.

## 9. Ordered authorization checklist (staging; full texts in `C3-RELEASE-SEQUENCE.md`)
1. AUTH-1: fast-forward `int/pilot-26nov-staging` 58318699 → final C3.
2. AUTH-2 to AUTH-5: a verified backup at the current stage, then 0150, 0151, 0152 and 0153, each with its own phrase.
3. AUTH-6: `stage_attest`, expecting staging=0153, contiguous, 145 applied.
4. AUTH-7: website W3 to staging-web, with `ADMIN_NOTIFY_EMAIL=courtbook.contact@gmail.com`.
5. AUTH-8: `deployed_accept`, then Paul's manual check.
6. AUTH-9: stage record R on int.
7. Aux AUTH-10: the 0.9.0 staging update from R.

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
