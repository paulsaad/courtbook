# The 12 sports (Paul, 29 Dec: "prepare as proposed, immediately after Release B; off until the website and apps support them")

| Sport | Lessons | Booked at a club | Games | Levels |
|---|---|---|---|---|
| the eight of today | yes | court | yes | yes |
| Personal training | yes | no | no | no |
| Yoga | yes | no | no | no |
| Skiing | yes | no | no | yes |
| Swimming | yes | by lane | no | yes |

Stage s19: 0177 (rules in the database, the four sports OFF), 0178 (hardening). `backend-manifest-0177.json`.

Order, each step its own GO:
1. Release B is applied and accepted on staging (0176).
2. This branch on int, all CI green. Verified backup, 0177; verified backup, 0178.
3. Website on staging (reads the rules). `stage_attest`, record, then the staging apps (Aux's `aux/128-sports`).
4. Paul looks at names, icons and Arabic in the admin page while the four are off.
5. Switched on in the admin page ONLY when every app that shares the database supports them. c6.1 (closed test, same
   staging database) does not: it would offer a yoga game, which the database refuses. So not during the closed test,
   unless its testers have the new app first.
6. Production: 0177 and 0178 are part of the launch migrations; the four go on after the website and store apps are live.

Undo: 0178_down (empty), 0177_down (refused once a new sport is on or used; then switch it off instead).
Tests: `supabase/tests/activities/rollback_s19.sh`, `supabase/tests/activities/capabilities.sh`.
