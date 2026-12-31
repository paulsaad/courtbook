# Sports catalogue: administrator procedure and acceptance (5 Dec)

You (an admin) manage sports at **/admin/sports** on the website. No developer, code change or app build is needed:
the website and both apps read the catalogue from the database, and the apps refresh it when they come back to the
foreground.

## What exists (verified 5 Dec)
- **The catalogue is the `sports` table (migration 0100, on staging).** Each sport has a permanent code, an English name, an optional Arabic name, other names for search, and On/Off.
- **Nine rows:**
  - eight playable sports: Badminton, Basketball, Football, Padel, Squash, Table tennis, Tennis, Volleyball;
  - **Other**, which is a court type and never offered to players.
- **Table tennis was added Off on purpose,** with search names "ping pong", "ping-pong" and "pingpong". That is why the apps show **seven** sports today.
- **Server rules, tested by `supabase/tests/sports/sports_catalogue.sh` (61 checks, green):**
  - only an admin can add, rename or switch sports;
  - a sport's code never changes;
  - a sport in use cannot be deleted;
  - **switching a sport Off hides it from new choices and never changes history:** courts, bookings, games and levels stay as they are;
  - lists are alphabetical;
  - search also uses the other names;
  - each club shows only the sports of its own courts.
- **Corrected 5 Dec (PR "sports consistency"):**
  - the website's profile and coach pages offered "Other" as a player sport; the app did not. Both now leave it out;
  - a sport added later had ten blank level rows; it now gets a general level guide (wording for your review).
  - The app's level sheet needs Aux's one-line switch to `guideFor` (shared file already updated).
- **A sport added later** shows the neutral court mark in the app until a build draws its own.

## Check the current state (read only)
Supabase, staging project, **SQL Editor**:
```sql
select code, name_en, active, aliases from sports order by name_en;
```
Expected today: Table tennis `false`; the other eight rows `true`.

## Switch Table tennis on (needs your approval as a database change)
1. On the staging website, sign in with your admin account. Open **/admin/sports**.
2. Find **Table tennis** (it shows "Off · code table_tennis · also: ping pong, …"). Click **Turn on**.
3. Expected: the row shows **On**. Nothing else changes.

## Acceptance after switching it on
| # | Where | Do | Expected |
|---|---|---|---|
| 1 | Website, Profile | open the Sports choices | eight sports, alphabetical: Badminton, Basketball, Football, Padel, Squash, Table tennis, Tennis, Volleyball. No "Other" |
| 2 | Website, Profile → a sport's level | open Table tennis | ten table tennis level descriptions |
| 3 | Android, then iPhone | close the app fully, reopen, open My details | the same eight sports, same order |
| 4 | Android/iPhone, Courts | search "ping pong" | clubs with a Table tennis court (none until a club adds one) |
| 5 | Staff settings of a test club | add a court and choose Table tennis | allowed; the club's sport filter then shows Table tennis |
| 6 | Post a game at that club | sport Table tennis | allowed |

## Add a new sport (test once, then decide whether to keep it)
1. /admin/sports → **Add a sport**. English name e.g. `Pickleball`; the code fills in (`pickleball`); optional other names. **Add sport.** It is created **Off**.
2. Click **Turn on**.
3. Check on the website and both apps, without any update: it appears in the sport choices in alphabetical order; its level sheet shows the general guide; in the app it uses the neutral mark.
4. To undo, click **Turn off**. It disappears from choices; anything already using it keeps it. A sport nobody used can also be deleted by a developer; a used one cannot be deleted by design.

## Switch a sport off (any time)
/admin/sports → **Turn off**. Expected:
- it disappears from profile, game, court and coach choices and from filters;
- existing courts keep working (switch a court off separately to stop bookings);
- past and upcoming bookings, games and players' levels are unchanged;
- names stay on old records.

## Permissions (tested)
- Players and club staff cannot add, rename or switch sports. The database refuses them, whatever the app does.
- Staff choose among the sports that are On for their own courts.

## Decision for you
- **"Other"**: keep it as a court type that players never see (today's behaviour), or switch it off. Switching it off keeps existing "Other" courts working, but stops new ones.
