# MatchSlot 0.9.0 — A+ implementation review package (Main, 13→14 Dec)

Nothing was merged, promoted, frozen, migrated, deployed, built, published, configured or activated. Aux's branches
untouched (two PR comments on #462).

## 1. Revisions
| PR | Branch @ head | Role |
|---|---|---|
| #470 | `web/090-a-plus` @ `3756b052` (base #469) | the website A+ implementation; functional parity in its own commit |
| #471 | `club/090-c10` @ `bb11ec58` | backend/server successor of #467: push sender monitoring, photo staging acceptance |
| #472 | **`prep/090-final-4` @ `b23ca75e`** | **intended integrated website + backend revision** (DO NOT MERGE as a whole) |
| #466 | `ops/backup-b2-proposal` @ `2df29321` | B2 package for independent review (§9: R1–R9) |
| #468 | `ops/push-schedule-090` @ `b64658ef` | one-minute schedule, isolated until push is authorized |
Preserved unchanged: #458 `983b821b`, #461 `a8a690c7`, #459 `9343452f`, #453 `f801867c`, #463 `93a24f0b`, #464 `b1e7ddf9`,
#467 `852f69d3`, #469 `8968b048`, #465 `6e0600f8`.

**Backend fingerprint preserved:** `ae0d9b0491245be5e59a8613edd449c6`. The `supabase/`, `.github/` and `mobile/` trees of
`b23ca75e` are byte-identical to those of `2e6900b9` (qualified on 13 Dec): `ab319578…`, `5e6cfe14…`, `12cdb536…`. Only
`src/` (website) and `docs/` changed.

## 2. Clarification: #360
The photo-screening change (#360, `1213761f`, removes the API-key fallback) was **not merged on GitHub**: PR #360 is still
open and unmerged. I merged it **locally into my own branch** `club/090-c9` as commit `e286497e`, pushed as part of that
branch (#467) and therefore present in #469 and #472. No GitHub PR merge into `int` or `main` happened. My earlier word
"merged" meant that local branch integration; I should have said so.

## 3. Website implementation (approved Direction A+)
- **Tokens:** page `#F0F3F2`; ink `#141E19`; muted `#4B5752`; subtle `#626E69`; hairline `#E1E7E4` + soft shadow on cards;
  notification red `#D9252A` (badges, unread, urgency on white only); `#FF0000` only for slogan separators; headings 600;
  chips radius 10, selected = emerald tint + emerald ink; selections emerald, never black.
- **Brand:** original emblem and official FIND • BOOK • PLAY kept. Home 64/24/12 (fixed size; below 360 px it moves under
  the Bell and Messages buttons), desktop bar 64/24, staff/admin 36/18 (emblem alone in the crowded admin phone bar below
  380 px).
- **Icons:** Phosphor 2.1 path data (MIT), filled for the active tab; equipment sports icons (same paths as the app).
- **Components:** A+ booking ticket (emerald stub + notches) on the booking page, Home's next booking and My bookings;
  date strips (emerald square, red dot today); club header (logo, segmented Book / Games / Coaches / Info); game card;
  tab bar without the red bar; no text below 12 px (badges 11 px Bold).
- **Functional parity (separate commit `1e0b1225`):** Report this game (existing `report_content` 'game', not for the
  organiser, as the app) and report rows; club logos (Courts, club header, staff picker; initials fallback); profile
  photo status "Profile photos are not available yet." while uploads are off.
- **Defects found and fixed during the screenshot pass:** a hidden month label widened the club page (a11y_responsive);
  the booking panel's courts ran off the screen at large text; Messages lit the Bookings tab (pre-existing); the admin
  phone bar was 1 px too wide in CI.
- **Unchanged:** five signed-in tabs, every workflow and control, authorization, booking quote/price acceptance, fees,
  cancellation, pay-at-the-club wording, English left-to-right with Arabic content rendered correctly, Western digits,
  light appearance only.

## 4. Push and photos
- Android channel mapping (`c96b067e`) in the tree; #468 isolated.
- **Scheduler monitoring prepared** (`28ac2dd9`): Sentry cron monitor `push-sender`; check-ins only once `PUSH_ENABLED=1`;
  `error` on a failed step or misconfiguration; a scheduler that stops entirely = missed check-in after 3 minutes; two in
  a row open an issue. Controls: 3 mutants caught. The alert rule is set at activation (Sentry plan allowance to check).
- Photos: in scope, uploads off, status line shown; staging acceptance plan `PHOTO-STAGING-ACCEPTANCE-090.md` (12 cases);
  production decided on its results.

## 5. Qualification of `b23ca75e`
| Check | Result |
|---|---|
| Website unit tests (vitest) | 203 files, **2436 passed**, 1 skipped (the GitHub-only "Chrome is available" check; the layout tests it guards ran) |
| tsc / eslint | clean / 0 errors |
| Core database suite, fresh environment, drafts in reviewed order | **407 checks, 0 failures** |
| Browser journeys (real website build + database API, fresh environment) | staff_calendar 19, walkin_ids 21, player_booking 29, courts_list 5, games 20, read_rules 12, admin_layout 3, price_acceptance 12, route_access 265, a11y_responsive 135, club_onboarding 13, coach_contact 187: **all pass, 0 failures** |
| Database matrix, controls, promotion, live path | tree-identical to `2e6900b9`: 57/57 suites, 72/72 controls, promotion 59/59 (Z1 = `ae0d9b04…`), live path 97/97, push 124/124, photo suites (13 Dec) |
| GitHub CI on `b23ca75e` | web ×2, checks, credentials, layout, browser-journeys: success; database-regression: success on the identical tree `3756b052` (running on `b23ca75e` at writing); stage-compat: the by-design failure only (MISSING 62, REGRESSION 0) |

## 6. Acceptance screenshots
`MatchSlot-A-plus-implemented-website.pdf` (15 pages) and the ZIP of 45 PNGs: the actual website at iPhone 11, Galaxy A17,
A17 at 135 % text, 768 and 1440, including the booking panel, staff and admin screens. Synthetic data; local build.

## 7. Open items
- **Aux:** the app's A+ implementation, re-attestation on `b23ca75e`, actual app screens including the styled map and the
  Stay in the loop card below the booking details, the matching photo status words.
- **Paul:** the joint visual review of the actual screens; B2 independent review (R1–R9); later each operational step.
- Push alert rule and photo console steps at their own authorizations.

## 8. Readiness: **NOT READY** for the freeze
The website and backend are implemented and automatically qualified. Not ready because the app's A+ implementation and
Aux's re-attestation are pending, the joint visual review of actual screens and an independent review have not happened,
and physical device acceptance has not started. December 23 remains the earliest freeze target.
