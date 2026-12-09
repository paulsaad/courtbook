# Release allocation, migration sequence and integrated candidate (7 Dec, §6–§9)

> **Superseded on recovery (F-UD1, 9 Dec):** wherever this document says to roll the website back first, that applied only before 0126. After 0126 (M1 restrict) the pre-M1 website is never served again: undo 0127–0130 with the current M1-switched website kept, and never set `NEXT_PUBLIC_DESK_LEGACY_BOOKING` or `NEXT_PUBLIC_UNQUOTED_BOOKING`. See `0136-AND-RECOVERY-9DEC.md` and the authorization register.

Status: **proposal for independent review**. Nothing here is merged, migrated remotely, deployed, configured or activated.
The integrated candidate is the local branch `int/080-7dec`, pushed as a draft for review only. It is not a release branch.

## §6 Release allocation

| | Release | Contents (PRs) | Migrations | Website | App (Aux) | Gate |
|---|---|---|---|---|---|---|
| **A** | 0.8.0 core | **#314** base: 0123 booking confirmations, 0124 push infrastructure, read rules (#310), admin dashboard D9 (#311), M1 (0125/0126).<br>**#326** candidate 2: P-316 immediate confirmation recovery, P-318 read-rules content.<br>**#352** review fixes: the push-token rule, folded into 0124 here; 0125's undo; confirmation fault tests | 0123 → 0124 → 0125 → **website switch** → 0126 | read rules, admin dashboard, M1 switch | candidate 6 (#345) or later, with push | review of #326 + #352; Paul's phrases per migration |
| **B** | pilot safety and performance | 0127 cutoff protection (#323, wording #328); 0128 walk-in ids (#325); 0129 availability (#327, #339); 0130 price acceptance (#350); `/pay` wording after a hold ends (#338); a11y fixes (#348) | 0127 → 0128 → 0129 → 0130, **all four before the B website** | Courts list (frozen listing, three times), walk-in ids, price acceptance | #351 (P0 price acceptance), availability | review of #350, #325, #339, #328; Paul's decisions B1–B3 below |
| **C** | photo activation | #344 Google Cloud read-only check; #312 keyless screening (WIF); Vision configuration; controlled activation | none new (0117 applied on staging) | — | — | Google Cloud configuration verified **against the real project**: not done |
| **D** | club management | #321 roles and invitations; #335 reception money | **not integrated** | — | — | product decisions RM0–RM10, C0–C4; not approved |

Not product releases (tests and tools only), but in the integrated candidate: #338, #340, #341, #343, #347 and #349.

**Why B is not folded into A.** A is reviewed and close to staging. B adds four migrations, each with a website dependency, and the P0 price fix. B still needs its own review round.

Everything in B is additive. With A on staging, B's migrations break nothing that A's website uses: `hold_slot`, `book_at_desk`, `staff_book` and `club_day_slots` are unchanged or behave the same. The B website must not be deployed before B's migrations: it fails closed (0128, 0130) or breaks the booking page (0127).

## §8 Migration sequence (final numbers)

| # | Migration | Release | Preceded by | Undo | Website dependency |
|---|---|---|---|---|---|
| 0123 | booking confirmations (with P-316 immediate recovery) | A | 0122 | `0123_down.sql` (refused while a confirmation waits) | none |
| 0124 | push infrastructure + read provenance (**the #352 token rule folded in**) | A | 0123 | `0124_down.sql` (refused once a device registered in the last day) | none (inert until push activation) |
| 0125 | M1 expand | A | 0124 | `0125_down.sql`, **only before the switch**; now also removes the admin support audit (refused while it holds a row) | the switch website needs it |
| — | **website switch (M1)** | A | 0125 | redeploy the previous website | 0126's preflight checks the served website (`m1-served-website.mjs`) |
| 0126 | M1 restrict | A | switch deployed | **none by design**: `0126_forward_fix.md` | — |
| 0127 | cutoff protection | B | 0126 | `0127_down.sql` | B website reads `bookings.cancel_cutoff_hours`: **0127 first** |
| 0128 | walk-in request ids | B | 0127 | `0128_down.sql` (new; roll the website back first) | B website refuses walk-ins without it (`NEXT_PUBLIC_DESK_LEGACY_BOOKING`) |
| 0129 | availability | B | 0128 | `0129_down.sql` (new; restores `club_day_slots` exactly) | falls back by itself (reads only) |
| 0130 | price acceptance | B | 0129 | `0130_down.sql` | B website refuses to book without it (`NEXT_PUBLIC_UNQUOTED_BOOKING`) |

**Files (sha256, first 16).**

| migration | hash | undo | hash |
|---|---|---|---|
| 0123_booking_confirmations.sql | c2eee0851880eb31 | 0123_down.sql | 98f38bf7e3b03325 |
| 0124_push_infrastructure.sql | a7256a44b05ee5a1 (token rule folded in; candidate 2 had 255ea3798ecfe4df) | 0124_down.sql | d44450c47cfc9c95 |
| 0125_m1_expand.sql | 364c0798c5d3cd9b | 0125_down.sql | 1f6fe78c42e6b231 (admin audit added) |
| 0126_m1_restrict.sql | fa973f52861563b1 | 0126_forward_fix.md | — |
| 0127_booking_cutoff_snapshot.sql | 687ba31a536f6fd5 (header wording only; candidate 2 had 679ab920dc00e15a) | 0127_down.sql | 860dadee5b242e13 |
| 0128_staff_book_requests.sql | bcfd384ef24c8253 | 0128_down.sql | b5ed31cc41bb760d |
| 0129_availability_api.sql | 58b21fe57054eae9 | 0129_down.sql | 38fff8bb0348555d |
| 0130_price_acceptance.sql | d9eda83114a499e2 | 0130_down.sql | 437d056159ca8779 |

**Numbers.**
- The token rule was a separate 0131 on #352. Applied after 0130, it would have put an A fix behind B. 0124 is on no remote database (staging is at 0122), so the corrected function is carried in 0124 itself. The A release is 0123–0126 and B is 0127–0130, with no gaps.
- Staging is at 0122, so none of these numbers has been used anywhere. The numbers are final once this allocation is accepted.

**No unapproved migration can be applied by accident.**
- `staging-db.yml` refuses every migration ≥ 0099 that has no reviewed step. 0127–0130 have none yet.
- `live-db.yml` accepts only its listed steps, up to 0112.
- Both are checked by `supabase/tests/migrations/sequence.sh` (G).
- Each of 0123–0126 already needs its own authorization phrase on staging.
- Before B can be applied, each of 0127–0130 needs a reviewed step: a read-only preflight and postcheck, plus its own phrase. That work is listed for Paul to approve (§10). It is not done here.

**Interruption and recovery at every boundary** (`supabase/tests/migrations/sequence.sh`, local, executed; 41/41). Setup: a database at 0122, with seed and synthetic data (114 bookings, 4 payments, 50 profiles, games and messages). Each of the eight migrations is run through these checks:

| Check | What happens | Required result |
|---|---|---|
| I1 | a planted error after the last statement | rolls back whole: the schema fingerprint and data digest are unchanged, and nothing is recorded |
| I2 | the session is terminated mid-run | nothing applied |
| R1 | applied after both interruptions | bookings, payments, profiles and games unchanged |
| R2 | undone, then re-applied | the undo restores the schema exactly; the re-apply gives the same schema as R1 |

0126 has no undo by design; its forward fix is documented. The website switch is the boundary between 0125 and 0126.

**Finding (fixed):** `0125_down.sql` claimed to restore 0122 exactly, but left `m1_admin_support` and `admin_support_access` in place. It now removes them, and refuses while the audit holds a row. The fix is on #352 (f97cad1c) and in the integrated candidate.

## §7 Integrated local candidate

Branch `int/080-7dec`, based on **cand/080-2 (#326) cba52661**. Sources merged, with the head of each:

| PR | branch | head |
|---|---|---|
| #328 | docs/contract-v1 (contract, 0127 wording) | e6cd603f |
| #352 | fix/review-findings-7dec | cb10a3e7 |
| #341 → #340 → #338 | ops/health-checks → tools/synth-data → test/payment-simulator | 757fb315, 4dedd6aa, 2cdfb447 |
| #339 → #327 | feat/availability-web → feat/availability-api | 592a3ab2, 58673116 |
| #350 | fix/price-acceptance | 6371def7 |
| #347 | test/route-access | 7bcac8a2 |
| #348 | test/a11y-responsive | d4ae74b4 |
| #349 | docs/launch-readiness | efa2d904 |
| #343 | rehearsal/club-onboarding | be12bc04 |
| #344 | docs/gcloud-readonly-check | 463e123d |
| #325 | fix/walkin-request-id | eb197a54 |

**Not merged:**
- #321 and #335 (D, unapproved).
- #336 (status register docs).
- Aux's app candidates: the app is verified against this database through the contract fixtures and stage-compat.

**Conflicts and how they were resolved.** No other branch's fix was reverted.
- `ci-suites.txt`: union of both sides.
- `web_e2e/run.sh`: one journey list (union). Controls:
  - `staff_book_req` (0128);
  - `reserve_quoted` (0130), in place of `book_at_desk`, which now runs inside it;
  - `desk_request_outcome`;
  - `route_access`;
  - the price-check control.
- `run.sh` I6: one public RPC list, with the 0129 and 0130 additions.
- **#348 / #325 overlap (staff calendar):** no textual conflict. #348's a11y changes to `DayCalendar.tsx` and #325's walk-in changes merged cleanly. Both suites ran on the result: `a11y_responsive` and `walkin_ids`.
- Integration-only commits:
  - the push-token rule folded into 0124;
  - `0128_down.sql`;
  - `0129_down.sql`;
  - `sequence.sh`.
