# 0.9.0 overnight final qualification: consolidated report (WS1–WS26, Main, 13→14 Dec)

**Nothing was merged, promoted, frozen, migrated, deployed, built, published, activated or changed in credentials or repository settings. Aux's branches were not touched.**

## A. Executive summary

**Completed:**
- WS1–WS26 except where a step needs Paul, Aux or a physical device (section G).
- New evidence was executed tonight on the final 0.9.0 schema (fingerprint `ae0d9b0491245be5e59a8613edd449c6`, unchanged).
- Earlier results are reused only where the code is byte-identical, and are labelled as such.

**New blocker:** none.

**Defects found and fixed tonight (all website or test-side; no database change):**
1. **Should-fix, fixed.** An ended session at Reserve said "check your connection"; it now goes to sign in (WS9).
2. **Should-fix, fixed.** Serious contrast failures on the Cancelled pill, hours errors and coach availability (WS4).
3. **Should-fix, fixed.** Staff calendar overflow of 76 px at 1024 px (WS3).
4. **Nit, fixed.** Broken-image boxes when a club photo is missing (WS3).
5. **Nit, fixed.** Truncated court and club on the ticket; booking-panel durations off-screen at 200 % text (WS3).
6. **Test defect, fixed.** `club090/test.sh` failed when a run straddled Beirut midnight; this is the M7/M7c/M12e failure Aux reported (WS21).
7. **Test-infrastructure defect, fixed.** The lost-response checker could pass after checking one file if its list was damaged (WS10).
8. **Should-fix before push activation (decision for Paul).** The proposed `push-sender` Sentry monitor cannot exist on the Developer plan: its one included monitor is used by `deletion-retry` (WS12).

**Overall:** website and backend **qualified on `prep/090-final-5` `dde4e91f`** (the final head adds only this report). The release as a whole is **NOT READY**: it waits on the mobile candidate's acceptance, the independent review, the joint visual review, physical tests and each operational authorization.

**Calendar correction:** **Wednesday** 23 December 2026 (not Friday) remains the provisional earliest freeze target, not a deadline.

## B. Exact revisions

| PR | Branch | Head | Role |
|---|---|---|---|
| **#475** | `web/090-polish` (base #470 `3756b052`) | `fceb9f4d` | website refinements + regression tests (draft) |
| **#476** | `qual/090-overnight` (base `b23ca75e`) | `60ff5bb6` + this report | test suites + documents (preparation; not a release input) |
| **#477** | `prep/090-final-5` | `dde4e91f` (+ this report) | review tree = #472 + #475 + #476 (never merge whole) |
| unchanged | #472 `b23ca75e`, #471 `bb11ec58`, #470 `3756b052`, #469 `8968b048`, #468 `b64658ef` (isolated), #467 `852f69d3` (incl. #360 as `e286497e`), #466 `2df29321`, #465 `6e0600f8`, #464 `b1e7ddf9`, #463, #461, #459, #458, #453 | — | preserved |

**Release inputs** (convergence §1):
- int `e7209cba` + `club/090-c9` + `club/090-c10` + `web/090-polish`;
- schema = `852f69d3` = `b23ca75e` (drafts and migrations byte-identical);
- **tonight changed only the website input** (`web/090-polish`).

## C. Findings

| # | Severity | Where | Problem | Consequence | Correction | Regression evidence |
|---|---|---|---|---|---|---|
| F1 | Should-fix (fixed) | `src/lib/playerDetails.ts` `missingBeforeBooking`; `BookSheet.tsx`, `PlayerGrid.tsx` | with the session ended, Reserve showed "Couldn't check your details. Check your connection" | the player retries forever; nothing booked (safe), but stuck | an ended session (none, 401/403, expired JWT) → sign in and back to the same selection; an unreachable auth server stays a connection error | 3 unit tests (control: without the fix 2 fail); `weak_network` W6 |
| F2 | Should-fix (fixed) | `staff/[slug]/overview`, `hours/HoursEditor`, `bookings/BookingsView`; `coaches/[id]` | axe *serious* colour-contrast: red text on the red tint 4.0:1; muted at 60 % | unreadable status for low vision | `#A51C20` on the tint (already the A+ cancelled ink); `text-subtle` | `a11y_responsive`: these pages added, 0 violations |
| F3 | Should-fix (fixed) | `staff/[slug]/DayCalendar.tsx` toolbar | at 1024 px (sidebar + side panel) the find/date/print/key row ran 76 px into the side panel | colour key over "Nothing on court" | the row wraps | `a11y_responsive` laptop width 1024 |
| F4 | Nit (fixed) | `club/[slug]/ClubEssentials.tsx` | a missing storage object showed the browser's broken-image box with alt text | looks broken | `ClubPhoto`: initials on tint, same box, named for screen readers | 3 unit tests |
| F5 | Nit (fixed) | `Ticket.tsx`, `me/BookingsTabs.tsx`, `courts/BookSheet.tsx` | court and club cut with "…"; "3 h" off-screen at 200 % text | hidden booking information | line-clamp 2; durations wrap | `a11y_responsive` 200 % pass |
| F6 | Test defect (fixed) | `supabase/tests/club090/test.sh` | D was SQL text re-evaluated per call; a run across Beirut midnight compared two days | false failures (Aux's M7, M7c, M12e) | D fixed once; a run waits past midnight | 63/63; explanation in commit |
| F7 | Test infra (fixed) | `docs/release/ws7/verify-lost-response-files.sh` | with its expected list cut to one line it reported UNCHANGED | a false "acceptance carries over" | must check exactly 4 files | self-test 10/10 (old script: exit 0 in that case) |
| F8 | Should-fix before push activation | `src/lib/push/monitor.ts` (#471) | a second cron monitor is impossible on Sentry Developer | no "scheduler stopped" alert | Paul chooses A (Team + PAYG), B (`/api/health` push condition on the existing uptime monitor, $0) or C (Healthchecks.io) | `PUSH-MONITORING-SENTRY-090.md` |
| F9 | Should-fix (doc, fixed) | `docs/push/PUSH-ACTIVATION-ROLLBACK-090.md` | rollback did not mute the push monitor | a deliberate stop would alert as "missed" | step added | — |
| F10 | Nit | `clubs_map_point_pair` (`NOT VALID`) | old rows never validated (lat without lng) | a half point on an old row | read-only check before go-live; no migration now | `MAP-LOGOS-TIME-DR-090.md` |
| F11 | Nit | `record_reception_payment` | another club's booking answers `forbidden`, a non-existent id `not_found` | existence hint for an unguessable UUID only | none proposed | WS5 B10 |
| F12 | Nit (wording) | website player grid | a closure shows as "Booked" (`public_occupancy.kind` ignored) | slightly wrong word | align on "Not free" with the app, after the joint review | convergence §3 |
| F13 | Should-consider (performance) | `src/instrumentation-client.ts` | the async Sentry chunk is ~143 KB gzip (Replay code included though replays are off), downloaded on every page | competes for bandwidth on slow links after first paint | load it after the page is idle, or a lighter SDK entry: post-freeze, measured | WS8 table |
| F14 | Should-consider (layout shift) | `HomeClient` (AreasQuestion inserted above games after load) | CLS 0.119 on signed-in Home under throttling (threshold 0.1) | games card jumps once | reserve space or move the question below: post-freeze | WS8 |
| F15 | Documented finding | backups (plain SQL) | a `data.sql` cut at a line boundary restores with no error | a silent partial restore | the checksum and count comparison (already in `db-backup.yml`) are mandatory | WS18 D5 |
| F17 | Nit (test environment) | `web_e2e/run.sh` route_access control | a fixed slot (day +9 09:00) collides with a core database built on an earlier day | the control cannot run (it reports NOT CAUGHT) | rebuild the core database the same day; later, pick a free slot | caught after the rebuild |
| F16 | Accepted limitations (unchanged) | offline devices and in-flight requests at revocation; at-least-once push delivery; OpenFreeMap has no SLA | — | as accepted earlier | — |

## D. Qualification evidence

**New tonight** (executed on the final schema; local and synthetic unless said):

| Area | Result |
|---|---|
| **Booking safety** (WS5) | `booking_safety_ws5`: **41/41**. Different-length overlaps (1 of 3 wins; touching slots both win); manipulated price ×5 refused, nothing written; player+desk cancel (one wins, slot reusable); start = now refused; 6 h at desk moves no money; one token ×5 → one booking; one payment id ×5 desks → one row; void ×3 → one; drawer close ×3 → one; payment during cancellation serialised; refused money calls write nothing. **Controls:** noquote caught (5 checks fail), nopaydedupe caught (2 fail; the seen-revision check still blocks the duplicate row: defence in depth) |
| **Security** (WS6) | schema audit: 0 SECURITY DEFINER without a fixed search path; **86/86 tables RLS**; 467 definer functions, none owned by a non-superuser; every flagged function explained (stubs `move_needs_reload`, admin-gated, legacy-gated). **Probes 43/43** refused as authorization refusals (player: roles, others' profiles, ledger/drawers/access log/notes, every staff RPC, others' bookings, chat outsider read/post/impersonate, courts, prices, publish; blocked coach self-unblock; anon: profiles, bookings, staff RPC; cross-club ×9; receptionist rank ×3). **Controls:** rolesguard caught, crossclub caught |
| **Concurrency and load** (WS7) | 30 min, desk (sustained `mixed`) and multi-club players **at once** on one scratch DB. **Desk:** 48,139 operations, 39,302 OK, the rest business refusals, **0 unexpected, 0 deadlocks**, 93 invariant checks 0 failures, p50/p95/p99 7/31/44 ms. **Players:** 933,072 operations (521/s), 460,838 OK, 472,234 business refusals (P0001: limits, taken slots, declined joins, rate limits), **0 unexpected**; no overlaps in any club; no over-full game; 0 deadlocks (server counter); cache hit 100 %; 0 application statements ≥ 250 ms (the slow log holds only the harness's own invariant scans). p95: quote 7 ms, reserve 14 ms, calendar 9 ms, day summary 159 ms, club slots 109 ms. Chat authorship was proved exact in an 8-minute re-run (chatters never leave): **0 messages by non-members, 0 intruder rows**, 1,548 non-member posts all refused by RLS. **Local numbers, not production capacity** |
| **Performance** (WS8) | 390 px phone, `next start` locally (no CDN). **JS per page ≈ 400–430 KB gzip; 30–59 requests; 0–18 API calls.** First paint: fast 0.13–0.43 s; slow 4G 0.8–1.1 s; 3G 2.3–2.7 s. Settled: 0.8–1.2 s / 3.9–4.3 s / 12.5–13.9 s. CLS 0 except signed-in Home 0.119 under throttling (F14). No optimization was made: F13 and F14 are post-freeze, with before/after to be measured |
| **Responsive** (WS3) | **444 page × width runs** (37 routes × 12 widths 320–1920) + **222 large-text runs** (130/160/200 % at 360 and 390). After the fixes: **no page overflow anywhere**; remaining automated flags were scroller-edge clipping and content scrolling under the fixed bars (inspected, not defects) |
| **Accessibility** (WS4) | axe WCAG 2.1 A/AA in the audit (360 and 1280) and in `a11y_responsive`: **323/323, 0 violations of any impact** (was 135 checks); tab bar, badges, icon buttons named; large-text pass. *Not established automatically:* screen-reader announcement order, focus return after every dialog, reduced-motion behaviour (the site uses `motion-safe:` only), and touch comfort on real hands. Those belong to the A17/iPhone sitting |
| **Weak network** (WS9) | `weak_network.mjs` **16/16**: offline at Reserve; lost answer → one booking; triple tap on slow 3G → one booking; lost Cancel answer → no false claim, the truth after a reload; two tabs → refused with a clear message; ended session → sign in (F1); no endless spinner |
| **Time** (WS16) | 5 pages in 4 browser zones (Beirut, Tokyo, New York, UTC): **15/15 identical**, 4–27 clock times each |
| **Notifications** (WS11) | push 124/124, controls all caught, push_off 30/30 (disabled push sends nothing), undo PASS, badge 9/9, p801 PASS, sender units 38/38; contract table verified on the schema |
| **Photos** (WS13) | client bundle scanned: no key, private key or secret; no client source maps; server switch enforced; plan extended P13–P17 + activation checklist |
| **Lost-response** (WS10) | four files UNCHANGED at p11 `d7a7ed92`, **p12 `65d06c92`**, push-approved, arabic-ltr; checker self-test 10/10 (F7) |
| **Migration and promotion** (WS19) | manifest unchanged since `2e6900b9`; **14/14 sha256 equal to the drafts at `b23ca75e`**; 0136–0149, 0149 = helper grants last; no applied migration changed (`git diff e7209cba -- supabase/migrations` empty); stale table corrected |
| **Disaster recovery** (WS18) | `dr_faults_ws18` **13/13** |
| **Release config** (WS20) | npm audit: **production 1 low** (minimatch inside Sentry's build plugin: build-time only); **dev 3 critical + 8 moderate** (vitest/tinypool/cross-spawn on Windows; typescript-eslint/minimatch): test tooling never shipped and not exposed (no vitest server). Upgrade vitest after the freeze. Production switches all server-enforced |
| **Automated tests** | prep-5 `dde4e91f`: **vitest 204 files, 2446 passed, 1 skipped** (the GitHub-only `REQUIRE_CHROME` check); tsc, eslint clean. **Core suite on a database rebuilt today: 407/0.** **Browser journeys, fresh stack, with controls:** see the table below. Skipped elsewhere: m2 `deletion*.sh` (superseded by m86 ported suites, by design); Aux's six player-journey skips (his p11 §1) |

**Browser journeys on `dde4e91f`** (fresh stack; core database rebuilt today; `WITH_CONTROL=1`): **BROWSER JOURNEYS: PASS**, 925 checks.

| Journey | Checks |
|---|---|
| staff_calendar | 19 |
| walkin_ids | 21 |
| player_booking | 29 |
| courts_list | 5 |
| games | 20 |
| read_rules | 12 |
| admin_layout | 3 |
| price_acceptance | 12 |
| route_access | 265 |
| a11y_responsive | **323** |
| club_onboarding | 13 |
| coach_contact | 187 |
| weak_network | **16** (new) |

**All 8 controls caught:** route_access, staff_calendar, walkin_ids, player_booking, games, coach_contact, read_rules, price_acceptance.

**GitHub CI on `dde4e91f` and `fceb9f4d`:** website ×2, mobile, database-regression and browser-journeys **success**; stage-compat the by-design failure (MISSING 62, **REGRESSION 0**).

**Environment note (F17, Nit).** The first two runs with controls tonight reported `CONTROL route_access NOT CAUGHT`.
- **Cause:** the local core database `courtbook_test` had been built the day before. Its relative-date fixtures then occupied day +9 09:00, the slot that control books, so the control run stopped at setup instead of failing at its check.
- **Proof:** with the database rebuilt today, the control was caught.
- CI builds the database the same day, so it is unaffected.
- The commit message of `fceb9f4d` names the wrong cause (weak_network's day +9). That change is still sound, as day hygiene, but the cause is this one.
- **Fix later:** make that control pick a free slot instead of a fixed time.

**Reused (byte-identical database code; not re-run tonight):**
- matrix 57/57 suites;
- controls 72/72;
- promotion rehearsal 59/59 (Z1 = `ae0d9b04`);
- live path 97/97;
- core 407/0 (re-run 13 Dec on the same schema).

**Re-run tonight:**
- `club090/test.sh` 63/63;
- `promotion_manifest.sh`.

## E. Visual acceptance

- **Refinements:**
  - selections emerald everywhere (calendar filters, slot lengths, settings day toggles were still black);
  - "30 min" instead of "0 h 30 min" on club information;
  - signed-out Home ("How MatchSlot works", on phone and desktop: the empty half of the desktop hero is gone);
  - club photo fallback;
  - calendar at 1024;
  - contrast;
  - wrapping at large text;
  - emerald Week/List.
- **Shared-token change proposed:** none. Only existing tokens and the existing `#A51C20`.
- **Screenshots** of the actual build `prep/090-final-5` are in the screenshot package sent with this report.
- **Remaining visual points for the joint review:**
  - staff header light (website) vs dark emerald (app);
  - "Booked" vs "Not free";
  - the public desktop still has no photography (no authorized photos exist; none invented).

## F. Operational readiness

- **B2:** `B2-EVIDENCE-090.md`. Each claim R1–R9 with mechanism, prerequisite, verification, limitation and failure consequence. The $0 assumption was re-checked: 10 GB free; A/B/C free; egress 3× free; pilot backups ≈ 350 MB. It also states what Paul alone must hold. Nothing was created.
- **Monitoring:** F8 decision (A/B/C), F9 rollback step.
- **Pilot operations:** `PILOT-CHECKLISTS-090.md`: the 9 checklists, with club vs MatchSlot vs website-only marked; the runbook is unchanged.
- **Authorization gates:** register D unchanged. Freeze, then staging 0136–0149 per file, then staging website, then native builds, then physical acceptance, then live per file, then pilot. Push, photos, B2 and payments are each separate.
- **External dependencies:**
  - Vercel Pro (verified 13 Dec);
  - Supabase;
  - Sentry Developer (re-check needs Paul's sign-in);
  - OpenFreeMap (no SLA);
  - Expo push (off);
  - Google Vision keyless (off);
  - Backblaze (not set up).

## G. Remaining dependencies

- **Aux:**
  - p12 acceptance;
  - the native contract against the integration head (same schema: one run);
  - the app-side wording alignment ("Booked"/"Not free" decision);
  - parity work after 0.9.0 (`CLUB-MANAGEMENT-PARITY-090.md`).
- **Independent review:**
  - p12;
  - the website diff `3756b052..fceb9f4d`;
  - B2 R1–R9;
  - four live B2 tests after authorization.
- **Paul:**
  - joint visual review of the actual screens;
  - F8 choice;
  - every operational step;
  - a 10-second Sentry plan check.
- **Physical:**
  - A17 and iPhone: map tiles and street detail at the pilot clubs;
  - real large text, screen reader and focus;
  - the notification card;
  - camera/photo flow on staging if authorized.
- **Outside 0.9.0:**
  - mobile parity for courts, prices, settings, photos, coach requests and owner money;
  - Sentry chunk and CLS optimizations;
  - vitest upgrade;
  - validating `clubs_map_point_pair`.

## H. Release recommendation

| Area | Assessment |
|---|---|
| Backend | **Ready for freeze review.** Schema `ae0d9b04` unchanged; tonight's adversarial, security, load and DR evidence added; no defect found in the database |
| Website | **Ready for freeze review**, after Paul's visual acceptance of the actual screens (#475 in) |
| Mobile integration | **Not ready:** p12 awaits Paul's acceptance and the independent review; the schema pin is compatible |
| Staging promotion | **Prepared, not authorized.** Manifest verified; rehearsals green |
| Native builds | **Not started** (needs freeze + authorization) |
| Physical acceptance | **Not done** |
| Production pilot | **Not ready** (follows all of the above) |
