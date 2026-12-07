# Club roles prototype (§12–§15, 7 Dec) — NOT a migration

Disposable. Proves the design in `docs/club/ARCHITECTURE.md` against the candidate's real functions and policies.
It never runs against `courtbook_test` itself, staging or production, and it is not part of the release chain or CI.

| File | What it does |
|---|---|
| `schema.sql` | Roles owner / manager / receptionist on `club_staff`; append-only `club_access_log`; helpers `club_rank`, `club_rank_at_least` (reads), `club_can` / `require_club_rank` (changes, membership row held FOR SHARE); owner continuity trigger; member administration; invitations with inviter confirmation; ownership transfer with admin approval |
| `rewrite.sql` | Rewrites all 33 staff-gated functions and all 15 staff policies from `is_staff_of` to their minimum rank (table `rank_map`), straight from `pg_get_functiondef` / `pg_policies`; fails if any gate is missed |
| `build.sh` | `courtbook_test` → template copy `proto_club_roles` → schema → rewrite. `CONTROL=<fault>` plants one fault |
| `test.sql` | 106 single-session checks: receptionist, manager, owner, player, cross-club, one account in two clubs, admin, revocation, role change, invitations, transfer, no gate left behind |
| `conc.sh` | §13 races in separate sessions (23 checks) |
| `test.sh` | Everything: clean run, 5 planted faults each caught, races, race control |

Run (after `supabase/tests/run.sh` has built `courtbook_test`):

```
supabase/prototypes/club_roles/test.sh      # ends with ALL GREEN; about 20 s
```

Result on `cand/080` 449909b6: 106/106, controls nomin / silent / reuse / noowner / nolock all caught, races 23/23.
