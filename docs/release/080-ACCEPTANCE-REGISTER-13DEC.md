# 0.8.0 acceptance and release register — state on 13 Dec (Main, WS7)

Supersedes the 0.8.0 rows of `docs/club/090/RELEASE-REGISTER-090.md` where they differ. Facts reported by Paul on
13 Dec are marked **(Paul)**; facts read from GitHub by Main are marked with the run. Nothing here was run tonight.

## Code and builds

| Item | State | Evidence |
|---|---|---|
| Correction #448 (date rollover + payment wording) | **merged into the release line**: `31002d48`, OTA-compatible (fingerprint `f9a193d7`) | (Paul) |
| `build/080-c9` | fast-forwarded to the #448 line | (Paul) |
| EAS variables, builds | verified; environment restrictions unchanged | (Paul) |
| OTA preflight | **#67 passed** | (Paul) |
| OTA publication | **#68 passed**, run 49024764595 | (Paul) |
| Installed | Android 0.8.0 **build 3** shows the Code Update; iPhone 0.8.0 **build 4** shows the Code Update | (Paul) |
| Staging database | 0135 (127 applied, nothing pending), `legacy_booking=refused`, push off | run #359, 12 Dec 22:04 UTC |
| Frozen candidate 9, both installed builds, historical evidence | preserved; not touched | — |

## Device fixtures dfx-080 (done; never repeated)

| Step | Run | Result |
|---|---|---|
| Verify before | #354 (18:11 UTC) | 5 accounts, 2 clubs, 16 bookings, 8 games; census before taken |
| Retire | #355 (20:43 UTC), 49023971818 | 5 accounts banned, sessions and refresh tokens deleted |
| Post-retirement check | #356, 49030919751 | passed |
| Remove (1st) | #357 | refused (phrase mismatch); nothing changed |
| Remove | #358, 49031795295 | 0/0/0/0 after; one transaction; in-transaction check: every real row unchanged |
| Final check | #359, 49032060410 | passed |
| Confirmation audit | — | 11 confirmed with confirmations, 3 seeded same-transaction cancels without, 2 later cancels with, 0 missed, 0 queued **(Paul)** |
| Census after | — | all 238 fixture rows gone; 70 of 72 tables' real rows unchanged; `push_events` 17 → 0 and `deletion_worker` changed: **explained by retention and the worker heartbeat, not fully proven** (WS1, `docs/release/device-fixtures/census-v2/WS1-CENSUS-DISCREPANCY.md`); two read-only checks proposed |

The fixture accounts no longer exist. No remaining test uses them.

## Device acceptance — passed (Paul, on the installed builds with the Code Update)

Authentication · double-tap booking · simultaneous booking · account switching · cancellation inside and outside the
cut-off · matchmaking · join approvals · chat and keyboard · notification counters · offline · session retention ·
largest font · payments disabled on iPhone.

## Remaining (open) — with a non-fixture account (Paul's staging tester or his own staging account) on the demo club

| # | Item | Why open | How to close (no fixture account) |
|---|---|---|---|
| O-1 | Date rollover, physical retest | #448's fix needs a device that crosses midnight Beirut on the booking screen | 23:50–00:10 Beirut: open Book on the demo club for "today", leave the app open past 00:00, confirm the day header and slots move to the new day without a restart, then book one slot the next day and cancel it |
| O-2 | Price change, physical | the price-acceptance path (quote → changed → accept) has passed in the browser journey and the API suite, not on a phone | needs one price change on the demo club while the phone shows the sheet: a staging write by the club's staff page; **Paul decides** whether to authorize it (two minutes, demo club only, then restore the price) |
| O-3 | Lost response, conclusive | a device cannot cut the response deterministically; automated: retry with the same token returns the same booking (API A2/A3), the app finds it by its token (A5) | accept on the automated evidence plus one airplane-mode attempt, or wait for the 0.9.0 deterministic mechanism (WS14) |
| O-4 | TalkBack / VoiceOver, full pass | partial so far | one pass each on the booking, cancel and chat flows with the screen reader on |
| O-5 | Fixture census discrepancy | WS1 above | two read-only checks in the morning |

Order with 0.9.0: these can be closed before or after the 0.9.0 promotion; the 0.8.0 app's paths are checked at every
0.9.0 stage (promotion rehearsal C0135–C0149). If O-1/O-2 are done after promotion, record the stage they ran at.
