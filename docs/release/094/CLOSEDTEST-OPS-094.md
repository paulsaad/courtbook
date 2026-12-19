# Closed test: operations pack (Main, 20 Dec 2026, overnight)

Covers WS-M01, M02, M03, M05 and M11. Staging today: database 0162 (154 migrations, contiguous), website W15
`4f807928`, int `d607b695`, `release/closedtest` `dd721601`. Nothing in this file has been run on staging.

---

## 1. ct-094 test data: status and what setup does (WS-M01)

**Status: prepared, not run.** AUTH-CT094 has not been given. The read-only check and the setup each wait for Paul's GO
and his approval of the `staging-db` gate.

**What the setup creates** (from `supabase/fixtures/ct-094/setup.sql` and `refresh.sql`; verified locally on a copy of
the s13 database, 20 Dec):

| Item | Expected | Local result |
|---|---|---|
| Clubs | 6, each named "… (test)", address "Test club, not a real venue", `fixture_generation = dfx-094-ct.1-g1`, not demo-flagged | 6 |
| Courts | 18 in 4 sports: padel 9, tennis 5, football 3, squash 1 | 18 |
| Prices | Off-peak / peak per hour: $30/40, $25/35, $15/20, $40/60, $25/35, $28/38; pay at the club; service fee 0 | as listed |
| Hours | 07:00–23:00 to 09:00–23:00, 30-minute grid, bookings 60–120 min, 14 days ahead, 10-minute hold | as listed |
| Cancellation cut-off | 6, 12 or 24 h by club | as listed |
| Coaches | 6 approved independent coaches, offerings and weekly hours, **no WhatsApp, no phone** | 6 |
| Players | 6 test players (they post games) | 6 |
| Staff | 1 owner + 1 receptionist, at the six test clubs only | 12 staff rows |
| Walk-ins | about a quarter of evening court-hours (18:00–22:00) + a daytime hour every other day, for 14 days; "(test)" names, numbers in the never-allocated +44 7700 900xxx range | 283 |
| Open games | 4 per club over 14 days (2, 5, 9, 12 days ahead), join mode open; every other game already has a second test player; padel/tennis/squash games need 3 more players, football 6 | 24 |
| Sign-ins | 14, `matchslot.contact+ct-<role>@gmail.com`, confirmed, no password, no phone | 14 |
| Payment collection | none (`payment_mode = at_desk`, fee 0) | none |

**The four steps are not one transaction** (the script header and README said they were; corrected on
`prep/094-ct-ops`):

| Step | Transaction | If it fails | What exists afterwards | Smallest safe recovery |
|---|---|---|---|---|
| 1. 14 sign-ins (Supabase Auth admin API) | one call per account, idempotent | run stops | some sign-ins, no data | run `ct_094_setup` again: existing sign-ins are reused (CI rehearsal S1) |
| 2. setup.sql | one | rolled back | the 14 sign-ins only | fix the cause, run `ct_094_setup` again |
| 3. first refresh | a second one | rolled back | clubs, courts, staff, 6 listed coaches; **no walk-ins or games** | run `ct_094_refresh` (setup again is refused: the clubs exist). Proven locally 20 Dec with a planted failure |
| 4. verify (14 checks, read only) | rolled back | — | everything | **stop and report**; run `ct_094_check`; do not remove or set up again (the old message said "run remove") |

`ct_094_check` (read only) now also shows upcoming walk-ins, the last walk-in day, upcoming open games and listed test
coaches, so the state after a stop is visible without database access (`prep/094-ct-ops`, rehearsal 19/19).

---

## 2. Fixture safety and isolation (WS-M02)

| # | Question | Result | Evidence |
|---|---|---|---|
| 1 | Clearly synthetic | Yes: "(test)" names, "Test club, not a real venue", description says so, `ct-` slugs, fixture mark | verify row 1; setup.sql |
| 2 | Test courts cannot join a real club | Yes: moving a court to another club is refused by row-level security, even for the test owner | local check 20 Dec: `new row violates row-level security policy for table "courts"` |
| 3 | Test staff only at test clubs | Yes | verify rows 9 and 10; local check: the test owner updates 0 rows of a real club's courts |
| 4 | Coaches carry no real contact | Yes: WhatsApp null, phone null; bios say "Test coach" | verify rows 5 and 14 |
| 5 | Test players have no privileged access | Yes: `is_admin()` false; `staff_book_req` refused (`forbidden`); they read no staff rows and no other bookings | local check 20 Dec |
| 6 | No real identity in synthetic records | Yes: fixed `c0940000-…` ids, plus-addresses of MatchSlot's own mailbox, invented names, Ofcom drama numbers | verify row 12 |
| 7 | Excluded from commercial reporting | Yes: `club_balances`, `payments_summary` and `club_ownership_preflight` skip fixture clubs (0148); fees are 0 | 0148 lines 422–424 |
| 8 | Demo reviewer accounts and demo club separate | Yes: no test account works at another club; no other account works at a test club | verify rows 9, 10 |
| 9 | Cannot run on production | Refuses: the live project id, a database without the staging marker, and a project identity mismatch; the SQL also refuses without the workflow's phrase | `ct-094.sh` lines 17–27; SQL target guards |
| 10 | Needs 0162 | Yes: refused before any sign-in, and again inside the database | rehearsal R3b, R3c (CI) |

**Side effects of setup** (local run, table counts before and after):
- **No email of any kind.** Accounts are created confirmed through the admin API (no confirmation mail); coach
  approvals are written directly as approved, so `admin_notifications` stays 0 (no administrator email).
- **No push delivered.** 24 push events are logged for the test accounts only; none has a registered phone.
- **In-app notices:** 12 "player joined" notices, to test players only.
- Walk-ins have no player, so no booking notices.

**Post-setup exposure check (prepared, nothing new to build).** Run, after setup and before the opt-in link goes out:
1. `ct_094_verify` (read only): 14/14.
2. `exposure_audit` (read only, the action that passed as #421). It already counts ct-094 accounts as test accounts.
   Expected after setup: X3 = the 2 clubs seen in #421 plus the 6 ct-094 clubs, all fixture or demo; **X4–X8 = 0**
   (no real account organises a visible game, is met by joining one, or is a listed coach). Local run on the s13 copy
   with ct-094 set up: every required check ok.

---

## 3. Refresh plan and end of test (WS-M03)

**How the data ages.** One refresh fills the next 14 days: walk-ins for every day, games 2, 5, 9 and 12 days ahead.
After 7 days, two upcoming test games per club remain (verify requires at least two), and walk-ins run to day 14.

**When to run (relative to the first tester's install, day T):**

| When | Action | Why |
|---|---|---|
| Any time before T (after Paul's GO) | `ct_094_setup` | can be early; what matters is the next row |
| Day T (morning, Lebanon time) | `ct_094_refresh` | fills 14 days from T |
| T + 7 | `ct_094_refresh` | keeps 14 days ahead |
| T + 14 | `ct_094_refresh` only if testing continues | |
| End of test | `ct_094_remove` (separate GO) | |

If the test starts later than planned, nothing goes stale in a harmful way: past walk-ins and games stay as history,
and the next refresh fills from that day. The "daily or weekly" wording in older text is replaced by "weekly, plus the
day testing starts" (`prep/094-ct-ops`; setup.sql's own comment is left as reviewed, it is pinned by sha256).

**Behaviour checked:**

| Situation | Behaviour | Evidence |
|---|---|---|
| A tester holds a slot the refresh wanted | skipped; the tester's booking untouched | CI rehearsal S7; database exclusion constraint |
| Refresh twice the same day | adds nothing | rehearsal S6 |
| A tester joins a test game | joins at once (open); the test organiser gets an in-app notice only | local journey J5 |
| A tester posts a game at a test club | allowed like anywhere; refresh never changes testers' games | refresh.sql reads only test organisers' games |
| Weeks of history | past walk-ins and games stay; fixture clubs are outside commercial reports; no performance concern at this size (~140 walk-ins a week) | 0148 |
| Time zones | every court time is shown in club time (Asia/Beirut). Testers in India (UTC+5:30, 3½ hours ahead in winter) see Lebanon times; the onboarding message says "Times are Lebanon time" | `mobile/lib/timeLabels.ts`; checklist C |

**Monitoring (Paul, two minutes, no database access):** after each refresh the run prints "verify PASS: 14 of 14" and
the check line; at any time `ct_094_check` shows clubs live, upcoming walk-ins and games. If upcoming open games fall
to 0, or the last walk-in day is less than 7 days ahead, ask Main for a refresh.

**Ready-to-send GO messages** (each run waits for the `staging-db` approval):
- "GO ct_094_check" (read only).
- "GO AUTH-CT094" (setup), then "GO ct_094_refresh" on day T and T+7.
- At the end: "GO ct_094_remove".

**Retirement (`ct_094_remove`, one transaction), not tonight:**

| Action | Reversible? |
|---|---|
| Upcoming bookings at the six clubs cancelled by the club (testers' too; they get an in-app notice) | **No**: a cancelled booking cannot be restored, and the notice has been sent |
| Upcoming games at the six clubs cancelled | **No** (same) |
| Six test coaches unlisted | Yes (re-list) |
| Staff rows at the six clubs deleted | Re-creatable, but the rows are gone |
| Six clubs hidden (`fixture_retired_at`) | Yes |
| Sessions of the 14 test sign-ins ended | Yes (sign in again) |
| Testers' own accounts | **untouched** (real accounts) |
| Past bookings, games, chat, reports, feedback issues on GitHub | kept as evidence |

---

## 4. Sign-in and email readiness (WS-M05)

**Load.** 15 testers. Google sign-in sends no email. An email-code sign-in sends one email per request; a tester signs
in once and stays signed in. Expected peak: under 30 codes in the first days.

**Two different limits:**
- Supabase staging: **30 emails per hour**, project-wide (Paul read it on 19 Dec). The 31st code in an hour is refused
  with "Too many requests" until the hour rolls over.
- The email provider's own daily cap. If staging sends through **Resend's free plan**: 100 emails per day (UTC day,
  sent and received both count) and 3,000 per month. Which provider staging uses today is **not verified** tonight
  (the 2 Dec plan moved it to Resend; it was Gmail before). Check: Supabase → staging → Authentication → Emails →
  SMTP Settings (host).

**Retry storms.** A tester who taps "Email me a code" repeatedly uses one email each time. Twelve quick retries by
three people can exhaust 30 an hour. Mitigation: the onboarding message already asks testers to sign up at different
times and offers Google first. No setting change is proposed.

**Fixture mailboxes.** The 14 test accounts are `matchslot.contact+ct-…@gmail.com`; Gmail delivers plus-addresses to
the main mailbox, so their codes arrive in MatchSlot's Gmail.

**Support address check.** Every page, the app and the store forms use `matchslot.contact@gmail.com`. Two places still
name `support@matchslot.app`: the sign-in email templates in `docs/m3/email/` (footer) and an older closed-test doc
(`docs/release/090/CLOSED-TEST-BACKEND-090.md`). If those templates are the ones pasted into Supabase, a tester who
replies to the footer address reaches `support@matchslot.app`, which works only if mail for matchslot.app is set up.
**Paul's check (one minute):** send an email to support@matchslot.app; if it does not arrive, the template footer should
be changed (a Supabase email-template change: needs its own GO). No CourtBook address remains in anything users see
(website, app, legal pages, database messages); old design notes keep it as history.

### One-page troubleshooting guide (for Paul)

| Problem | Ask the tester | Likely cause | What to do |
|---|---|---|---|
| 1. No verification code | Which address? When? Spam folder? | typo; spam; hourly limit (30); provider daily cap | Ask them to use **Continue with Google**. If several testers report it within an hour, tell them to wait an hour. Main checks the provider log |
| 2. Google sign-in does not return to the app | Android version; did a browser page stay open? | the redirect was not completed in the browser | Close the browser tab, reopen MatchSlot, try again; if it repeats, use the email code. Main checks the redirect list (`matchslot://auth-callback` was confirmed 19 Dec) |
| 3. Used a different Google account from the testing list | Which Google account is on the phone and in Play? | Play only offers the app to the listed account | The opt-in and Play install must use the listed account. Signing in to MatchSlot itself can use any account |
| 4. Duplicate account | Which two addresses? | signed in once by Google, once by another email | Keep one; delete the other in the app (Profile → Delete my account) **after** the test ends, or now if they prefer; nothing to merge |
| 5. App not available on Play | Opted in via the link? Country? | not opted in, wrong account, country not enabled, or the release still in review | Re-open the opt-in link with the listed account; Paul checks the track's countries include India |
| 6. Signed out | Did they delete the app's data or reinstall? | session lost | Sign in again (Google or code); their data is still there |

---

## 5. Operations handbook for the 14-day test (WS-M11)

Use only what exists: GitHub issues (labels `ct:*`, `S1`–`S4`), the in-app "Report an app problem" (lands in the admin
page), the `staging-db` read-only actions, Vercel and Sentry dashboards. No new monitoring.

| Area | Normal | A real issue | Who looks, where | What Paul sends | Continue or pause |
|---|---|---|---|---|---|
| Website / API | the app loads clubs | the app shows "can't reach MatchSlot" for several testers at once | Main: Vercel `courtbook-staging` deployment status, Sentry | time (Lebanon), screenshot | pause if down more than 1 hour |
| Sign-in | codes arrive within a minute; Google returns | several testers cannot sign in | Main: Supabase auth logs, provider log | addresses' first letters only, times | continue (Google fallback); pause new sign-ups if both paths fail |
| Bookings | book, see it, cancel | a double booking, a booking that cannot be cancelled before its start, a wrong time | Main | club, court, day, time, screenshot | **pause on any double booking** (S1) |
| Games / chat | join, read, write | messages from another game visible; cannot join an open game with places | Main (+ Aux for the screen) | game time and club | pause on any message visible outside its game (S1) |
| Coaches | 6 test coaches listed | a coach appears that nobody approved | Main: `exposure_audit` | name shown | **pause**: treat as the 0162 failure mode |
| Tester applications | testers may apply as coach or club; Paul gets an email | — | Paul | — | Do not approve tester applications during the test (they would become listed for everyone) |
| Photos | upload accepted or refused politely | every photo refused, or one clearly inappropriate photo published | Main: photo screening logs; admin Photos page | time | continue; hide the photo via reports |
| User reports | a few, handled by Paul | harassment or real personal data in chat | Paul (admin Reports), Main if technical | report link | continue; suspend the account if needed |
| Deletion worker | heartbeat ≤ 35 min (deployed_accept / m86 check) | an account closed more than a day ago not removed | Main: `m86_worker_check` (read only) | nothing | continue |
| Email | codes and notices arrive | provider refuses (daily cap) | Main | time | continue with Google |
| Test data | `ct_094_check`: games upcoming, walk-ins 7+ days ahead | 0 upcoming games | Main | — | refresh (GO) |
| Feedback | issues with `ct:feedback` | an S1 | Main triages within a day | — | pause only for S1 |

**Push (#518).** Push is off in the closed-test build, so the intermittent duplicate-delivery seen once in the
`push_volume` test (a message delivered 3 times after two lost Expo answers) cannot affect the closed test. It matters
for any build with push on, including production: recorded in #518 for review before push is turned on for store
users. No change tonight.
