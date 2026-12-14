# Aux full day 15 Dec: final convergence (record)

Branch `aux/090-final-day` from #478 `5037e369` (draft, DO NOT MERGE, not frozen). Backend: #467 `852f69d3` drafts in
manifest order, 0144 last, schema `ae0d9b04`. Nothing merged, frozen, promoted, deployed, built, published or activated.

## App changes today

| Commit | Change | Why |
|---|---|---|
| `7a6aa6cc`, `924d68c0` | Closure details before reopening: chevron and "Tap for details" on a closure; `desk/closure` screen read afresh (court, date, time, reason, weekly or one-off); Reopen there with confirmation; nothing offered for gone or ended closures | WS6: a small, unobvious target; the wrong closure must be hard to remove |
| `6934c875` | Home: with an upcoming booking, the next booking comes before the areas question | WS14: the question pushed the booking below the fold |
| `ff76cc66` | crash-report route allowlist gains `closure` | caught by CI checks (allowlist test) |

## Findings

| # | Finding | Kind | Resolution |
|---|---|---|---|
| D1 | Reopening was hard to find and one tap from a removal dialog on a 40 pt cell | usability | details screen (above) |
| D2 | Home hid the next booking under the areas question | usability | order (above) |
| D3 | Chekka's "12 h" free cancellation | not a defect | per-club setting `cancel_cutoff_hours` (default 6) set to 12 in Aux's screenshot fixture; the app shows the club's value as the website does; bookings snapshot it (0127) |
| D4 | Screenshots 22 and 25 showed the overview and "Booking not available" | harness | 22 opens the calendar through its tab; 25 passes the booking's date; both now show the populated workflow |
| D5 | Player journeys G-open-1/2/4 failed in 2 of 11 full runs, both under heavy machine load | test harness | B's join landed after the 10 s wait (B was accepted moments later); C and D shared one client, so under load both calls could go as D. Wait 30 s; separate clients per phone. The server always held the limit (2 accepted, never 3) |
| D6 | A 0.8.0 update is live on the staging channel (Paul's run 68, 12 Dec, `31002d48`) | fact | recorded in the rollback instructions |
| D7 | The build branch after promotion needs three record changes, not one | release process | `post-freeze-check.sh` allows exactly those |

## Evidence generated today (exact revisions in the final report)

- Reopen adversarial 36/0 (3 new: details read for staff, refused for others, weekly flag).
- Closure details render tests 8/0.
- Desk sequences 16 × 40 steps; control fails 14/16.
- Home order 2/0; control fails 1.
- Post-freeze check: PASS on the rehearsal; 6 controls refused.
- Expected delta: PASS; 8 controls refused.
- Main's four-file self-test 10/10 on this branch.
- Native prebuild inspected: Android permissions after merge are coarse location, internet and vibrate; RTL off; MapLibre autolinked on Android and iOS; iOS when-in-use location only, reduced accuracy, no photo or camera strings.
- Fingerprints unchanged: staging `8bc51445…`, pilot `76f56534…`.

## Final regression (newly generated today)

App code `3a8cd818`. Club suites ran at `f81c8384` (app code `ff76cc66`; the only later app change is the closure hint
word on the calendar, which no suite reads). All with draft 0144 applied last.

| Suite | Result |
|---|---|
| Club journeys / owner / reopen adversarial / revocation / money adversarial | 210 / 34 / 36 / 11 / 9, 0 failed |
| Player journeys 090m | 167 passed, 6 skipped (the same six); 8 consecutive clean full runs after the harness fix, 2 of them under concurrent CPU load |
| Lost-answer gate | 15/15, 6 controls caught |
| Recovery | 5/5 |
| Payment journeys | 74 passed, 2 skipped (CJ-0, PM-1: they need a server **without** 0132, which the 0.9.0 stage cannot be; both concern online fee payments, which stay off) |
| CI checks job, clean checkout at `3a8cd818` | PASS, jest 3833/3833 |
| Preflight faults (numbered rehearsal of the final head) | 32/32 as expected |
| Post-freeze check (rehearsal) / controls | PASS / 6 refused |
| Expected delta (head and numbered rehearsal) / controls | PASS / 9 refused |
| Lost-response files | UNCHANGED at every commit; Main's self-test 10/10 |
| Native fingerprints (clean `npm ci`) | staging `8bc51445fe839a8fd6442c7787a03dbb27db6462`, pilot `76f56534835646eca7f6b8658f8260a99fa7c37a` |
| GitHub `stage-compat` | 54 missing at 0135 (0.9.0-only, by design; +1 = the closure read's `series_id`), 0 regressions |

Inherited and still applicable (app code paths unchanged): map and Arabic layout checks, notification contract tests,
photo-off tests, Main's backend suites on the same drafts.
