# MatchSlot 0.9.0: closed-test backend on staging (WS10, 16 Dec night)

> **Superseded (20 Dec):** the closed test uses the ct-094 test data (`supabase/fixtures/ct-094/`) and the public
> contact address `matchslot.contact@gmail.com` everywhere. `support@matchslot.app` keeps forwarding but is no longer
> named to players or testers.

Prepared only. Nothing here has been run on staging, and no configuration has been changed. Each numbered action in §6
needs Paul's separate GO. The app side (the `closedtest` profile, the build guard, the transition cleanup) is Aux's
`aux/090-closedtest` branch and `docs/release/090-final/CLOSED-TEST-*.md`. This file is the backend side.

## 1. Backend
- **Staging** (`pwznauyioqykdwodwpvx`), after stage s9 (0150–0153) is applied and attested there.
- No new project and no new subscription. Staging is already paid for, isolated from live, and qualified by the same
  evidence as the release.

## 2. Accounts and roles
| Who | How the account is made | Role |
|---|---|---|
| Testers (14–16) | **Real sign-ups** in the closed-test app: e-mail code, or Google once item 1 of §6 is done. Google wants genuine testers, so nothing is seeded for them | player |
| Club owner of the demo clubs | **Paul**: one staging account he signs up for himself | owner of the 3 demo clubs (§3) |
| Managers and reception | testers Paul invites from the demo clubs, through the app's normal invitation (the real flow) | manager or receptionist |
| Club registration testers | any tester may apply to register a club. Paul decides in the staging admin pages: approve only clear test names, then hide the club when done | owner of their test club |
| Reviewer accounts (Play review) | as in `#509` WS12, on staging instead of live during the test | as listed there |

Testers never get platform-admin rights. The admin pages stay Paul's.

## 3. Demo clubs: seed and reset
Both scripts below were tested locally on a scratch database at stage s9, with a staging marker.

**`supabase/live/closedtest_demo_clubs.sql` (seed)**
- Creates three clubs: `ct-padel-tripoli`, `ct-tennis-batroun` and `ct-squash-byblos`.
- Each is named "MatchSlot Test … (not a real venue)" and has 2 courts, 08:00–23:00 opening hours, a 30-minute grid,
  60–120-minute bookings, a 6 h cancellation notice, a 14-day booking window and payment at the club.
- Every step after creating the club and its owner goes through the app's own functions, signed in as Paul's staging
  owner account. That covers the settings, courts, prices, venue, contact and publication.
- It refuses to run without the staging marker or without 0153 recorded, and when the owner has not confirmed 18+ or
  a town is unknown. It is idempotent.
- It stops, and keeps nothing, unless all three clubs end up ready and published.
- Inputs: `owner_email` and `contact_phone`, a number Paul controls, because testers see it. The e-mail shown on the
  clubs is `support@matchslot.app`.
- Local result: 3 clubs, ready, published, 2 courts each. A second run changed nothing. Without the marker it was refused.

**`supabase/live/closedtest_reset.sql` (weekly reset, at most once a week, announced to testers)**
- Upcoming bookings at the three clubs are cancelled by the club (cause `club`, so nobody owes anything) and their
  slots are freed.
- Blocks and date closures from today on are removed.
- Hours, rules and prices go back to the seed, and the clubs are published again.
- Past bookings, reports, accounts and testers' roles are kept: they are the test's record.
- Local result: a hidden club with 24 h notice and 10:00–20:00 hours came back published, with 6 h and 08:00–23:00.
  The upcoming booking was cancelled with nothing owed, and the slot could be booked again.

## 4. Isolation: closed testers never reach production
- **The app refuses live.** The closed-test build connects to staging only (Aux's channel and build guard), and
  pilot and production builds refuse staging.
- **Separate databases and separate sign-in.** Staging and live share no data and no tables.
- **Nothing copies data between them.** No workflow copies staging data into live. Checked in this repository:
  - `db-backup.yml` reads one database read-only and restores it only into the CI runner's own throwaway Postgres;
  - `live-db.yml` applies reviewed migration files only, and refuses any database that carries the staging marker;
  - `staging-db.yml` applies only to the database with the marker.
- **No mail sent from live to testers' addresses.** Staging accounts exist only in staging's sign-in. Live sends
  nothing to an address unless an account with that address exists on live.
- **At the switch.** Testers who want to keep using MatchSlot sign up again on the production app. Nothing is
  imported.

## 5. Tester issues
- **Where:** testers report in the testers' group or by e-mail to `support@matchslot.app`.
  - Paul copies each report into a GitHub issue labelled `closed-test` with: device, app version (Profile →
    About), time, the club, and what happened.
  - Screenshots go in only if they show no other person's data.
- **Triage** (Aux's classes in `CLOSED-TEST-CAMPAIGN-090.md`):
  - **B, Blocker:** a wrong booking, money, or another person's data shown; a crash at start; sign-in impossible. Fixed
    at once, as one new build or, once designed and approved, an update.
  - **M:** fixed in the next planned build.
  - **L:** goes to the backlog.
- **Data fixes on staging** go through the reset (§3) or the app's own functions, never through hand edits to
  bookings or money.
- **A tester who wants to leave** deletes the account in the app (Profile → Delete my account). That is the real
  deletion path, so it gets tested too.
- **End of the test:**
  - announce it;
  - testers delete their accounts in the app;
  - Paul hides the demo clubs and any testers' clubs (with a reason);
  - nothing is copied to live.

## 6. Actions on Paul's GO (none taken)
1. **Staging auth redirect list (prepared 16 Dec night; NOT applied, Paul's decision).**
   - **Why.** The closed-test app uses the production scheme, so Google sign-in returns to `matchslot://auth-callback`. The staging app uses
     `matchslot-staging://auth-callback` (Aux, #510). Unless the production one is on staging's list, Google sign-in in
     the closed test lands on the website. Main cannot read the dashboard list; Paul's screenshot (below) shows it. E-mail code sign-in works either way.
   - **Change (Paul, in the Supabase dashboard of the STAGING project `pwznauyioqykdwodwpvx`):** Authentication → URL
     Configuration → Redirect URLs → Add URL → `matchslot://auth-callback` → Save.
     - Nothing else changes: the Site URL, the existing entries, providers and keys stay as they are.
     - The live project is not touched.
   - **Before:** screenshot the list, to keep its exact entries.
   - **Check after:**
     - in the closed-test build, "Continue with Google" returns to the app, signed in;
     - the staging app and the staging website sign in as before.
   - **Undo:** remove that one entry.
   - **Authorization text:** "I authorize adding matchslot://auth-callback to the staging Supabase redirect URLs."
   - **When:** with the closed-test build, not before. It has no effect without that build.
2. **Seed the demo clubs** (Paul will give the owner account's e-mail and the contact phone separately):
   - Paul signs up on staging in the closed-test app and confirms 18+;
   - Main runs `closedtest_demo_clubs.sql` with his e-mail and a contact phone.
3. **Weekly reset:** `closedtest_reset.sql`, each run announced.
4. **Android App Links:** none needed for 0.9.0. The app declares no verified https links (no `autoVerify`). If they
   are added later, `/.well-known/assetlinks.json` must list **Play's** app-signing SHA-256 (Play Console → App
   integrity). The legal-only site already serves `/.well-known/…` unchanged.
5. **versionCode:** one increasing counter per package (EAS remote versioning). Nothing to do.
