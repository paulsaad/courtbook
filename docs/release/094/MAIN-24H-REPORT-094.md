# MatchSlot: Main's release and Christmas readiness report (20 Dec 2026)

> **Corrections (20 Dec, after Paul's and Aux's review):**
> - `release/closedtest` was already moved to `614a0665` by Aux on Paul's GO (10:42Z). O-5 is removed.
> - W-2 was wrong: c4 already shows `matchslot.contact@gmail.com`. It is withdrawn.
> - L7 is corrected: player-initiated coach booking is **missing against spec v0.1**, not out of scope.
> - Not every work package is complete (Paul): the continuation is in `MAIN-CONTINUATION-094.md`.

Scope: Paul's 24-hour assignment, WP-M01 to WP-M24. Everything below was done locally, on preparation branches, or by
reading. **No hosted operation was performed** (section 15).

---

## 0. Work package status

| WP | Status | Basis |
|---|---|---|
| M01 c4 acceptance | complete | code read, tests and control run, CI, ancestry (§4) |
| M02 manifest and pre-build procedure | complete | §4, Aux READINESS §2a/§12 |
| M03 refresh | complete | two defects fixed, 33/33 and 23/23 rehearsals (§6) |
| M04 exposure / M10 RLS | complete for the attacks listed; not an exhaustive RLS proof | §7 |
| M05 legal | complete except the owner decisions and the post-publication checks | §5 |
| M06 data inventory | partial: relies on RELEASE-READINESS §3 (20 Dec) and Aux's store corrections; not re-reconciled today | — |
| M07 Apple / deletion | complete (procedure, failure path: revocation failure → "pending", retried, never blocks deletion) | PRE-TEST §2, `src/lib/deletion/pipeline.ts` |
| M08 email | complete for templates and addresses; delivery test after publication (P5) | `docs/m3/email/README.md` |
| M09 booking | complete (review, coverage map, new race tests) | §7 |
| M11 coaching | partial | §13 |
| M12 website | partial: register from code and CI; no new browser audit | §8 |
| M13 photos | partial | §13 |
| M14 push and jobs | complete (job matrix) | §10 |
| M15 production plan | complete as a plan and local rehearsal; needs per-stage runbook detail at launch | §9 |
| M16 recovery / M17 monitoring | complete as procedures; no new tooling | §10 |
| M18 performance | not started: no evidence of a problem; earlier `availability/perf.sh` and the push volume test exist | — |
| M19 dependencies | complete (audit, no exploitable item) | §13 L9 |
| M20 CI safeguards | partial: one permissions fix; db-backup deliberately unchanged | §14 |
| M21 support | complete | §11 |
| M22 backlog | complete | §13 |
| M23 owner sheet | complete | §12 |
| M24 joint review | joint statement proposed on #517; awaiting Aux | — |

## 1. Executive summary for Paul

- **The app to build is fixed:** c4 `614a0665`. I reviewed the code myself and posted ACCEPT on #517.
- **The test data will last the whole test.**
  - **Defect 1, found and fixed:** a refresh on 26 Dec would have failed (the 10-games-per-player limit).
  - **Defect 2, found and fixed:** two refreshes at the same time could duplicate games.
  - **Proof:** a new test (33/33) shows everything testers create stays byte-identical through refreshes at day 0, day 7, day 14 and an interrupted run, and in real races with bookings, cancellations and games.
  - **Timing:** these fixes reach int only after the builds, so the app build is not affected.
- **Security and exposure:** no blocker.
  - A player cannot make themselves club owner, admin or an approved coach.
  - A player cannot read other people's phones, bookings, chats, notifications or reports.
  - All 42 admin functions refuse a player.
- **Legal:** ready to publish the day you decide D2. I recommend name and email only, which is ready as `31322d8a`.
- **Production (later):** I rehearsed, locally, the full database upgrade from production's 0093 to today's 0162. All 61 steps applied, and no booking was lost or changed.
- **Blocking 26 Dec:** your decisions and approvals (section 12), then Google's review time, which nobody controls.

## 2. Closed-test readiness verdict

**Not ready to build yet. Ready as soon as these happen, in this order:**
1. the legal pages are final and public;
2. `release/closedtest` is moved to `614a0665`;
3. a fresh `stage_attest` is taken and the builds run.

Nothing technical is open on Main's side. Android does not depend on anything Apple-specific.

**Open external dependencies:**
- Google's review of the closed-testing release;
- 99tests sending the Google-account emails;
- your device check on the Galaxy A17.

## 3. Exact state (read 20 Dec)

| Item | Value |
|---|---|
| int | `9201bb0c` (unchanged today) |
| release/closedtest | `dd721601` (frozen) |
| Accepted candidate | c4 `614a06659527c104df4e3a9cd164dc2a31fd04f0` (`aux/094-closedtest-c4`), a fast-forward from `dd721601` |
| Staging DB | 0162; 154 applied, contiguous; sha `4c4124b4…87d9f7` (#428 09:36Z) |
| Staging website | W15 `4f807928`, redeployed for A2. Rollback RB15 `56dcf3f9` |
| ct-094 | 6 clubs, 18 courts, 6 coaches, 277 walk-ins (20 Dec – 2 Jan), 24 games (22, 25, 29 Dec, 1 Jan) |
| Production | DB 0093; website `main` `b3640276`; untouched |
| matchslot-legal (Vercel, read 20 Dec) | env = `SITE_URL`, `NEXT_PUBLIC_SITE_SURFACE` only. Build Command override `echo "matchslot-legal builds only from legal-web" && exit 1`. Ignored Build Step: skip unless branch `legal-web`. Domains page did not load in my read |

## 4. Accepted release candidate (WP-M01, WP-M02)

**c4 `614a0665`: ACCEPT (#517).**

| Check | Result |
|---|---|
| Ancestry | c3 `87382c2c` → F4 `50930596` → `614a0665`. `dd721601`, F1 `bfacc8c0` and int `9201bb0c` are all ancestors |
| Scope from c3 | 3 files: `mobile/lib/crash.ts` and 2 tests. I read the code |
| Crash environment | `closedtest` only when `Updates.channel === "closedtest"`, otherwise unchanged. Only the label changes |
| Production crash reporting | DSN decision unchanged (`eas-app-env.sh`, `crash-reporting-env.sh`). Live and pilot have no DSN unless `LIVE_CRASH_REPORTING=on` (Paul confirms the variable once: owner sheet O-8) |
| Native identity, endpoints, workflows, website | `git diff` empty vs c3 (`app.json`, `app.config.ts`, `package.json`, `eas.json`, `plugins`, `release`, `.github`, `src`) |
| Fingerprints | Android `d86296ce…` and iOS `25230d0e…` unchanged. No fingerprint input changed |
| Tests | 42/42 locally. Negative control (c3's `crash.ts`) fails 4 |
| CI | Mobile 50610891838, Website 50610891847 / 50610894102: green |
| B′ files | migrations, `staging-db.yml` and `stage-attest.sh` identical to `9201bb0c` |

**Release manifest.** Aux's `READINESS-094.md` §1, §2a, §12 and §13 is the single sequence; Main agreed rows 6, 7 and 9 and C11–C13.

| Item | Value |
|---|---|
| Candidate | `614a0665` (tree `e137f17f`) |
| Integration | `9201bb0c` |
| Release branch starts at | `dd721601` (fast-forward) |
| DB | 0162 / 154 / `4c4124b4` |
| Environment | live bundle `app.matchslot.mobile`, staging DB, channel `closedtest`, API origin `https://staging.matchslot.app`, crash environment `closedtest` |
| Switches | push off; payments refused; photos on |
| Legal | final and indexable at matchslot.app (build gate `--mode fail`) |
| Profile | `closedtest` (EAS env `development`) |
| Credentials | EAS-managed Android keystore; Apple distribution for iOS (Aux §5) |
| Approvals | release branch: done (614a0665, 20 Dec); then configuration check incl. `LIVE_CRASH_REPORTING`; GO checks-only; separate GO paid build; `staging-db` gate; `eas` gate |
| Artifacts | `.aab` (fingerprint `d86296ce…`, channel `closedtest`, runtime 0.9.0) |
| Stop conditions | Aux §2a |

**Contradictions resolved:**
- PRE-TEST READINESS named c3. It now names c4.
- The optional `ct_094_check` must run before the attestation, never after (agreed on #517).

**Pre-build database verification (WP-M02).** Aux §2a = Main PRE-TEST §5:
- the staging target is checked by `confirm_ref`;
- the state is `staging=0162 contiguous=yes applied=154 4c4124b4`;
- int is `9201bb0c` and an ancestor of the build;
- the attestation is at most 24 h old;
- no staging-db run comes after it, read-only included;
- on any difference: stop, and make a fresh proof. The gate is never bypassed.

## 5. Legal publication readiness (WP-M05)

**Text:** `LEGAL-REVIEW-PACKAGE-094.md` has the four pages in full, a decisions sheet, claims C1–C22 with evidence, and F4/L1–L4/S1 applied.

**Decision variant:** D2-b (name and email only) is ready on `prep/094-legal-web-d2b` `31322d8a`:
- privacy and terms say "MatchSlot is run by Paul Saad personally.";
- nothing on the pages is marked or left blank;
- legal-site rehearsal 9/9, `legal.test` 27/27.

**Content coverage checked against the code** (RELEASE-READINESS §2/§3 and claims C1–C22):
- account and identity providers (email code, Google, Apple), phone (unique, for bookings), 18+ confirmation, sports and levels;
- bookings, games and chat, coaches, club staff;
- photos with screening, reports and moderation, crash diagnostics (Sentry, no PII), notifications (push off in the test);
- deletion, with chat kept as "Former member" and anonymised booking history;
- retention stated as "not yet set" where nothing enforces it;
- providers listed; no online payments; the operator.

Nothing is invented: no company, address, jurisdiction or retention period.

**Legal-only deployment, as rehearsed locally (9/9):**
- no database address, key or server secret in the built site;
- 4 pages plus robots;
- every other route answers 307 → /support, POST included;
- no cron (the `legal-web` branch has no `schedules`);
- a sitemap of the legal paths only;
- noindex only while draft;
- one h1, lang, title and no sideways scroll at 320–1280 px.

**Not verifiable by me:**
- apex and www domain binding (the domains page did not load), HTTPS after publication, email routing: post-publication checks P3–P5 below;
- the Vercel project's env vars hold no DB secrets (verified 20 Dec).

**Publication steps and checks:** PRE-TEST READINESS §1. After publication:
- **P1:** 200 on the four pages from outside;
- **P2:** no draft text, no marks, and the date shown;
- **P3:** apex and www answer over HTTPS; www goes to the apex or serves the same pages;
- **P4:** an unrelated path → /support;
- **P5:** an email to support@matchslot.app still arrives (forwarding kept);
- **P6:** `check-legal-pages --mode fail` passes.

## 6. Test-data refresh verification report (WP-M03)

**Branch:** `fix/094-ct-refresh-balance` `df44d41d`, on top of `54935afa`. CI Database checks dispatched. It reaches int only after the builds (agreed with Aux).

| Change | Why |
|---|---|
| Organizer = the test player with the fewest upcoming games | `post_match` allows 10. The old fixed pick would have put 13 on one player in a 26 Dec run, and the whole refresh would roll back |
| Each game posted in its own block; a failure skips that game only | verify still reports a club that is short of games (check 8) |
| `pg_advisory_xact_lock` first | two concurrent refreshes duplicated a game (control K2); with the lock, 0 |

**Rehearsals:**
- `staging-ct-094.sh`: 23/23.
- New `staging-ct-094-preserve.sh`: 33/33.
  - **Tester actions:** 2 testers through the app's own calls (bookings, a cancellation, a hold, a game with a second tester, joining a test game, chat, a report, a favourite, hide, block, a photo, a level, preferences).
  - **Footprint:** every `public` and `auth` row naming them, 47–64 rows in 14 tables, is **byte-identical** through:

    | Run | When |
    |---|---|
    | P1 | the same day |
    | P2 | +7 days |
    | P3 | the same day again |
    | P4 | +14 days |
    | P5 | a run killed before COMMIT (all rolled back) |
    | P5b | the retry |

  - **Each round also checks:** fixture staff and coaches unchanged; no notification, outbox or push row for a tester; every new row is fixture-owned; 0 overlaps.
  - **Races in real concurrent sessions:**

    | Race | Result |
    |---|---|
    | C1, refresh first | the tester waits, then gets `slot_taken` ("That slot was just taken.") |
    | C2, tester first | the refresh skips that slot |
    | C3 | a cancellation, a desk booking of the same slot (exactly one wins), a game post and a join, all during a refresh |
    | C4 | a second refresh adds 0 |

  - **Controls:** K1, a one-cent change, is detected. K2 is the lock control.
- **Held bookings:** a hold past its 10 minutes is ended by the booking system's own lazy expiry. Any booking on that court does this, for every player. Closed-test clubs are pay-at-club, so testers cannot hold there.
- **No automatic removal:** staging-db is manual only, and `ct_094_remove` needs its own phrase.
- **No outside communication:** walk-in numbers are in the unallocated +44 7700 900xxx range; test coaches have no WhatsApp; push is off for closedtest.

**Refresh calendar** (Beirut dates; each refresh fills the next 14 days). If the builds happen by about 24 Dec:

| When | What | Walk-ins to | Games on |
|---|---|---|---|
| now | data from 20 Dec | 2 Jan | 22, 25, 29 Dec, 1 Jan |
| 24–26 Dec, after the builds | int refresh-balance (GO) + refresh R1 (approve) | 8 Jan (if run 26 Dec) | + 28, 31 Dec, 4, 7 Jan |
| 2 Jan | refresh R2 (approve) | 15 Jan | + 11, 14 Jan |
| 9 Jan, only if the test started after 26 Dec or is extended | refresh R3 | 22 Jan | + 18, 21 Jan |

**If testing starts late (start day S):**
- refresh on S−1 or S, and again on S+7;
- the 14-day test ends S+13, which is covered by the second refresh;
- without any refresh, booking still works (empty courts), but games end after 1 Jan.

## 7. Booking and security findings (WP-M04, WP-M09, WP-M10)

**Blockers: none.**

**RLS sweep** (local copy at 0162, an ordinary player, each attempt rolled back):

| Attempt | Result |
|---|---|
| make self club owner | RLS refuses |
| set own role to admin | trigger keeps `{player}` |
| create an approved / independent coach row | `forbidden` (0162 guard) |
| move own coach row to another person | RLS refuses |
| clear an admin block | `forbidden` |
| edit another coach | 0 rows |
| credits | RLS refuses |
| edit a club, add a court | 0 rows / refused |
| read others' profiles, notifications or bookings | 0 |
| read reports | permission denied |
| read chat of games not joined | 0 |
| age confirmation without the RPC | refused |
| delete another's booking | 0 |
| catalogue writes | refused |
| anonymous reads of profiles, bookings, matches, messages, coaches | permission denied |

**Function and grant checks:**
- 42 of 42 admin, moderator and approval functions answer `forbidden`. `decide_join` is organizer-only.
- Every table has RLS, and no SECURITY DEFINER function lacks `search_path`.
- The 17 definer functions anon can execute are read-only discovery and quotes, plus `forget_push_device`, which needs a 256-bit device secret.

**Keys and origins:**
- The service-role key appears only in `src/lib/supabase/admin.ts` (`import "server-only"`). There are no public env names with SECRET or SERVICE.
- The closedtest app cannot reach production: `checkConnection` pairs bundle, URL and channel, and F1 sets the API origin.

**Exposure (#429):**
- X1–X9 ok. New testers can reach no real organiser, participant, chat, photo or coach.
- The Batroun demo club is labelled in the app ("Demo club, not a real venue") and on the website ("Fictional demo club: this venue does not exist"). Its payment mode is simulated, and the closedtest app does not let it be reserved (`reservableInApp` = at_desk only; "Online payment not available").
- T01–T20 are clear (#427: 0 matches on `^9100000000[0-9]{2}$`). They are never used for messages: no SMS sender exists, and phone sign-in is unused.

**Booking integrity (WP-M09):** the existing CI suites already cover:

| Area | Suites |
|---|---|
| booking races and idempotency | `races/booking_races`, `idempotency_limits` |
| closed accounts | |
| game/court cancel races | |
| price acceptance | `price/` Q1–Q18 |
| holds and payment states | `payments/*`, simulator |
| midnight and the two DST nights in Beirut | `blocks.sh` A9*, `run.sh` G |
| availability | |
| desk walk-ins | |
| M1 restrictions | |

The refresh races above are the new coverage. **No double booking path was found.** The exclusion constraint `no_double_booking_court` (confirmed and pending) decides every race tested.

**Obsolete payment paths:**
- `hold_slot` and `book_at_desk` are closed by the legacy switch (S1);
- `credit_transactions` is admin-write only;
- app payments are refused by the build gate.

## 8. Website defect register (WP-M12)

| # | Severity | Defect | Where | Status |
|---|---|---|---|---|
| W-1 | Low | Demo-club wording differs between app and website (both say it is not real) | `ClubHeader.tsx` vs app | after the test |
| W-2 | — | ~~App support address differs from the public contact~~ **Withdrawn (Main's error):** c4 `614a0665:mobile/lib/brand.ts:16` is `matchslot.contact@gmail.com` since 19 Dec (D6); `brand.test.ts` forbids `support@matchslot.app` in app text. I had read an older checkout | — | fixed before c4 |
| W-3 | Low | Times shown without a "Lebanon time" label for testers in India | app and website | handout covers it; later improvement |
| W-4 | — | Earlier "several Save buttons react together" (club settings) | `ClubSettings.tsx` | **fixed** (41cd189c, on staging W15: own save per section) |
| W-5 | — | User-visible "CourtBook" text | `src/app`, `src/components` | none left (a function name only); `rebrand/matchslot_texts.sh` in CI |

**Not repeated:** the browser journeys already cover staff calendar, first booking, games and chat, admin refusals (deployed_accept 41/41 on W15) and onboarding. I did not run a new full browser audit; nothing changed in the website since W15.

## 9. Production migration plan (WP-M15)

**Local rehearsal (new, `prep/094-prod-rehearsal` `ebeb100a`, `supabase/tests/promotion/prod_0093_to_int.sh`):**
- **Base:** a database at exactly 0093 (shim + 0001..0093 + seed) with pilot-shaped data: 300 players, 2,000 bookings from −60 to +14 days, 120 games.
- **Run:** then **all 61 later migrations** (0099–0162) in file order, one transaction each.
- **Result:**
  - all applied;
  - bookings identical (count and digest);
  - 0 overlaps;
  - none slower than 2 s.
- **Limits:**
  - the Supabase shim is not real Supabase (Storage, pg_cron and pg_net are absent, so 0157 skips its schedule);
  - it does not replace the per-stage preflights, the website switch around 0125/0126 (served-website preflight), or the legacy switch.

**Sequence for production** (the order staging used; each stage gets backup → preflight → apply → postcheck → stage record):
1. One restore-verified live backup (`db-backup.yml`, `live-backup` approval).
2. **s8** 0099–0122, with the per-migration preflights in the enforced order (staging-db description).
3. **0.8.0 core:**
   - 0123 → 0124 → 0125;
   - then the **production website switch** (a deployment);
   - then 0126 (served-website preflight);
   - then S1 legacy switch close.
4. **Pilot safety:** 0127–0130, 0132–0135.
5. **s9 to s13:** 0136–0162, in the stage groups used on staging, ending with 0162.

**Configuration** (RELEASE-READINESS §4):
- auth redirect URLs, Google and Apple;
- SMTP;
- the production website env (keys, `CRON_SECRET`, Gmail, WIF, Apple);
- a production deletion-worker schedule (a new reviewed change: `deletion-retry.yml` targets staging only);
- the push Expo token;
- the photo project.

**Rules:**
- Fixtures never go to production. ct-094, demo-093 and club090 are staging-only by design: each runner refuses any database without the staging marker.
- Staging data is never copied.

**Stop conditions:**
- any preflight STOP, an apply error or a postcheck mismatch: stop and report; recovery is forward-fix or the documented undo for that migration, on Paul's approval only;
- a backup that fails the restore proof.

**Owner approvals (minimum):**
- live backup;
- each stage apply;
- the website switch;
- the domain move;
- the production credentials.

## 10. Monitoring and recovery plan (WP-M14, WP-M16, WP-M17)

**Jobs per environment:**

| Job | Staging | Closed test | Production |
|---|---|---|---|
| Deletion worker (GitHub cron every 15 min → staging route; Vercel schedule on staging-web) | on | uses staging | none yet (planned, reviewed change) |
| Push sender (pg_cron `matchslot-push-send` every minute, 0157) | on (#415) | app never registers a device (push off) | off |
| ct-094 refresh | manual, on approval | — | never |
| ct-094 removal | manual, own phrase | — | never |
| Backups (`db-backup.yml`) | manual | — | manual, `live-backup` approval |

**Must stay off during the test:**
- removal;
- push for closedtest;
- the production deletion schedule until production is migrated.

**Daily check** (read only, no hosted change; Main does it, and Paul is not asked to read logs):
- GitHub Actions: deletion-retry runs green;
- staging admin Reports page: new reports;
- Sentry: environment `closedtest`, new issues;
- `ct_094_check`, only when needed (approval).

**Escalate to Paul at once:**
- a suspected exposure;
- a double booking;
- the deletion worker stopping for over 2 h;
- abusive content that is not removable by moderation;
- anything needing a database write.

**Recovery:**
- **Staging DB:** forward-fix migrations; a verified backup (#42, `75497fdb`) before 0162. A restore only on Paul's approval.
- **Website:** RB15 `56dcf3f9` (promote the previous deployment).
- **Legal site:** promote the previous deployment.
- **App:** a JS fix through a reviewed OTA on `closedtest` (needs a new candidate and attest); native, a new build.

**Incident checklist** (first action → who decides):

| Incident | First action → who decides |
|---|---|
| failed migration | stop, read state → Paul |
| accidental fixture operation | `ct_094_check` → Paul |
| broken authentication | check Supabase redirect/provider settings → Paul |
| booking corruption | freeze refreshes, overlap query → Paul |
| data exposure | stop the path (publish switch or revoke) → Paul |
| failed deployment | promote the previous one → Main |
| job failure | read the run log → Main |
| lost configuration | the env inventory in RELEASE-READINESS §4 → Paul enters values |

## 11. Christmas support procedure (WP-M21)

| Report | First check | Owner |
|---|---|---|
| Cannot register or confirm email | code email arrives (staging rate limit 30/h); spam folder; Google sign-in as an alternative | Main |
| Cannot save phone | "number already used" → give the next spare synthetic number | Main |
| Cannot find a test club or slots | `ct_094_check`; refresh if the last walk-in day is under 7 days ahead | Main |
| Booking, game or chat failure | exact error text from the report; staging logs; reproduce locally | Aux (app), Main (server) |
| Photo failure | screening result; size/format rules | Aux / Main |
| Account access | sign-in method used; never ask for codes | Main |
| Suspected security issue or inappropriate content | admin Reports, hide/suspend tools; escalate | Main → Paul |
| Fixture exhaustion | refresh (approval) | Main |

- Testers are contacted only by Paul or 99tests.
- Issues carry tester codes only (TESTER-FEEDBACK-094).

## 12. Owner action sheet (WP-M23)

Grouped into short sessions. Each GO is separate.

### Session 1: about 20 minutes, phone, as soon as possible (Android blockers)

| # | Action | Why | Phrase / where | Success | Can wait? |
|---|---|---|---|---|---|
| O-1 | Decide D2: reply "D2-b" (name and email only) or send an address | last legal decision | chat | — | no |
| O-2 | Approve the legal text as sent | final review | "Legal text approved" | — | no |
| O-3 | GO publication | pages must be final before any build | **"GO AUTH-LEGAL-WEB"** | Main reports P1–P6 | no |
| O-4 | Vercel: `matchslot-legal` → Settings → Build and Deployment → Build Command → Override **off** → Save (or "switch it", if your computer is on) | the project refuses every build today | — | a deployment starts | no (with O-3) |
| O-5 | ~~GO release branch~~ **Done:** `release/closedtest` = `614a0665` since 20 Dec 10:42Z (your GO, Aux, fast-forward, CI 3/3). Not needed again | — | — | — | — |
| O-6 | GO checks-only, then GO build Android | the build | **"GO checks-only android"**, **"GO build android"** | gates green, then the `.aab` | no |
| O-7 | Approve the `staging-db` gate for `stage_attest`, then the `eas` gate(s) | GitHub approvals | links sent by Main and Aux | "proven" | no (within 24 h) |
| O-8 | GitHub → Settings → Secrets and variables → Actions → Variables: confirm `LIVE_CRASH_REPORTING` is absent or not `on` | production crash reporting stays off | — | reply "checked" | 2 min, before O-6 |

### Session 2: about 45 minutes, laptop (Play Console)

| # | Action | Why | Can wait? |
|---|---|---|---|
| O-9 | App content and Data safety, with Aux's corrections; closed-testing track; countries **India + Lebanon**; tester email list; upload the `.aab`; send for review (Aux sends exact clicks) | Google must review before testers install | no |
| O-10 | GO int refresh-balance (after O-7's builds): **"GO int refresh-balance"**, then approve the refresh gate | data for the whole test | until 26 Dec |

### Session 3: about 30 minutes, after Google approves

| # | Action | Can wait? |
|---|---|---|
| O-11 | Galaxy A17 acceptance on the Play build (DEVICE-ACCEPTANCE-093 A1–A12) | no |
| O-12 | Fill the handout placeholders (opt-in link, bug form, start date) and send to 99tests | no |

### Later

| # | Action | When / why |
|---|---|---|
| O-13 | Approve refresh R2 (GitHub app, about 1 minute) | about 2 Jan |
| O-14 | iOS internal TestFlight: GO build iOS and EAS submit; App Store Connect export compliance and internal group | when you want it; independent of Android |
| O-15 | Apple revocation settings (PRE-TEST §2, about 10 minutes), then "Apple settings saved on staging" | only before external iOS testers or App Store review |
| O-16 | Optional: Supabase staging → Authentication → Emails: subjects say MatchSlot; paste the 6 templates from `docs/m3/email/` | administrative |
| O-17 | GO int for the small waiting changes (section 14) | after the builds; can wait |

**Public-launch blockers** (not now): section 13.

## 13. Remaining public-launch backlog (WP-M22, WP-M11)

| # | Item | Kind | Owner | Acceptance |
|---|---|---|---|---|
| L1 | Production migration 0093 → 0162 (section 9) | launch blocker | Main + Paul | all stages applied with preflights and postchecks; live backup restore-verified |
| L2 | Production configuration (auth, SMTP, env, push, photos, deletion schedule) | launch blocker | Paul (values), Main | deployed_accept-equivalent on production |
| L3 | Domain move from matchslot-legal to the production site | launch blocker | Paul GO | pages and app routes on matchslot.app |
| L4 | Counsel: applicable law, retention periods (D4, 0163), Law 81/2018 declaration | launch blocker (legal) | Paul | written answer; text updated |
| L5 | Apple revocation in production | iOS launch blocker | Paul | I10 passes on production |
| L6 | Production store reviewer accounts | launch blocker | Paul decision | — |
| L7 | Player-initiated coach booking: **missing against spec v0.1** (Player: "book a coach"; Coach: "accept bookings"; phase 4 test). Plan: Aux `COACH-BOOKING-PLAN.md` (request → accept); app side on `aux/096-coach-requests` (isolated); server side being prepared by Main on an isolated branch. Model decisions by Paul (request vs instant, 48 h expiry, limits, private only) | launch blocker vs spec | Paul (model), Main (server), Aux (app) | Paul books a session with a real coach who set availability; the coach sees it (spec phase 4 test) |
| L8 | W-1..W-3 (section 8) | improvement | Aux / Main | — |
| L9 | Mobile dependency warnings: 26 moderate, all build/test tooling (glob, minimatch, jest) or `css-what` via `react-native-svg` (no untrusted CSS). Website: 1 low (minimatch). Upgrade after the test, not now | post-launch | Aux / Main | `npm audit --omit=dev` clean |
| L10 | #518 intermittent `push_volume` test | quality | Main | root cause found |

**Coaching gap analysis (WP-M11):**

**Status: partial.** It is from the CI coverage map, not a new review against the spec.

| Status | Items |
|---|---|
| Implemented and covered by CI (coaching suite K1–K35, 0162 guard suite) | registration, admin approval, independent profiles, sports/levels/price, availability and calendar, lesson recording, player lesson view, client relationships, lesson chat, cancellation, suspension/deletion effects |
| Verified by me today | a player cannot make themselves an approved or independent coach (A3, A5), or edit or move a coach row (A4, A6) |
| Intentionally excluded from the closed test | testers becoming coaches; contacting test coaches (no WhatsApp) |
| Missing against approved scope | not re-checked against the spec today |
| Needs Paul | L7 |

**Photos (WP-M13):** not re-audited today.
- **Checked today:** other players cannot read reports (A13).
- **Relied on (earlier reviews: RELEASE-READINESS §2/§3; CI suites `photo/*`, `races/photo_*`, `photo/screening_*`):**
  - storage writes go through the server route only;
  - screening;
  - replace and remove;
  - deletion clears photos;
  - reports cover players, photos, games, messages and coaches.

**Abuse during the test:** admin Reports, then hide or suspend (section 11).

## 14. Changes awaiting review (all `[no-deploy]`; none on int)

| Branch | Commit | What | When |
|---|---|---|---|
| `fix/094-ct-refresh-balance` | `54935afa` + `df44d41d` | refresh balance + lock + preservation rehearsal (CI) | after the builds, GO |
| `prep/094-legal-web-d2b` | `31322d8a` | D2-b legal variant | with AUTH-LEGAL-WEB |
| `prep/094-legal-web` | `4a0198f5` | legal fixes (accepted in principle) | with AUTH-LEGAL-WEB |
| `prep/094-contact-apple` | `d5fb923b`, `fe37a01d` | contact address in templates; Apple setup doc; 4 fallback auth templates + README | after the builds |
| `fix/094-workflow-permissions` | `f4c68c25` | `permissions: contents: read` on mobile-checks and web-layout (db-backup left alone: it is in the backup proof's reviewed digest) | after the builds |
| `prep/094-prod-rehearsal` | `ebeb100a` | production migration rehearsal script | any time |
| `prep/094-overnight-docs` | `ef98ff7f` + this report | documents | any time |

## 15. Hosted operations performed

**None.** No staging-db dispatch, deployment, publication, build, store action, DNS, settings change or production access.

Read-only actions:
- GitHub API reads;
- Vercel settings pages of `matchslot-legal`, read in your browser (no change);
- CI workflow dispatches of **Database checks** on my own preparation branches (local scratch databases on GitHub's runners; no staging or production connection).

One attempted read was refused by the session's safety check: GitHub's Actions Variables page, for `LIVE_CRASH_REPORTING`. It is item O-8 for you instead.
