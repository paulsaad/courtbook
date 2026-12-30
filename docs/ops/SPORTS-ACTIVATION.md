# All 12 sports at public launch (plan, 30 Dec; nothing switched on)

**Staging keeps the four new sports off** until the closed test has ended: its app shares staging's database and would offer a yoga
game, which the database refuses. The switch below refuses to run on staging. Production is separate, so it needn't wait.

**Five to switch on in production, not four.** Production will have 7 of the 12 on after the rollout. Table tennis arrives switched off
there (0100) and without an Arabic name; the switch adds the name the app already uses.

| Sport | Lessons | Booked at a club | Games | Levels |
|---|---|---|---|---|
| Personal training, yoga | yes | no | no | no |
| Skiing | yes | no | no | yes |
| Swimming | yes | by lane | no | yes |
| Table tennis | yes | by table or court | yes | yes |

| # | When | What | Who |
|---|---|---|---|
| 1 | Launch day is finished (LAUNCH-DAY B1–B20): database 0178, new website serving | — | — |
| 2 | Both production builds are on Paul's phones (C1, C2) | Phones first show 7 sports | Paul |
| 3 | `GO production sports on` | `switches/sports-on.sql` in the LIVE project's SQL Editor. 12 rows, all "on" | Paul |
| 4 | At once | Reopen the app: 12 sports, English and Arabic, each with its icon. Find a coach offers all 12. Courts adds swimming and table tennis only. Find a game adds table tennis only. Website the same | Paul |
| 5 | Before the store submission | Store keywords with `swimming,yoga` (Aux's prepared version), screenshots if they show the sports | Aux, Paul |

This is before anybody outside sees the app, so the public launch has all 12 from the first minute. No build, update or website is needed.
A sport with no coach or club yet shows an empty list; that is true for all 12 at the start.

**Back:** `switches/sports-new-OFF.sql` (the four), or one sport in Admin → Sports. Nothing is deleted.
**Tested** on a rolled-out copy of production: `sports_on.sh` 18 checks (each sport's lessons, courts, games and levels; one lane, two players;
refusals; off again) and `lanes.sh` 9 checks. Not tested by hand anywhere: staging can't show it, so step 4 is the first look on a phone.
**Staging later:** when the closed test ends, Admin → Sports on the staging website, one by one.
