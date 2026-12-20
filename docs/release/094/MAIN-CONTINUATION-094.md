# MatchSlot: Main's continuation (Paul's items 1–8, 20 Dec 2026, evening)

Nothing in this document advanced a candidate or touched a hosted environment.
- **Read only:** the GitHub API.
- **CI dispatches:** Database checks on my own development branch only.
- **Everything else:** local.

The work packages left partial in MAIN-24H-REPORT-094 are redone here as fresh reviews. Where something rests on an earlier result, it says so.

---

## 1. Aux's Google sign-in return (D5) and booking-conflict refresh (D9): ACCEPT; both before the first paid Android build

### D5 `4866bb2a` + allowlist test `59ef5d26`

What I read in the installed router (expo-router 58.0.31):
- `build/link/linking.js` `subscribe`, lines 145–184: every incoming `url` passes through `+native-intent`'s `redirectSystemPath`. Only a non-empty result reaches `listener(href)`, so `null` means no navigation.
- `getLinkingConfig.js`, lines 89–104: the cold-start URL goes through the same hook with `initial: true`. Home (`/`) is right there, because a code that arrives on a cold start can no longer be exchanged.
- expo-web-browser's own `url` listener is a separate subscription, so the code exchange is unaffected.
- The regex matches `matchslot://auth-callback…`, `matchslot-staging://…` and `:///auth-callback`. It does not match `auth-callbackX` or any other link.

**The defect in c4:** the router pushes `/auth-callback`, a route that does not exist. Then `finish()`'s `router.back()` pops only that stray screen.

### D9 `ec4108b5`

- After a `not-booked` outcome at this club, `day-slots` is invalidated. The club page's `useClubDaySlots` key starts with `day-slots`, so it is refreshed.
- Nit (S4, next version): two identical refusals in a row would not re-fire the effect. The fix is to key the effect on the outcome object.

### Why before the build, not by OTA

- Every tester signs in on first launch, and an OTA runs at the earliest on the second launch.
- My C1 race shows that testers can meet D9 during the booking test.

### Local trial (no branch pushed)

| Candidate tree | Change | Mobile suite | `tsc` |
|---|---|---|---|
| c4 + `4866bb2a` + `59ef5d26` + `ec4108b5` | 7 files, +71/−4 | 4288/4288 | clean |
| the same + D4's three screen commits (testers in India) | — | 4297/4297 | clean |

- No fingerprint input changed.
- D4's My lessons commit needs D10, so it is left out.

**Recommendation:** c5 = c4 + D5 + allowlist test + D9. The three D4 lines are optional. Forming the branch is Aux's job; it needs Paul's GO; a fresh attest and the usual gates follow.

## 2. Closed-test OTA path `a108d3eb`: REJECT as is; fix `cb551033` on `review/094-closedtest-ota-identity`

**Finding (S2).**
- `eas update --environment development` resolves `app.config.ts` with that environment's `APP_VARIANT=staging`.
- `app.config.ts` returns the live package only for `EAS_BUILD_PROFILE=closedtest`. EAS sets that profile for builds only, never for updates.
- Proven locally on c4: the resolved configuration is "MatchSlot Staging" / `matchslot-staging` / `app.matchslot.mobile.staging`.
- `lib/authRedirect.ts` takes the scheme from `Constants.expoConfig`, which comes from the update's manifest. So after an update, Google sign-in would return to a scheme the installed app does not handle.
- The fingerprint step resolves without `APP_VARIANT`, so it passes anyway.

**Fix.**
- Publish sets `EAS_BUILD_PROFILE=closedtest` for app=closedtest.
- A new `update-identity-check.mjs` refuses any update whose name, scheme, package or bundle is not the target app's.
- `ota-workflow.py` gets 3 assertions. Control: `a108d3eb` fails 2.
- Locally: closedtest without the profile is refused (4 fields); closedtest with it, staging, and live all pass.

**Native support: yes, without a rebuild.**
- expo-updates 58.0.22.
- The update URL is the project.
- Runtime policy is appVersion (0.9.0).
- The channel `closedtest` comes from `eas.json`.
- `ON_LOAD` with a 0 ms fallback: an update downloads on one launch and runs on the next.
- Updates are not code-signed; this is the same for every channel and is a later hardening option.

**Other safeguards reviewed:**

| Item | Verdict |
|---|---|
| B′ (second consumer) | Correct. Each closed-test OTA needs a fresh `stage_attest`, with no staging-db run between them, ct-094 refresh included |
| `eas` vs `eas-live` | `eas` is correct: staging database, and Paul approves each run |
| Branch restriction | `release/closedtest` or `main` (shared `allowed_ref`). `main` has no closedtest option today. Low: restrict closedtest to `release/closedtest` |
| Rollbacks | Scoped to the channel and to one platform |
| Pre-existing, all apps | `approved-build-gate.sh` lets a field EAS leaves empty pass. Low |

## 3. Aux's remaining next-version fixes: ACCEPT, each for the next version

| Fix | Note |
|---|---|
| D1 `b5d50993` (lesson chat) | Same pattern as the game chat. Your own sent message no longer jumps to the bottom while you read older ones. Intended |
| D7 `af22ec55` | test only |
| D10 `311b9cb4` | wording plus a button |
| D4 (4 commits) | `zoneNote` is null when the phone's and the club's clocks agree, so phones in Lebanon see no change. The "(now HH:MM there)" text is computed at render. Acceptable |

## 4. Fresh reviews (today's work, not earlier CI)

### 4a. Data inventory (code read 20 Dec, c4 and int 9201bb0c)

| Data | Collected | Required | When | Stored | Who can read | Providers | Crash / analytics | Public | Deletion |
|---|---|---|---|---|---|---|---|---|---|
| Email | yes | yes | sign-in | Supabase Auth | self, admin | Supabase; Gmail SMTP (codes) | no | no | with the account |
| Name | yes | yes (book, join, chat) | profile, first booking | `profiles.name` | self, admin (RLS); others through functions only (game players, club staff for their bookings, coach for clients) | Supabase | no | to other players in shared games and chats | "Former member" where kept |
| Phone | yes | **yes before the first court booking** (app `club/[id].tsx:311`); the server does not enforce it | first booking | `profiles.phone` (unique) | self, admin; club staff for their customers (`club_customers`, `desk_*`, `staff_book`); never other players | Supabase | no | no | removed with the account |
| 18+ answer, rules acceptance | yes | yes (database `require_age_confirmed`) | first sign-in | `profiles` | self, admin | Supabase | no | no | with the account |
| Sports and levels, areas | yes | optional | profile | `profiles`, `player_levels`, prefs | self; others see level fit in games | Supabase | no | partly (games) | with the account |
| Bookings and payment records | yes | yes | booking | `bookings`, payments | player, club staff, admin | Supabase | no | no | kept without the name |
| Game chat, lesson chat | yes | optional | when sent | `match_messages`, `lesson_messages` | members only | Supabase | no | to members | game messages deleted; lesson chat kept as "Former member" (0160) |
| Profile photo | yes | optional | upload | `player_photos.image` (bytea, 256 px re-encode; metadata dropped) | `can_see_player_photo` | Supabase; **Google Cloud Vision** (640 px copy, screening only) | no | to people who share a game, club or lesson | removed with the account |
| Reports, feedback | yes | optional | when sent | `reports`, app problem reports | reporter cannot read others' (A13); moderators | Supabase | no | no | kept (moderation) |
| Coach profile, WhatsApp | yes (coaches) | coach's choice | application | `coaches` | signed-in users when listed | Supabase | no | yes (listed) | with the account |
| Lesson requests (development only, §6) | not shipped | — | — | `lesson_requests` | the two parties only | — | — | no | **to be added to the privacy page before it ships** |
| Location (Near me) | **no**: stays on the phone (`deviceLocation.ts`, approximate accuracy, rounded about 1 km, never sent) | — | — | memory only | — | — | — | — | — |
| Map tiles | not collected by MatchSlot | — | map shown | — | — | **OpenFreeMap** receives IP and area (phone to provider directly) | — | — | — |
| Crash reports | yes | — | on error | Sentry | developers | Sentry (approximate location inferred) | crash only; no PII (`sendDefaultPii: false`, scrubbing) | no | Sentry retention |
| Update client ID | yes, not linked | — | update check | Expo | — | Expo | — | — | — |
| Push token | **not in the closed test** (`pushOn` false) | — | — | — | — | — | — | — | — |

**Reconciliation against the privacy text (`31322d8a`) and STORE-093 §5b (Aux's single source for the store forms):**
- **DI-1 (wording, Paul's decision).** The privacy page says "Phone number, only if you add one". The app requires a phone before the first court booking, and the Play declaration correctly says Required. Proposed text: "Phone number: the app asks for it before your first court booking, so the club can reach you about it." Nothing else changes. Not invented.
- **DI-2.** Everything else matches: Vision, Sentry (location note), Expo client ID, OpenFreeMap, Near me on the phone, push conditional, payments not processed, retention after deletion.
- **DI-3.** Lesson requests must be added to the privacy page and to both store forms before they ship (App Functionality; no new data type).
- **DI-4.** Environments differ:
  - staging and the closed test send crash reports;
  - production sends none unless `LIVE_CRASH_REPORTING=on`, so production store forms would declare **no Crash Data / Diagnostics**;
  - push is off in the closed test and production, on in staging;
  - the photo project differs per environment.

### 4b. Coaching (code read 20 Dec)

| Status | Items |
|---|---|
| Implemented and verified today | **Role boundaries:** a player cannot create an approved or independent coach row, move a coach row, clear a block, or edit another coach (A3–A6). **Internal helpers:** `lesson_chat_members`, `lesson_notify`, `lesson_booking_ok` and `coach_can_work` are not executable by `authenticated`. `lesson_photo_versions` requires membership. **Reads:** `my_lessons` shows a player only their own participant row (price and paid). `coach_card` and `coach_public_profile` return only listed and visible coaches |
| Implemented; earlier tests only (not redone) | coaching suite K1–K35 (applications, clients, capacity, overlap race, booking link, payments, lifecycle, chat, push) |
| Intentionally excluded from the closed test | testers becoming coaches; contacting test coaches |
| **Missing against spec v0.1** | player-initiated booking: the server side is now on a development branch (§6), the app side on Aux's branch; **model decisions by Paul** |
| Schema note | 0159 already reserved `lessons.source = 'player'` and `status = 'requested'`. §6 uses `source = 'player'` for accepted requests and keeps requests in their own table |

### 4c. Website (fresh, 20 Dec, int `9201bb0c`)

- **Local checks:**
  - vitest 2750/2750 (228 files);
  - `tsc --noEmit` clean;
  - ESLint 11 warnings, none functional. `alt-text` is in test mocks only. The others are a missing hook dependency in `Discover.tsx` (harmless: `initialError` is read once) and `window.location.href` for search in `HomeClient.tsx`, a full navigation by design.
- **Risk classes checked in code:**
  - times are formatted with an explicit zone; the only exception, a date at noon UTC on the setup page, is safe;
  - currency is USD throughout; no LBP or euro text;
  - no user-visible "CourtBook";
  - the earlier shared-Save defect is fixed on staging W15 ("Save hours and rules", one save per section);
  - payments are not offered at pay-at-club clubs;
  - six refusal codes fell through to "Something went wrong": fixed in §7.
- **Not done:** no rendered walk-through of staging in a browser this session (no browser access). The rendered journeys are CI's browser journeys and deployed_accept 41/41 on W15 (earlier, not redone).

| # | Defect | Severity | State |
|---|---|---|---|
| W-1 | demo-club wording differs (app and website) | low | after the test |
| W-3 | times not labelled for testers abroad | low | app D4 (optional in c5); website after the test |
| W-6 | six refusals without words (website and app) | low | fixed, `fix/095-refusal-words` `be564891` |

### 4d. Profile photos (fresh, 20 Dec)

| Step | Behaviour |
|---|---|
| Route `src/app/api/player-photo/route.ts` | signed-in caller only (401/403) |
| Upload limits | capped body (413); multipart only (400); size checked again; unreadable type (415) |
| Rate limit | `claim_photo_screening` (429) |
| Screening | `take_photo_screening_unit` daily cap (503); Vision on a 640 px JPEG copy |
| Refused photo | flagged (422) and unavailable (503) are **not stored** |
| Publication | `publish_player_photo` keeps a 256 px re-encode; location and metadata are dropped by the re-encode |
| Storage | in the database (`player_photos.image`), not Storage, so there are no orphan files |
| Replace and remove | replace overwrites; `remove_player_photo`; the account deletion cascade |
| CSRF | the website uses SameSite cookies; the app uses a bearer token |

- Reports cover players, photos, games, messages and coaches; a reporter cannot read others' reports.
- **No defect found.** The 10-per-hour limit and the daily screening cap also make abuse during the test expensive.

## 5. Targeted performance review (fresh, 20 Dec; local PostgreSQL 16)

**Setup.** Synthetic "stress" data (`supabase/tools/synth/generate.sh stress`): 500 clubs, 3,000 courts, 5,000 players, 47,104 bookings, 2,000 games, 20,000 chat messages, 5,500 notifications. Each figure is the median of 5 calls, as an authenticated player or the club owner. Database time only.

| Call (where) | Median | Note |
|---|---|---|
| `conversation_messages` after the last message (chat poll, every 4 s per open chat) | 0.86 ms | the busiest load path; trivial |
| `conversation_messages` last 50 (open a chat) | 0.78 ms | |
| `unread_notice_counts` (Bell) | 2.5 ms | |
| notifications list (Activity) | 0.19 ms | |
| `open_matches` (Games, all Lebanon) | 4.7 ms | |
| `my_agenda` (Home) | 2.4 ms | |
| `club_slots` (club page, busiest club) | 8.5 ms | |
| `club_day_order` (Courts, ids, 500 clubs) | 6.4 ms | |
| `club_day_summary_for` (a page of 50) | 320 ms | at 500 clubs; the pilot has about 10 |
| `club_discovery` (Home, 500 clubs) | 396 ms | same; about 40 ms expected at 50 clubs |
| `coach_search` | 15 ms | |
| `desk_bookings` one day; `club_customers` search | 0.8 ms; 1.5 ms | |
| `claim_push_work(200)` (push tick, every minute) | 2.4 ms | |
| `club_day_slots` (all clubs) | 9.3 s at 500 clubs | **not called by c4's screens** (club page uses `club_slots`, Courts uses `club_day_summary`). It remains only as the fallback for an older server |

**Verdict: no change needed for the pilot or early launch.** Only `club_discovery` and the summary page grow with the number of clubs; revisit at about 100 clubs. Earlier reference: `availability/perf-results.md` (8 Dec).

## 6. Player-initiated coach booking: database implementation (development branch)

**Branch `dev/096-coach-requests-server` `d36eef19`** (from int; isolated; never for staging until Paul decides the model).

**`0163_lesson_requests.sql`** (the number is fixed at integration):

| Object | What it does |
|---|---|
| `lesson_requests` table | RLS on; no policies and no grants, so access is through the functions only |
| `coach_free_times` | weekly and extra hours, minus days off, lessons and the past; Lebanon time; `tstzmultirange` |
| `request_lesson` | **Idempotency:** the attempt token makes a retry the same request. **Account checks:** 18+, rules, suspension, closing, block. **Coach and slot:** listed coach, individual offering, 30 min to 28 days ahead, note ≤300, place among the coach's approved clubs. **Limits:** checked under a per-player lock. **Slot free:** the time must be free. **Notice:** the coach is told |
| `withdraw_lesson_request` | the player withdraws a waiting request |
| `decide_lesson_request` | row lock and revision. **Accept:** the player becomes the coach's client, a lesson is created under `lessons_no_overlap` (an overlap becomes `coach_time_taken`), and the player is told. **Decline:** the app's 3 reasons only |
| `my_lesson_requests` | both roles; effective status (expired when past) |
| `expire_lesson_requests` | service only, for a scheduled tick |
| Triggers | closing or suspension withdraws the account's waiting requests; a blocked coach's waiting requests are declined |
| Push | `lesson_request` and `lesson_request_update` follow the Lessons switch |
| `notifications.lesson_request_id` | for routing in Activity |

**Tests:**
- `supabase/tests/coaching/lesson_requests.sh`: **15/15** locally, including two real races (R9: two accepts at once; R10: withdraw against accept).
- Controls: `CONTROL=noexcl` fails R8 and R9 (the exclusion constraint is what refuses the second accept). `CONTROL=nolock` fails R10 (without the lock, a withdrawn request was also accepted).

**Contract with Aux's app branch:**
- Aux's `aux/096-coach-requests` `da0d4abb` with this migration cherry-picked: `mobile-stage-compat HEAD:0163:0163` reports **MISSING 0, refusals 0**, so names and arguments match.
- For Aux: the two new notice kinds and `lesson_request_id` for Activity routing.

**Safeguards confirmed:** CI on the development branch refuses it everywhere it should. Every refusal below is a stage or inventory guard, not a defect:

| Check | Refusal |
|---|---|
| Mobile checks | 5 guard suites (numbered-database inventory, release requirements, OTA guard) |
| Database checks: club090 build | the "unexpected extra file" rule (0163 is in no backend manifest) |
| Database checks: browser journeys | the pinned schema hash (`5fe24e77` ≠ `a48138f1`) |
| Coaching suite with 0163 on top (local) | K17's reviewed count of client-callable functions (326 → 331, the 5 new functions). Every other K-test passes |
- Integration needs:
  - Paul's model decisions;
  - a numbered stage with its inventory and final hardening;
  - privacy text;
  - store forms;
  - stage-compat;
  - website parity.

**Open model decisions (Paul):**
1. Request versus instant booking.
2. 48 h expiry.
3. 3 waiting requests / 1 per coach per day.
4. Individual lessons only.
5. Order relative to the other launch work.

## 7. Six reachable refusals: words (Aux's audit)

**Branch `fix/095-refusal-words` `be564891`**, website and app (`src/lib/types.ts` mirrored in `mobile/shared/types.ts`):

| Code | Function | Who | Words |
|---|---|---|---|
| `no_open_request` | `cancel_account_deletion` | account owner / admin | There is no account closure in progress to cancel. |
| `move_needs_reload` | pre-0099 `move_booking` (always raised; an outdated page or app) | staff | This page is out of date. Reload it (or update the app) and try the move again. |
| `not_a_change` | `propose_reschedule` | staff | That is the booking's current court and time. Choose a different time or court. |
| `bad_validity` | `propose_reschedule` (10 min to 72 h) | staff | Choose how long the offer stays open: between 10 minutes and 3 days. |
| `phone_search_members_only` | `club_customers` / `club_find_bookings` (masked admin read) | admin viewing a club | Searching by phone number is only for the club's own staff. Search by name instead. |
| `not_a_court_booking` | `shorten_booking` | staff | This booking has no court, so it can't be shortened here. |

- `refusalWords.test.ts` 8/8. Control: without the words, 6 fail.
- Website lib 1268/1268; app `errors.test` 15/15.
- For the next website and app versions; **not** c4 or c5.

## 8. Cross-team reconciliation (Main ↔ Aux, 20 Dec)

| Item | Resolution |
|---|---|
| `release/closedtest` | **`614a0665`** since 10:42Z (Aux, Paul's GO). Main's O-5 removed; never requested again |
| W-2 (support address) | **Withdrawn.** c4 already shows `matchslot.contact@gmail.com` (`brand.ts:16`, `brand.test.ts`) |
| L7 (coach booking) | **Missing against spec v0.1**; plan, app branch and server branch exist; model decisions by Paul |
| Joint readiness statement | Agreed with Aux's two corrections: the branch is done; the build GO comes after `LIVE_CRASH_REPORTING` and the configuration checklist (READINESS §12.3), then checks-only |
| Store forms | Single source: STORE-093 §5b. Main's inventory (§4a) agrees, except DI-1 (privacy wording) |
| Refresh fix | Off int until the last build's database stage says "proven"; then int on Paul's GO; then the first refresh. Agreed both sides |
| c5 proposal | Main recommends D5 + D9 (and optionally D4) before the first paid build. Paul decides; Aux forms it |
| OTA path | Not usable until `cb551033` (or equivalent) is accepted by Aux and Paul |
| Coach booking contract | App ↔ server match: stage-compat MISSING 0 |

## 9. Corrected owner actions (no repeated GO)

Done already: `release/closedtest` = `614a0665`.

1. **Legal** (unchanged):
   - D2: "D2-b" or an address.
   - Text approved; optionally adopt DI-1's phone sentence.
   - "GO AUTH-LEGAL-WEB".
   - In Vercel, switch the Build Command override off on `matchslot-legal`.
2. **`LIVE_CRASH_REPORTING`:** GitHub → Settings → Secrets and variables → Actions → Variables. It should be absent or not `on`. Reply "checked".
3. **Decide c5** (new): reply "c5 with D5 + D9" (or "+ D4"), or "build c4 as is". If c5: Aux forms it; Main reviews; Paul gives the release-branch GO for c5 (a new GO, not a repeat).
4. Then, as Aux's READINESS §12: configuration checklist, then checks-only, then the separate paid-build GO, then `stage_attest` approval, then the builds.
5. **Later:**
   - "GO int refresh-balance" after the builds, then the refresh approvals (about 25–26 Dec and 2 Jan);
   - the coach-booking model decisions;
   - Apple revocation before external iOS testers.

## 10. Changes awaiting review (all `[no-deploy]`, none on int or the release branch)

| Branch | Commit | What |
|---|---|---|
| `review/094-closedtest-ota-identity` | `cb551033` | OTA identity fix on top of `a108d3eb` |
| `dev/096-coach-requests-server` | `d36eef19` | 0163 lesson requests + 15/15 suite (development only) |
| `fix/095-refusal-words` | `be564891` | six refusal texts (website and app) |
| `fix/094-ct-refresh-balance` | `df44d41d` | refresh fixes (after the builds) |
| `fix/094-workflow-permissions` | `f4c68c25` | least-privilege permissions on two workflows |
| `prep/094-legal-web-d2b` | `31322d8a` | D2-b |
| `prep/094-contact-apple` | `fe37a01d` | Apple doc, contact address, fallback auth templates |
| `prep/094-prod-rehearsal` | `ebeb100a` | production migration rehearsal |
| `prep/094-overnight-docs` | this file | reports (MAIN-24H-REPORT corrected: O-5, W-2, L7) |

**Hosted operations: none.**
