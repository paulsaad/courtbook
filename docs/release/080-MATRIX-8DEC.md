# 0.8.0 local matrix on int/080-8dec (8 Dec)

Head tested: `70169ed6` (every suite), then `3925f242` (R12 fix: `ops/backup_restore.sh` rerun alone PASS; CONTROL=nodata fails R4–R12 as it must).
Runner: `LOCAL_PGPASSWORD=… bash supabase/tests/run_all_local.sh`, one run, nothing else on the database. The cloud environment restarted twice during the run; the remaining suites were run by the same commands on the same head (marked below). Mobile dependencies were installed locally (`npm ci` in mobile/), so the app suites now run.

Result: **162 suites, 161 passed, 1 failed (backup R12, fixed in 3925f242)**. Web vitest 2,239 passed, 1 skipped. App jest 1,612/1,612. Web and app tsc clean.

```
run.sh                               ok     64s  SUITE OK
apple__apple_tokens.sh               ok      2s  ok    B5 and is idempotent
audit__authz_fuzz.sh                 ok     12s  RESULT: PASS: 0 cross-user write(s) or contact leak(s) in 372 calls
availability__availability.sh        ok      8s  18 checks, status 0
availability__integration.sh         ok    110s  48 checks, status 0
availability__perf.sh                ok    176s  ```
availability__web_measure.sh         ok     92s  | 500 | old | 19240 KB | 157 KB | 9 / 256 KB | 2 / 11 KB |
blocks.sh                            ok     31s  BLOCKS SUITE OK
candidate__release_set.sh            ok      0s  RELEASE SET: PASS
chat_access__removed_blocked.sh      ok      3s  ok   D3 players cannot read reports or their copies of reported text (admin only)
chat_privacy__notice.sh              ok    148s  0102 chat notices without text: PASS
club_setup__club_setup.sh            ok      1s  RESULT: PASS
confirmations__c0123.sh              ok     27s  0123: all checks passed
confirmations__c0123_controls.sh     ok    109s  c0123 controls: every planted fault caught
confirmations__c0123_undo.sh         ok     19s  RESULT: PASS
confirmations__grace.sh              ok     30s  grace: all [all] checks passed
confirmations__immediate.sh          ok     21s  status 0
desk__walkin_requests.sh             ok     12s  walk-in request ids: all checks passed
favourites__club_coordinates_audit_test.sh ok      0s  RESULT: PASS
favourites__club_favourites.sh       ok      1s  RESULT: PASS
favourites__club_favourites_concurrency.sh ok     10s  RESULT: PASS
finance__finance_check.sh            ok     39s  FINANCE CHECK FIXTURES: PASS
fixes__d3_time.sh                    ok     12s  D3-R1 two desks enter the same recent walk-in at once: one booking, the second desk gets sl
fixes__run_fixes.sh                  ok     57s  RESULT: PASS
integration__m1_0123.sh              ok     41s  integration m1+0123: all checks passed
integration__m1_0123_controls.sh     ok     43s  ok   CONTROL=money is caught by I1
integration__m2_m14.sh               ok      0s  RESULT: PASS
legacy__enforce.sh                   ok      3s  LEGACY ENFORCEMENT: PASS
m1__m1.sh                            ok     11s  M1: all checks passed
m1__m1_controls.sh                   ok     35s  ok   CONTROL=plant is caught by .*redefines courts_keep_booked_active
m1__no_reopen.sh                     ok      0s  no migration after 0126 reopens M1
m1__served_website.sh                ok      5s  ok   W7 a non-https origin outside the test harness is refused
m10__moderation.sh                   ok      2s  RESULT: PASS
m2__deletion.sh                      ok      0s  RESULT: SKIP (superseded)
m2__deletion_races.sh                ok      0s  RESULT: SKIP (superseded)
m3__hardening.sh                     ok      5s  RESULT: PASS
m3__hardening_races.sh               ok     14s  RESULT: PASS
m3__history_0075.sh                  ok      0s  RESULT: PASS
m3__live_0067.sh                     ok     14s  RESULT: PASS
m3__live_0072.sh                     ok      7s  RESULT: PASS
m3__live_0073.sh                     ok      1s  RESULT: PASS
m3__live_0074.sh                     ok      5s  RESULT: PASS
m3__live_package1.sh                 ok     11s  RESULT: PASS
m3__live_package3.sh                 ok     11s  RESULT: PASS
m3__match_detail_0067.sh             ok      3s  RESULT: PASS
m3__post_token.sh                    ok     10s  RESULT: PASS
m3__row_types.sh                     ok      1s  RESULT: PASS
m3__safety.sh                        ok      5s  RESULT: PASS
m7__demo_hidden.sh                   ok      9s  RESULT: PASS
m7__live_0078.sh                     ok      6s  RESULT: PASS
m8__onboarding.sh                    ok      2s  RESULT: PASS
m80__age.sh                          ok      1s  RESULT: PASS
m83__cancel.sh                       ok      1s  RESULT: PASS
m85__rehearsal.sh                    ok      7s  RESULT: PASS
m85__unpublished.sh                  ok      4s  RESULT: PASS
m86__deletion86.sh                   ok     23s  RESULT: PASS
m86__old_app_answers.sh              ok      0s  }
m86__ported_deletion_races.sh        ok     16s  RESULT: PASS
m86__races86.sh                      ok     16s  RESULT: PASS
m86__worker_check.sh                 ok      3s  PASSED 24 of 24
migrations__sequence.sh              ok     73s  migration sequence: all 51 checks passed
notifications__contract.sh           ok     20s  PASSED 54 of 54
notifications__conversations.sh      ok     17s  PASSED 70 of 70
notifications__realtime_0122.sh      ok      1s  PASSED 8 of 8
notifications__retry.sh              ok     92s  PASSED 95 of 95
ops__backup_restore.sh               FAIL   10s  BACKUP/RESTORE REHEARSAL: FAIL
ops__health.sh                       ok      9s  HEALTH CHECKS: PASS
payments__court_price_never_online.sh ok      0s  RESULT: PASS
payments__cutoff_snapshot.sh         ok     11s  33 checks, status 0
payments__cutoff_snapshot_undo.sh    ok      1s  7 checks, status 0
payments__fee_online.sh              ok     15s  RESULT: PASS
payments__fee_whole_cents.sh         ok      1s  RESULT: PASS
payments__fees_callbacks.sh          ok      0s  RESULT: PASS
payments__m12_checks.sh              ok     10s  RESULT: PASS
payments__m12_m1_m3.sh               ok     11s  RESULT: PASS
payments__optional.sh                ok      3s  optional at launch + hold replacement: PASS
payments__platform_fault_owed.sh     ok      8s  RESULT: PASS
payments__reconciliation.sh          ok      2s  RESULT: PASS
payments__refund_backlog.sh          ok      1s  PASSED 8 of 8
payments__rollback_0105.sh           ok     10s  RESULT: PASS
payments__rollback_0106.sh           ok      9s  RESULT: PASS
payments__simulator__controls.sh     ok    120s  ok   CONTROL pre0132 caught (S25a S25c S28a S30a S31a S36a S36b S39a fail)
payments__simulator__sim.sh          ok     39s  PAYMENT SIMULATOR: PASS
photo__player_photos.sh              ok     15s  ok   H10f the legitimate paths still work as the server key: account deletion (delete_accou
photo__player_photos_rollback.sh     ok     23s  ok   R6b the version sequence exists with the feature and only then
photo__screening_cap.sh              ok      4s  PASSED 20 of 20
photo__screening_publish.sh          ok      7s  PASSED 46 of 46
pilot__pilot_config_check.sh         ok      1s  RESULT: PASS
pilot__rollback_0093.sh              ok      5s  RESULT: PASS
price__price.sh                      ok     26s  price acceptance: all checks passed
price__price_controls.sh             ok     53s  price controls: every planted fault caught
price__price_undo.sh                 ok      6s  price undo: all checks passed
privileges__live_checks.sh           ok      5s  ok   L7 after the rollback the preflight is all ok again (the measured state is restored)
privileges__table_privileges.sh      ok     16s  ok   D07 player: direct update of own level — before: 0 | after: refused
push__push.sh                        ok     29s  PASSED 104 of 104
push__push_controls.sh               ok    114s  push controls: every planted fault caught
push__push_undo.sh                   ok     10s  RESULT: PASS
races__adversarial_m12.sh            ok     11s  RESULT: PASS
races__booking_races.sh              ok     12s  RESULT: PASS
races__booking_races_fee.sh          ok     17s  RESULT: PASS
races__closed_account_booking.sh     ok     52s  RESULT 22 ok, 0 failed
races__court_deactivation_race.sh    ok      4s  RESULT: PASS
races__deletion_lock_order.sh        ok     25s  RESULT: PASS
races__game_court_cancel_race.sh     ok      5s  RESULT: PASS (122 checks)
races__idempotency_limits.sh         ok      4s  32 ok, 0 failed
races__lock_scope.sh                 ok      4s  RESULT: PASS
races__payment_gaps_m12.sh           ok      7s  RESULT: PASS
races__photo_preapproval.sh          ok     16s  RESULT: PASS (122 checks)
races__photo_races.sh                ok      3s  RESULT: PASS (66 checks)
races__role_matrix_m12.sh            ok      7s  RESULT: PASS
races__stress_m12.sh                 ok      7s  RESULT: PASS
rebrand__matchslot_texts.sh          ok     12s  ok   T5b 0104 applies again after the undo, with the same result
repeat_use__repeat_use.sh            ok      3s  RESULT: PASS
safety__coach_reports.sh             ok      2s  PASSED 21 of 21
sports__preflight_0100.sh            ok      5s  RESULT: PASS
sports__sports_catalogue.sh          ok     23s  ok   C21b re-applying 0078 drops the search clauses; re-applying 0100 restores them and 'pi
sports__sports_catalogue_rollback.sh ok     18s  ok   R3b the catalogue applies again after a rollback
staff_day__realistic_day.sh          ok      1s  41 ok, 0 failed
staff_moves__activation.sh           ok    236s  existing suites converted for F1: PASS
staff_moves__compat.sh               ok    162s  existing suites with the F1 draft: PASS
staff_moves__run.sh                  ok     84s  staff moves check what the desk saw: PASS
staff_ops__staff_ops.sh              ok      1s  RESULT: PASS
synth__synth.sh                      ok     14s  SYNTH: PASS
tools__gcloud_readonly.sh            ok      0s  GCLOUD READ-ONLY CHECK: PASS
web_accept_finish.sh                 ok      0s  RESULT: PASS (9 checks)
web_e2e__preview.sh                  ok     93s  28-admin-club-desktop.png  admin  /admin/clubs/batroun → /admin/clubs/batroun  [200]
web_e2e__run.sh                      ok    475s  BROWSER JOURNEYS: PASS
web_e2e__visual_snap.sh              ok    113s  [["home-out","mobile",200,"/"],["home-out","desktop",200,"/"],["signin","mobile",200,"/logi
races__booking_races_fee             ok     17s  RESULT: PASS
m86__pipeline_e2e                    ok     17s  ALL: PASS
chat_privacy__volume_small           ok     10s  postcheck: 8/8 OK; chat notices without the mark: 0
audit__run_audit_HEAD                ok     12s  RESULT: PASS
api__journey                         ok      5s  RESULT: PASS
api__security                        ok      1s  RESULT: PASS
api__native                          ok      7s  33 ok, 0 failed
api__gateway                         ok      2s  RESULT: PASS
api__gateway2                        ok      8s  RESULT: PASS
api__ledger                          ok      2s  RESULT: PASS
workflow__backup-restore-precheck    ok      4s  all restore precheck tests passed
workflow__credential-environments-mutations ok      7s  29 passed, 0 failed
workflow__deletion-retry-probe       ok      0s  RESULT: PASS
workflow__eas-build-env.test         ok      1s  eas-build-env: 13 ok, 0 failed
workflow__eas-credentials-check.test ok      0s  eas-credentials-check: 12 ok, 0 failed
--- continued after an environment restart (same head, same commands)
workflow__live-db-interrupt          ok    138s  all interruption tests passed
workflow__live-db-rehearsal          ok    156s  PASS: 0 failure(s)
workflow__live-db-tls                ok      3s  PASS: 0 failure(s)
workflow__secret-guard-cases         ok      0s  38 passed, 0 failed
workflow__staging-0111-0112-steps    ok     29s  STAGING 0111/0112 WORKFLOW REHEARSAL: PASS
workflow__staging-0115-0122-steps    ok     49s  STAGING 0115-0122 WORKFLOW REHEARSAL: PASS
workflow__staging-050-steps          ok     33s  STAGING 0.5.0 WORKFLOW REHEARSAL: PASS
workflow__staging-080b-steps         ok     16s  STAGING 0.8.0 B STEPS: PASS
workflow__staging-apply-outcome      ok     23s  STAGING APPLY OUTCOME REHEARSAL: PASS
workflow__staging-m12-steps          ok     48s  STAGING M12 WORKFLOW REHEARSAL: PASS
workflow__staging-migration-adversarial ok     27s  STAGING MIGRATION ADVERSARIAL REHEARSAL: PASS
workflow__staging-pilot0093-steps    ok      7s  RESULT: PASS
workflow__staging-postapply-gate     ok     23s  STAGING POST-APPLY GATE: PASS
workflow__staging-rc87-steps         ok      5s  RESULT: PASS
workflow__staging-release-sequence   ok     18s  STAGING RELEASE SEQUENCE REHEARSAL: PASS
web__tsc                             ok     33s  
web__vitest                          ok    222s     Duration  214.55s (transform 5.38s, setup 0ms, collect 51.81s, tests 82.09s, environment
app__tsc                             ok     21s  
app__jest                            ok     95s  Force exiting Jest: Have you considered using `--detectOpenHandles` to detect async operati
```
