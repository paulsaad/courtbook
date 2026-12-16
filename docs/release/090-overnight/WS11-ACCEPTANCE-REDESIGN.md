# WS11: release acceptance redesign (16 Dec)

**Status.** A design, plus the parts that already exist locally. Nothing in this document has been run against the deployed staging website tonight.

## Why the four broken links got through

| Layer | What it checked | The blind spot |
|---|---|---|
| `deployed_accept` (on staging) | D0 identity, D1 health, a signed-out club page; the 0.8.0 desk calendar with a role-less staff account (a receptionist on 0.9.0), a player's first booking, games | No 0.9.0 workspace page was ever opened on the deployed site. No owner, manager or non-member admin identity was used. No navigation link was followed. |
| `route_access` (CI, local build) | Every page × 6 kinds of person, as door checks | The route list predates 0.9.0 (only the three desk pages). The "desk" person was silently a receptionist after `walkin_ids` (fixture defect, fixed in #500). |
| `route_matrix` (club090, local, not in CI) | The 0.9.0 pages' doors per role | It asserted the admin's not-found as correct, which it is. It never asked whether the navigation offers those pages. |
| Unit `desktopShell` | The bar's links | It asserted the seven links unconditionally. The test encoded the defect. |

**The common cause.** Every check asked "does this door open for this person?" None asked "does every door this person is SHOWN open?"

## The stronger acceptance suite

Each item says where it runs. A deployed-environment result is reported only from a deployed run.

| # | Check | Local | CI | Deployed |
|---|---|---|---|---|
| R1 | **Authenticated navigation:** for each role, every link shown in the club navigation is clicked and must open, at desktop and phone width (`club_nav` N2) | done tonight | in the CI journey list (#500) | **to build:** the same journey signed in with real staging accounts (WS8) |
| R2 | **Direct access** of every club section per role: owner, manager, receptionist, player, another club's owner, platform admin, signed out (`club_nav` N1) | done | in CI | to build (same) |
| R3 | **Content assertions:** each page's own title and one fact from the database, e.g. the overview's court count equals `courts where active` | partly (portal S*) | — | to build |
| R4 | **Real operations with side effects:** walk-in → payment in an open drawer → void → close the drawer → report CSV row; each checked in the database (ledger row, `recorded_by`, drawer expected) | portal M*, C* (local) | — | to build, on a run-scoped temporary court, as `deployed_accept` does for the desk |
| R5 | **Unauthorized attempts:** direct RPC and table writes with another club's identifiers (`adversarial_rpc_ws3`, `adversarial_tables_ws3`, `escalation_ws3`) | done tonight | to add | n/a (database-level; the staging database must not be probed with writes) |
| R6 | **Website ↔ mobile API compatibility:** the five routes the installed 0.8.0 apps call are byte-identical (checked for b25abf11); 0.9.0 apps' RPC contract (Aux C1) | done | stage-compat | D-route probe to build: each app route answers its documented shape |
| R7 | **Deployment identity:** `/api/health/m1` commit = the authorized commit, Vercel "Ready" at that commit, project and branch alias (D0) | n/a | n/a | exists (D0) + the served-commit probe used on 15 Dec |
| R8 | **Failure and recovery:** offline / server error on each workspace page shows a named error with Try again; an expired session returns to the same section after sign-in (fixed tonight) | weak_network, portalReturn | partly | to build |
| R9 | **Every role's identity is what the test says** (the fixture defect class): each journey prints and asserts `my_clubs` rank for its actors before testing | club_nav, escalation | to add to all journeys | to build |

## Evidence rules (to keep reports honest)

- **Local:** a scratch database and a local build (this machine). It proves logic, not the deployment.
- **CI:** GitHub Actions on a commit. It proves the commit, not the deployment.
- **Deployed:** a run against `staging.matchslot.app` or the branch alias, with the served commit recorded. Only this proves what users see.

Each report line names its level. A local or CI result is never reported as deployed.

## Proposed order to adopt

1. **#500 (already prepared):** R1 and R2 in CI.
2. **A deployed workspace journey** (`deployed_club_nav`): R1, R2 and R3 with the WS8 accounts. Read-only, so it can run right after every staging-web deployment. Needs WS8.
3. **R4 on a temporary court** with run-scoped cleanup (the `deployed_accept` pattern), then R8.
