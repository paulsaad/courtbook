# 0.9.0 backend readiness register (Main), after the #435/#434 review round 2 (11–12 Dec night)

**Nothing is merged, migrated, deployed, built, loaded or activated.** Heads and evidence are in the final integrated
proposal (#435's description and its round-2 comment). Each row is DONE (implemented, tested locally, CI green), OPEN
(needs a decision or an authorization), or NOT BUILT (proposal only).

| Area | Item | State | Evidence |
|---|---|---|---|
| Booking safety | exclusion constraint + court locks; duplicate requests; lost responses; contention at N = 2, 5, 10 | DONE | `contention.sh` 91, `stress.sh`, `reception.sh` RX5–RX6, core `run.sh` |
| Booking safety | the desk's operations against each other (payments, club cancellation, shortening, no-show/arrival, move, retries) | DONE | `reception.sh` RX1–RX7 (16, every race proven waiting) |
| Financial integrity | ledger conservation (20 seeds × 2 rules), money examples, reconciliation of two drawers and the staff close | DONE | `conservation.sh`, `money_examples.sh`, `reception.sh` RX7, `staff_close.sh` |
| Financial integrity | one money-visibility rule (D-M1, OD-3) on every read, CSV = report | DONE | `money_visibility.sh` 63 (7 callers × 5 days × 8 reads), `portal.mjs` C2/C3 |
| Financial integrity | sustained simulation | DONE | 20 min at `665df333` (57,064 ops, 0 failures); 120 s in every matrix; a 20-min run at the final head is in the round-2 comment |
| Security | onboarding: explicit list, races, deadlock-free lock order, forged exemptions, demo flag | DONE | `setup_boundaries.sh` 46 (+8 controls), `setup_races.sh` 12 (+3 controls), `setup_stress.sh` (0 deadlocks) |
| Security | internal helpers: strict 0144, reviewed client set | DONE | `helper_grants.sh`, `helper_grants_strict.sh` H1–H5, inventory check |
| Security | access matrix | DONE | `access_matrix.sh` 590 |
| Privacy | notes after account closure, both orders; guest removal requests; ledger reasons erasable only by the privacy functions | DONE | `booking_notes.sh` 27 (+2 controls), `privacy.sh` 18 (+2 controls), `portal.mjs` G-UI |
| Privacy | 400-day retention in the authorized 15-minute worker, failures recorded and reported | DONE (code) / OPEN (runs only once 0141's successor and the worker are deployed) | route tests (`deletionRoutes.test.ts` 77), `privacy.sh` R1–R4 |
| Privacy | policy amendments; accounting-record retention; club departure | OPEN: PD-P2, PD-P3 (legal advice) | `PRIVACY-AND-RETENTION-090.md` |
| Backup | backup completeness and a restore rehearsal of the full 0.9.0 schema | DONE | `backup_restore.sh` (R0–R10, B1–B6, 2 controls) |
| Final database | the reviewed order everywhere (CI, build, matrix); promotion proposal with fingerprints | DONE (proposal) / OPEN (Paul authorizes each stage) | `MIGRATION-PROMOTION-PROPOSAL-090.md`, `promotion_manifest.sh` |
| Browser | portal journeys, clock-independent; an accessibility fix | DONE | `portal.mjs` 123 at 23:50 and 00:20 Beirut |
| Device fixtures | dfx-090-club.1 (two lanes, generations, permanent retirement, exclusion, interruption) | DONE (local) / OPEN (Aux's check; a staging workflow; Paul's authorization per load) | `dfx090.sh` 23 (+2 controls), `supabase/fixtures/dfx-090-club` |
| Acceptance infrastructure | web_accept and deployed_accept isolated, positive ownership for every deletion | DONE (local) / not run on staging (not authorized) | #434: `web_accept_fixtures_local.mjs` 21, `staging_deployed_local.sh` 43 |
| Contracts | native contract regenerated; Aux informed of every changed answer | DONE / waiting for Aux | `08-NATIVE-CONTRACT.md`, #432 comment 7636288258 |
| Decisions | PD-M2 (old debts: owner), PD-P1 (who processes removals), PD-F1 (fixture B4 and phones), PD-R1 (fixtures in lists) | OPEN (implemented as recommended) | `DECISION-REGISTER-11DEC.md` §F |
