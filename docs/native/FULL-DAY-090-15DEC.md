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
