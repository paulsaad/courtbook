# Aux overnight 14→15 Dec: release acceleration (record)

Branch `aux/090-final-prep` from #474 `a608ea4b` (P12 `65d06c92` + #474), draft PR, DO NOT MERGE, not a candidate.
Backend under test: #467 `852f69d3` drafts in manifest order with **0144 last**, schema `ae0d9b04`. Nothing was merged,
frozen, promoted, deployed, built, published or activated; no credential or setting changed.

## Changes (app)

| Commit | What |
|---|---|
| `c47bc0e6` | Reception may close and reopen courts (`close_court: 1`, as `staff_block` and the blocks delete policy; Paul 14 Dec). Reopen no longer says "already reopened" when the closure is only hidden from the caller: membership read afresh (found tonight: a removed receptionist, another club's staff or a player were told "Already reopened"; the database had removed nothing). Adversarial reopen journey |
| `795d3161` | Contract inventory (135 functions) |
| `5bebd1ac` | Native fingerprint only from a lockfile-exact `node_modules` |
| `79967be0` | Preflight fault injection (32 cases), app-side numbering script |
| `8d48aaa7` | Journeys on Beirut club time (DST-safe, T2), clock matrix summer rows, money adversarial journey |
| `01652cb7`, `b143b116`, this commit | expected-delta check, parity revision 2, release preparation, physical plan revision 3, pilot guides, sustained run |

## Results on the exact code (mobile tree unchanged since `8d48aaa7` except tests and scripts)

| Suite | Result |
|---|---|
| Reopen adversarial (WS3/WS4) | **33/0**; control without the fix: 3 caught (P6, P7, P12) |
| Owner journeys | 34/0 |
| Club journeys | 210/0 |
| Revocation | 11/0 |
| Money adversarial (WS26) | 9/0 |
| All five above with 0144 applied last | same results |
| Authorization sweep (WS9) | 82 club functions × 2 callers with another club's id: no data returned; 29 targeted escalation and privacy probes refused |
| Player journeys 090m | 166/0, 6 skipped (unchanged set) |
| Lost-answer gate | 15/15, 6 controls caught |
| Recovery | 5/5 |
| Payment journeys | 74/0, 2 skipped (unchanged set) |
| Clock matrix, new summer rows | 9 runs × 1606/1606 (23:30, 00:30, month end; Beirut, UTC, Stockholm) |
| CI checks job, clean checkout | PASS, jest 3805/3805 |
| Sustained mixed workload, 30 min (WS23) | 241,162 operations (7,701 player bookings, 7,699 cancellations, 192 closures, 136 reopenings, 188 walk-ins, 2,502 card payments, club switching and reads; the rest expected refusals: slot taken, outside hours, the owner has no rights at Tripoli); **0 unexpected, 0 slower than 3 s**; invariants all 0: overlapping bookings, booking under a closure, overlapping closures, duplicate payment request, payment or closure under another club, overpaid booking. Local, not a capacity claim |
| Preflight faults | 32/32 as expected |
| Expected delta | PASS; control FAIL |
| Lost-response files | UNCHANGED at 2881a8ee, 8ed86be5, 65d06c92, a608ea4b and every commit tonight |
| Fingerprints (clean `npm ci`) | staging `8bc51445`, pilot `76f56534` |

Details: `RELEASE-PREP-090.md`, `CLUB-OWNER-PARITY-090.md` (revision 2), `CONTRACT-INVENTORY-090.md`,
`PHYSICAL-ACCEPTANCE-090.md` (revision 3), `docs/pilot/*`.
