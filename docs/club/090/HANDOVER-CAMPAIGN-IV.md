# MatchSlot 0.9.0 — Campaign IV handover (Main, night of 11→12 Dec)

Nothing was merged, frozen, promoted, applied, deployed, loaded, retired, removed, built, published, configured or
activated. Only local disposable databases were used. Everything is in draft PRs.

## 1. Heads

| Ref | Commit | State |
|---|---|---|
| #435 `club/090-decisions` | `914ff1b5` | **preserved**, untouched |
| round-2 database code | `c8c493c2` | **preserved** (an ancestor of `914ff1b5`) |
| #434 `test/080-web-accept-isolation` | `7eddb991` | **preserved**, untouched |
| **#439** `club/090-campaign4` (base #435) | see the PR head; code `a85c40ba` = the final matrix's `2c3d1866`; later commits are documents only | draft |
| **#438** `test/080-web-accept-c4` (base int, successor to #434) | `54d7ff34` | draft, CI green |
| int | `568006c0` | unchanged |
| candidate 9 / build | `56e79127` / `b4a7498d` | unchanged |

## 2. Defects found and fixed this night

| # | Defect | Where | Fix | Proof |
|---|---|---|---|---|
| 1 | A walk-in removal widened itself to every booking with the same name and phone (two people sharing a name or a family phone) | 0151 | removal only of explicitly ticked bookings; controlled reason codes; database-made reference | privacy.sh I1–I10; control `byname` fails I1, I8, I10, G8 |
| 2 | After a removal, a correction's free-text reason could put the name back | 0145 | reasons limited to a reviewed list on removed bookings (trigger, under the booking's share lock) | privacy F1–F5; privacy_races W7 |
| 3 | Fixture retirement refused whenever ledger reasons were populated (an account closure redacts them) | dfx-090-club `retire.sql` | ledger compared without `reason`; a changed reason must be the authorized redaction on a removed booking; drawers byte-identical | dfx090 G3a–G3f; the old file fails G3 |
| 4 | A retired fixture could be un-retired by server work | 0153 | `fixture_retired_permanently` for every caller | dfx090 G3f |
| 5 | Test clean-ups checked ownership and deleted in separate statements; a real person's row arriving in between was removed by cascade; 9 categories were not checked at all | `staging_web_accept.mjs`, `staging_deployed_accept.mjs` | check and delete in one locked transaction, re-selected and re-checked inside | #438: 37/37, 12/12, 43/43 deployed rehearsal; `7eddb991`'s script fails 12 |
| 6 | 0144 committed on its own: under `staging-db.yml`'s one-transaction apply, its record was written outside its transaction | 0144 (generator) | no BEGIN/COMMIT; appliers use `psql -1` | migration_interrupt.sh (M149 failed before; `CONTROL=commit` is caught) |
| 7 | The 93-day report took 2.1–2.4 s (every booking scanned once per day and column) | 0141 | set-based; plus an index for "created in the period" | perf_scale R-checks: rows identical; 1.17 s at 85,000 bookings |
| 8 | The day's money and the overview read every booking of the club (range containment the index cannot bound) | 0142 | bounds written out | 214 → 23 ms |

## 3. Results

See QUALIFICATION-CAMPAIGN-IV.md and the report comment on #439.
- **Final matrix:** 48 of 48 club090 suites; core 407/407; privileges PASS.
- **Controls:** 12 sets, each caught where expected.
- **Sustained runs:** mixed for 1 h (100,989 operations), plus booking, financial, roles and config for 15 min each.
  Every run had 0 unexpected errors, 0 deadlocks and 0 invariant failures.

## 4. Decisions for Paul (nothing was decided for him)

| Id | Question | Recommendation | Document |
|---|---|---|---|
| D-1 | A removed receptionist's open drawer can never be closed | removal or demotion refused while the member's drawer is open | OPERATIONS §WS15 |
| D-2 | Drawer open across days | decide; or a reminder | OPERATIONS |
| D-3 | Pay-ins and pay-outs | accept differences with notes for the pilot | OPERATIONS |
| E-1 | Late entry of cash received offline | accept for the pilot, or an owner-entered date | OPERATIONS §WS16 |
| E-2 | A manager refunding when the owner is unreachable | no (today) | OPERATIONS |
| E-3 | Cancelling a booking already checked in | allowed today; confirm | OPERATIONS |
| P-1 | "No customer names" hints on block, closure and invitation notes | yes (small) | PRIVACY-CAMPAIGN-IV |
| P-2 | A customer search in the URL appears in Vercel's request logs | POST search, or accept | PRIVACY-CAMPAIGN-IV |
| P-3 | Retention period for removal requests | legal | PRIVACY-CAMPAIGN-IV |
| P-4 | Identity check for removal requests beyond the checkbox | legal or operational | PRIVACY-CAMPAIGN-IV |
| B1–B7 | Club departure: notice, ownership of records, accounting period, refunds | legal | CLUB-DEPARTURE-PROPOSAL |
| R-S1, R-S2 | Sequence grants; extensions in `public` | after 0.9.0 | QUALIFICATION §3 |
| R-P1 | Phone search near budget at 2 years × 75 % | only if a club grows that large | QUALIFICATION §4 |
| WS22 | Backups are manual, so the RPO is unbounded | a daily approved run during the pilot | OPERATIONS §WS22 |

## 5. Not done, or blocked

- **C1:** there is no reviewed staging workflow for `dfx-090-club.1` (its loader refuses anything but a local copy).
  This is needed before club-mode device sessions on staging.
- **Native:** Aux must update the reviewed inventory and file list for this campaign's changes.
  `attest.py compare` shows the 5 changed drafts. Comment 7641175698 on #437.
- **#419** (record 0135) is still open; step 0 of the 0.8.0 sequence needs it.
- **Unverified here:** GitHub rulesets and environments (the proxy refuses those reads); the Supabase plan's automatic
  backups.

## 6. Documents (all in `docs/club/090/` on #439)

- PRIVACY-CAMPAIGN-IV.md
- INVARIANTS-090.md
- QUALIFICATION-CAMPAIGN-IV.md
- OPERATIONS-CAMPAIGN-IV.md
- ONBOARDING-REHEARSAL-C4.md
- CLUB-DEPARTURE-PROPOSAL.md
- DEVICE-SEQUENCE-080-C4.md
- STAGING-AUTHORIZATION-REGISTER-090.md
- backend-manifest-090.json
- PRIVACY-AND-RETENTION-090.md (updated, with the draft privacy page)

## 7. New suites and tools

In `supabase/tests/club090/`:
- privacy.sh (rewritten);
- privacy_races.sh;
- matrix_races.sh;
- reconcile.sh;
- money_window_time.sh;
- migration_interrupt.sh;
- perf_scale.sh;
- sustained.mjs (profiles, seeds, metrics).

Elsewhere:
- `supabase/tools/attest/` (attest.py, schema_fingerprint.sql);
- `supabase/tests/accept_cleanup_local.sh` and the two clean-up rehearsals (#438).
