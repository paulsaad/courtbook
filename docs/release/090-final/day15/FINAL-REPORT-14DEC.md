# MatchSlot 0.9.0 — full-day final convergence: report (Main, Monday 14 Dec)

**Not ready for the production pilot.** Ready for independent review of one proposed revision. Nothing was merged,
frozen, deployed, promoted, activated or configured. Aux's branches were not modified.

## A. Executive summary

1. **One integrated revision is proposed:** `prep/090-final-6` (#481), head and tree in §B. It is #477 plus three
   separately identifiable inputs: test/tooling (`qual/090-day15`, #480), website reception and visual corrections
   (`web/090-reception`, #479). **No database draft, migration, RPC contract or rule changed**: drafts `8e2f2d37`,
   migrations `c986c569`, fingerprint **`ae0d9b0491245be5e59a8613edd449c6`**, as #467/#477.
2. **Aux's 0144 finding was right** and is corrected: the club090 suites now build the final stage (draft 0144 last)
   by default and refuse to run otherwise. All **60 suites re-run at the final stage: 60/60** after three
   explained first-pass failures (§E). The 13 Dec "57/57" did not record its stage and is **not** claimed as final-stage evidence.
3. **The website now has the four missing reception functions** (staff notes, shortening, end-of-day staff close)
   **and the player's side of desk proposals**, which was a real cross-platform gap: a time proposed from the app was
   invisible to a player who uses only the website. Only existing qualified contracts are used.
4. **Two defects found and fixed on the website:** (i) a refused court reopening was reported as "Saved" (same class
   as Aux's G1); (ii) every club-workspace page ran sideways on a 320 px phone and at 160–200 % text — and the
   responsive test **could not detect it** on phones (its measure was always 0). Both fixed, both with failing-then-passing evidence.
5. **Release-gate gap reported to Aux:** his `expected-delta.sh` passes an extra unreviewed migration and an edited
   applied one (rehearsed). Main's promotion verify now refuses both.
6. **Push monitoring at $0:** recommendation Healthchecks.io (covers stopped sender, failures, stuck queue and
   deliberate disablement). Nothing configured.
7. **Joint trial with Aux's #478** merges with one known conflict; lost-response files unchanged. Not frozen.

Shortest safe route and Paul's decisions: §M and §N.

## B. Revisions and inputs (exact)

| Item | Branch / PR | Head | Notes |
|---|---|---|---|
| **Proposed integrated revision** | `prep/090-final-6` / **#481** | `4e2ebc6d` (full hashes at the end) | = #477 `5c2a0523` + #480 + #479 |
| Website + server corrections | `web/090-reception` / #479 | `6cccad7c` | base `web/090-polish` `fceb9f4d` (#475) |
| Tests, tooling, docs | `qual/090-day15` / #480 | `2aebdc3b` + this report | base `qual/090-overnight` `705f6067` (#476) |
| Joint trial (proposal only) | `joint/090-day15` / #482 | `377c8a80` | prep-6 + Aux `aux/090-final-prep` `5037e369` (unmodified) |
| Preserved | #477 `5c2a0523`, #475 `fceb9f4d`, #476 `705f6067`, #472 `b23ca75e`, #467 `852f69d32b025003bf696f17248fbe9030c7e428`, #471 `bb11ec58`, #470 `3756b052`, #466 `2df29321`, #468 `b64658ef` (isolated) | unchanged | |
| Aux inputs | #478 `5037e369` (app code `c47bc0e6`, tree `eea30b63`); #474 `a608ea4b`; p12 `65d06c92` (code `fa0759b7`) | unchanged | |

**What differs from #477, all of it (WS3):** 20 files under `src/` — **14 code files** and 6 test files — plus
test/tooling/docs. Code: `src/lib/desk/reception090.ts`, `src/lib/reschedule090.ts`,
`src/app/staff/[slug]/ReceptionPanels.tsx`, `DayCalendar.tsx` (sheet wiring, block removal, view switch wraps, list-view
truncation), `money/page.tsx` (staff close), `bookings/page.tsx` (toolbar wraps), `team/page.tsx` (table scrolls inside
its card), `bookings/[id]/page.tsx` + `RescheduleProposal.tsx`, `me/page.tsx` + `me/BookingsTabs.tsx` (notice; pill
wraps), `club/[slug]/PlayerGrid.tsx` (Unavailable), `components/club/PortalShell.tsx` (tabs and header wrap),
`components/ClubSettings.tsx` (time inputs `min-w-0`). Every one is explained in §C. `vercel.json`, drafts and
migrations are identical to #477. Nothing else.

**Release-input register (WS2)** — what enters the release tree:

| Input | Status | Enters release tree | Separate until activation |
|---|---|---|---|
| Backend 14 drafts (#467) → 0136–0149, manifest order | qualified at final stage | yes (promotion step) | — |
| Website 0.9.0 club workspace + A+ (#470, #475) | qualified | yes | — |
| c10 push monitor code (#471) | in prep-5/6; inert while push off | yes (inert) | monitor choice D3 |
| #479 reception + fixes | new today, tested | yes if D2 | — |
| #480 tests/tooling | new today | repository only, no runtime | — |
| #468 push schedule (vercel.json) | prepared | **no** | push activation |
| #466 B2 backups | proposal | **no** | Paul's B2 steps |
| #360 photo-screening correction (in #467) | qualified | yes (uploads paused server-side) | photo activation |
| Aux's app (#478) + privacy page OpenFreeMap text (`src/app/privacy/page.tsx`) | Aux-qualified | yes, through the joint merge | push/photos/payments switches off |
| Review merge commits (#464 #469 #472 #477 prep-6, joint) | review trees | **never merged as such** | — |

Superseded: every earlier prep tree (#464, #469, #472, #477) is superseded by prep-6 once reviewed. Integrating an
earlier revision is made impossible by the staging workflow itself: each 0.9.0 file is checked against the manifest
**and** against the exact `expected_sha` Paul names (§J).

## C. Findings (material only)

| # | Severity | Object | Problem | Consequence | Correction | Regression evidence (new today) |
|---|---|---|---|---|---|---|
| F1 | **High** | `DayCalendar.tsx` block removal | A delete refused by the row rules deletes nothing and returns no error; the page said "Saved". For a member removed meanwhile the block also vanished from view and was reported as removed | Staff believe a court is open when it is not | Delete returns the row; none → re-read; still there → "The block was not removed"; hidden → `my_clubs` read before saying anything (as Aux #478) | 4 tests; 2 planted defects caught |
| F2 | **High** (cross-platform) | website | No player side for desk proposals (`my_reschedule_proposals`, `accept_reschedule`, `decline_reschedule`) | A proposal made from the app was invisible to a website-only player until it expired | `/me` notice + booking page box; original booking shown until the server says accepted; lost answer never "accepted" | 6 component + 2 logic tests; control "lost answer = accepted" caught |
| F3 | Medium | website reception | Notes, shortening and end-of-day staff close existed only in the app | Daily operations depended on the device | Added with the same contracts and words as the app (§D) | 10 + 8 tests; 5 controls caught |
| F4 | Medium (accessibility) | `PortalShell.tsx` (tabs and header row), `DayCalendar.tsx` (view switch), `staff/[slug]/bookings/page.tsx` (toolbar), `me/BookingsTabs.tsx` (status pill), `ClubSettings.tsx` (time inputs) | Rows that could not wrap: every workspace page 360–362 px on a 320 px phone and 571–714 px at 160–200 % text; My bookings 35 px and club settings 3 px | Sideways scrolling; buttons and sheets cut off at large text (seen in the WS25 screenshots) | each row may wrap (`flex-wrap` / `min-w-0`); nothing else | Scan before: 27 page/size pairs wide; the corrected check then failed 5, then 1 (team table), then 1 (axe: scroll area not focusable); final: **349/0** |
| F5 | Medium (test quality) | `web_e2e/a11y_responsive.mjs` | On a phone context `innerWidth` grows with the page, so `scrollWidth − innerWidth` was always 0: the 200 % check could not fail | F4 passed CI for days | Measure against the device width; new 320 px phone pass over every page | Run on prep-6 (§E/§G) |
| F6 | Medium (harness) | `club090/build.sh` | Default build omitted draft 0144 (Aux) | Suites ran one step before the final stage | Final stage by default; stage recorded; `run_all.sh` refuses otherwise | 60/60 at `ae0d9b04` |
| F7 | Medium (gate) | Aux `scripts/release/expected-delta.sh` | Passes an extra `0150_*.sql` and an edited applied `0135_*.sql` after promotion | An unreviewed schema change could ride along on the app side | Reported to Aux (#478 comment); Main's `promote_090.sh verify` now refuses a changed 0001–0135 (it already refused extra numbers) | Rehearsed: exact PASS, edited FAIL, extra FAIL |
| F8 | Low | `PlayerGrid.tsx` | Staff blocks were labelled "Booked" | Misleading; implied a customer | "Unavailable" unless every overlap is a booking; legend "Booked or unavailable"; no new field | 1 test |
| F9 | Low | `booking_safety_ws5` B4 | Clock-dependent fixture collided with an earlier booking (exclusion constraint) | False failure in the afternoon | Uses a court free at that time | 41/41 |
| F10 | Low | stage-compat (CI) | My first version called `rpc(fn, …)` through a helper: one unreadable call | CI failure | Calls written out by name | unresolved sites back to 19, all reviewed |
| F11 | Info | numbering | "0144" means two different files | Confusion (found in my own comment) | Always: **draft 0144 = helper grants = final 0149**; **final 0144 = shorten_booking (draft 0148)** | comment corrected |
| F12 | Info (my error) | today's commits, comments, PR texts, the Aux comment | I dated today's work "15 Dec"; today is **Monday 14 Dec** | Wrong dates in the record | Comments, docs and PR texts corrected; commit messages and the posted Aux comment keep the wrong date (not rewritten); branch names `qual/090-day15`, `joint/090-day15` kept to avoid churn | — |
| F13 | Info | `photoPreapproval.test.tsx` round 4 (0.8.0 app tree in Main's branches) | Failed once in CI "Mobile checks" on #481 `c0ce886b`; the same `mobile/` tree (`12cdb536`) passed on `06b57df8` | Intermittent test in the app tree Main carries unchanged | Not mine to change (Aux's app; the release app is Aux's tree) | re-run: **success**; recorded as intermittent |

## D. Website / app parity (WS5, agreed matrix basis: Aux's `CLUB-OWNER-PARITY-090.md` r2)

| Capability | Website | App | Status |
|---|---|---|---|
| Calendar, walk-in, move, cancel, arrivals/no-show | yes | yes | full |
| **Staff notes** | **added (#479)** | yes | full |
| **Shorten** | **added (#479)** | yes | full |
| **End-of-day staff close** (read only) | **added (#479)**, money page | yes | full |
| Desk *propose* / withdraw a new time | no | yes | website gap, **deferred**: the desk moves directly; proposals need a court/time/validity picker and an open-proposals list — a new screen, not a correction |
| **Player accepts/declines a proposal** | **added (#479)** | yes | full |
| Close / reopen a court; weekly closures manager+ | yes (F1 fixed) | yes (#478) | full; database suite 20/20 |
| Cancel after check-in (manager+) | yes | no | app gap G2 (later, Aux) |
| Owner closes another's drawer; owner money entries; club-wide balances | yes | no | app G3/G4 (later) |
| Prices, courts, settings, coaches, logo | yes | read only | website by decision D6 |
| Several clubs | yes | yes | full |

Auto-refresh (WS42), stated exactly: the website's staff calendar asks `desk_day_version` every 3 s while open and
visible; the workspace re-checks membership every 60 s; staff notes and the money page are read when opened; the
player's proposal box is read when the page loads (the app re-reads every 60 s). Nothing is real-time; a stale screen is
refused by the database (seen times, expected price, ledger version).

## E. Final database qualification (all at the final stage, draft 0144 last, `ae0d9b04`)

| Evidence | Result | New / previous |
|---|---|---|
| club090 suites, `run_all.sh` | first pass 57/60; B4 fixture (F9) → 41/41, libfaketime absent locally (installed) → PASS, portal a11y on a tree without #475 → **portal on prep-6: 143 checks, 0 failed** | new |
| `closure_permissions_ws7.sh` | 20/20; controls recdelete, anyone (delete+read), series1 caught | new |
| `interactions_ws11.sh` | 8/8 (payment vs shortening both orders; acceptance vs cancel both orders; shortening vs stale proposal; staff close reconciled; no overlap); every race proven waiting on a lock | new |
| Planted-defect controls (`controls/run.sh`, now incl. the 3 closure controls) | **75 of 75 caught**, 0 not applied | re-run today |
| Core suite (`supabase/tests/run.sh`, final stage) | **407 checks, 0 failures** (run three times today on prep-6) | new |
| Browser journeys + 8 controls, **final head `4e2ebc6d`** | **764 ok, 0 FAIL** (13 journeys; a11y_responsive now 349 incl. the 320 px pass); **8/8 controls caught** | new |
| Website unit tests | 2475 passed, 1 skipped (prep-6 `525f55ba`); CI `web` (tsc, eslint, vitest, build) green on the final heads | new |
| GitHub CI on the final heads | #479 `6cccad7c`, #481 `4e2ebc6d`, #482 `377c8a80`: web, layout, checks (Mobile checks), browser-journeys **success**; database-regression success where finished; **stage-compat failure is the by-design one**: the 0.9.0 website/app calls functions that do not exist at staging's deployed 0135 ("REGRESSION for the role the call uses: 0"; every unresolved call reviewed) | new |
| Manifest | 14/14 drafts sha256 = manifest; reviewed order; Aux's reviewed table identical | re-verified |

## F. Security and booking safety

- Closing/reopening (WS7/WS8): owner, manager, receptionist yes; player, other club, anonymous, revoked no (0 rows,
  block stays); weekly closures manager+; one weekly date by reception; closing over a booking refused; two staff at
  once → exactly one removal. Database: `staff_block` rank 1, delete policy rank 1 **and** read policy rank 1 (either
  alone keeps a player out). An unauthorized removal is never reported as successful on the website (F1) or the app (#478).
- New interactions (WS11/WS12): no double-collection after shortening; no move of a cancelled booking; a proposal made
  for an older booking cannot apply.
- Authorization of the new website calls (WS13): every one goes through a qualified function with its own rank check;
  the website hides nothing the database allows and offers nothing it refuses (notes: rank ≥ 1; shorten: rank ≥ 1;
  staff close: receptionist own row today, manager 93 days, owner any; proposals: the booking's player only).
- Lost-response gate (WS15): `verify-lost-response-files.sh` UNCHANGED on the joint trial; the four files are app files
  and are not in Main's trees (Main trees report CHANGED because they carry the 0.8.0 app; this is not a regression).
- Beirut time (WS20): money window at exact instants PASS (with libfaketime), staff close uses the club day; Aux's clock matrix stands.

## G. Visual package

Known limitation (not fixed, minor): with **200 % text**, opening a booking from the calendar's *list* view widens the
layout to 555 px while the sheet is open (the grid view is fine). Found by the screenshot probe; left for the next patch.


`MatchSlot-090-day15-screens.pdf` + `.zip`: the actual prep-6 build, synthetic data, populated (desk bookings, a
closure, a payment, a staff note, an open proposal). Phones (iPhone 11, A17), 135 % and 200 % text, 320, 768, 1024, 1440.
Shared visual spec (WS21): mobile staff header dark emerald; website admin header light; logo proportions fixed;
ticket notches 14 px on mobile accepted; website "cedar" is the notification red (badges/urgency only, on white) — a
proposal is emerald, not red.

## H. Push monitoring — see `PUSH-MONITORING-RECOMMENDATION-090.md`. One recommendation: Healthchecks.io, $0.

## I. B2 (#466) — R1–R9 unchanged from `B2-EVIDENCE-090.md`; prices re-checked today: storage $6.95/TB/month,
first 10 GB free, uploads and Class A–C calls free, downloads free to 3× stored. Cost (WS31): pilot (≈10 MB dump × 36
kept) ≈ 0.4 GB → $0; growth (200 MB × 36 ≈ 7 GB) → $0; 1 GB × 36 = 36 GB → ≈ $0.18/month. "$0" is a **free
allowance, not a guarantee**; a $0 cap makes a cost appear as a refused upload, which must then be noticed.

## J. Promotion register — `PROMOTION-REGISTER-090.md` (every action, gate, stop condition, recovery). Today's change:
`promote_090.sh verify` refuses a modified applied migration (0001–0135, blob list `9d690edf56c022ce`).

## K. Joint integration — `joint/090-day15`: one conflict (`m1_0126_verify_cases.sh`, Main's side, as Aux recommends);
`mobile/` = Aux's `63611526`; lost-response UNCHANGED; the website gains Aux's privacy text for the map. Not frozen.

## L. Blockers before the pilot

1. Independent review of #481 (and #479 specifically: new user-facing code).
2. Aux: close F7 in `expected-delta.sh`.
3. Paul's decisions D1–D6 (§N).
4. Staging promotion, staging verification, app builds, physical acceptance — none started.
5. Push stays off until a monitor is chosen and configured; photos and online payments stay off.

## M. Shortest safe route to staging

Review #481 → freeze → promote (verify) → staging backup → 0136…0149 one by one with phrases and `expected_sha` →
fingerprint → staging verify → deploy staging website → 0.8.0 transition check → Aux builds → physical acceptance.
Every arrow is a separate authorization (`PROMOTION-REGISTER-090.md`).

## N. Paul's decisions and actions (one list) — see `OWNER-STEPS-090.md`

O1–O5 read-only checks (15 min); D1 approve review of #481; D2 accept #479; D3 Healthchecks.io for push; D4 B2 steps;
D5 staging backup cadence; D6 release authorizations, one at a time.

## HASHES (review head before this report's own commit)

| Branch | Head | Tree |
|---|---|---|
| `prep/090-final-6` (#481) | `4e2ebc6d8cde6822c3cf0223fa0f27c23f04c529` | `7f2d6badbd351cdebcc40e1bd743fe4be1bf6478` (src `d45bd7e9`, drafts `8e2f2d37`, migrations `c986c569`, vercel.json `55c07ba3` = #477) |
| `web/090-reception` (#479) | `6cccad7cc1b93e841a0e69859f2e382816e50c72` | `2b3746a1` |
| `qual/090-day15` (#480) | `2aebdc3b1ef92b9758f5e3e132b10b1e45250625` + this report | `580b8f72` |
| `joint/090-day15` (#482) | `377c8a80446383f0f2e64ae22d7c26dd137e22b9` | `cc1b1c00` (mobile = Aux `63611526`; lost-response UNCHANGED) |

The commit that adds this report to `qual/090-day15` and its merge into prep-6 change `docs/` only; the release code
(`src/` `d45bd7e9`) and the backend are as above.
