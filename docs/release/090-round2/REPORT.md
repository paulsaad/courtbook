# MatchSlot 0.9.0 — round 2 overnight qualification (Aux, 16 Dec): consolidated report

**Nothing was merged, published, built, migrated, or changed on staging or production.**
- #501, #502 (`eb0375e7`) and #503 are unchanged.
- All new work is on two isolated branches:
  - `aux/090-round2`: evidence, tests and documents;
  - `aux/090-ota-3`: the proposed successor, draft **#506**.
- All database work used disposable local copies of the 0.9.0 schema (`ae0d9b04` + the club090 fixture).
- Payments, push and photo uploads stay off.

## 11. Recommended candidate
**#506 `aux/090-ota-3` at `95a11186`** = #502 plus one correction (F-R2-MAP-1).
- It is JavaScript-only, with an unchanged native identity.
- An independent review found no blockers. Its should-fix and its vacuous-test finding are corrected.
- **Why change #502:** the map has never been drawn on the installed phones. In #502, any error thrown while the map draws takes down the whole Courts tab, and it does so again on every open while "Map" is remembered. On #506 the same error falls back to the list.
- **If you prefer the smallest change:** #502 remains a valid candidate. The two have the same fingerprints, and the same procedure applies.

## 1. Results of the 14 workstreams
| WS | New evidence | Result |
|---|---|---|
| 1 Qualify #502 | `deskQualification` (31 tests); before/after sweep of the 7 desk screens on `58318699` vs #502; 28 write methods watched | The 7 original defects are reproduced on the base and gone on #502. A failed read never writes. Booking, payment and authorization code is unchanged (no `lib/` diff). F-R2-WS1-1 (low) |
| 2 Booking endurance | 3 × 30 min on a local database, through the app's own code (§6) | **0 violations** in all three rounds. A harness race in the first run was found, proven and fixed (T-3) |
| 3 Operations audit | Every desk screen and action → entry, rank, backend call, state, failure, recovery (`WS3-WS4-operations-parity.md`) | Consistent. 5 hard-to-discover features recorded (D1–D5); nothing changed |
| 4 Parity | Calls extracted from both codebases (57 shared; every gap grep-verified) plus Main's website half | Role levels identical. 4 rows need your decision; owner money stays website-only (11 Dec decision); #500 has no mobile impact (confirmed by both sides) |
| 5 DST | Local database, 2026–2028 transitions, Cedars as configured and with a late price rule | Cedars today: the repeated hour is **not** bookable (correction to round 1). F-R2-DST-1 (medium, latent) and F-R2-DST-2 (low). Options A/B (§8) |
| 6 Map | Lifecycle and failure tests (one club, invalid coordinates, 10 toggles, style failure, offline, native throw) | **F-R2-MAP-1 found and fixed in #506.** F-R2-MAP-2 (low). Native drawing not claimed |
| 7 Accounts | Revocation while backgrounded (real poller + real client, local database); inventory of everything kept on the phone | No request while backgrounded; refused and closed on return. Every per-person record is keyed by account |
| 8 Messaging | 5-phone endurance (two phones on one account), reordered answers, lost sends, 1,150-message history, cancel mid-chat; plus a control | 0 violations; the control proves the check can fail. Unread polling (1.75×) not changed (benefit negligible). F-R2-WS8-1 (info) |
| 9 Performance | Measured at scale (§9) | Linear everywhere. F-R2-PERF-1 (low, optional, not in the candidate) |
| 10 Accessibility | Contrast recomputed for 20 colour pairs; round-1 render audit stands | All text pairs ≥ 4.5:1 except exempt ones. Two code comments overstate a ratio (both still pass). Device items in §14 |
| 11 Isolation | 8 identities × 7 database addresses through the real client module (56/56), plus a control (43 of 56 fail without the guard); release-excludes on #506 | A misconfigured build connects nowhere. The release bundle has no test entry points (104 checks + positive controls, PASS) |
| 12 OTA | Procedure with stop conditions S1–S8, rollback, interaction with Main (`WS12-ota-procedure.md`); identities at #506 | Ready. F-R2-OTA-1 (low): the form defaults are `publish` / `live` |
| 13 Test reliability | 14 mutants (booking, permission, messaging, finance); a full run in random order | 13 killed, 1 equivalent (unused export, T-1). **T-2: 10 suites only pass in file order** |
| 14 Final | Review of #506; full suites; fingerprints; diff scope | 264 suites / 3,902 tests pass in file order, in UTC+14 and in UTC−8. The diff is 6 files, all needed |

## 2. Defects by severity
| ID | Severity | What | Status |
|---|---|---|---|
| F-R2-MAP-1 | **medium** | An error while the map draws crashes the Courts tab, repeatedly | **fixed in #506** |
| F-R2-DST-1 | medium, latent | The website and the desk both place bookings by wall clock. A club open past midnight with a late price rule can book both autumn 23:00 hours, and one booking hides the other. Next occurrence: 30 Oct 2027. Not at Cedars today | your decision (A/B) |
| F-R2-DST-2 | low | The usage report puts both repeated hours in one bucket | with A/B |
| F-R2-MAP-2 | low | On Android, a map left loading in the background for more than 20 s shows "couldn't load" on return; one tap recovers | recorded |
| F-R2-WS1-1 | low | Several taps in the same frame start several reads (reads only, no writes) | recorded |
| F-R2-PERF-1 | low | Chat rows recompute day labels 3× per message (~0.1 ms per message in Node; slower on a phone) | optional change measured (3× faster) |
| F-R2-OTA-1 | low | The OTA workflow form defaults to `publish` / `live` (gates still apply) | recommendation |
| F-C5-2, F-C9-1, F-C4-1 | low (round 1) | Device-zone date helper; unread polling 1.75×; single-flight key without account | Main: helper optional; others unchanged |
| F-R2-WS8-1, F-C3-1 | info | Chat shows the newest 1,000 messages; same-token server race | by design / optional |
| T-1 | test | `outcomeFromCheck` in `lib/desk/walkIn.ts` is exported but never used | recorded |
| T-2 | test | 10 suites fail in random order: shared mocks and state between tests. They pass in file order and under both time zones. `--clearMocks` alone does not fix them | recorded; fix after 0.9.0 (tests only) |
| T-3 | test | The endurance check read the database while workers were still finishing, so 7 false "absent" results | fixed (`b6804ddc`) |
| T-4 | test | The boundary-scope test proved nothing (review) | fixed (`95a11186`) |

No defect was found in booking, payment, authorization or account isolation.

## 3. Root causes and proposed corrections
- **F-R2-MAP-1.** There was no error boundary around a native component that has never been seen working on the phones.
  - Correction: a boundary around the map only, which hands off to the existing fallback.
  - Each catch is reported as a fixed diagnostic message.
- **F-R2-DST-1/2.** Both clients and the usage report turn an instant into its wall-clock minute. Wall-clock minutes repeat at the autumn change.
  - Correction depends on A/B (§8).
- **F-R2-MAP-2.** The 20 s load timer counts while the app is in the background.
  - Correction (not proposed for 0.9.0): pause the timer while backgrounded.
- **F-R2-PERF-1.** `chatRows` recomputes day labels instead of computing them once per message.
  - The once-per-message version gives identical output (tested) and is 3× faster.
- **T-2.** Tests rely on what earlier tests in the same file left behind.
  - Correction: reset per test (`beforeEach`), suite by suite.

## 4. Commits and draft PRs
- **#506** (draft, DO NOT MERGE) `aux/090-ota-3`:
  - `21e57b4d` the map fallback;
  - `95a11186` the review corrections.
- **`aux/090-round2`** (evidence, tests, documents; head as pushed): `f970a154`, `e23bf83a`, `3da7f0d8`, `875b40cb`, `b6804ddc`, `ce0c9f31`, `42b67eff`, `17abb29d`, `ed92c531`, and this report.
  - Documents are in `docs/release/090-round2/`.
- **Main:** #486 comments of 01:40Z, 01:51Z and 03:10Z. Main's answer came at 02:03Z (website parity, DST agreement, demo coordinates prepared).

## 5. New test results
| Run | Result |
|---|---|
| #506 full suite, file order | 264 / 3,902 pass |
| #506 full suite, TZ=Pacific/Kiritimati (UTC+14) | 264 / 3,902 pass |
| #506 full suite, TZ=America/Los_Angeles | 264 / 3,902 pass |
| #506 full suite, random order (seed 1216) | 35 failures in 10 suites, all T-2; the same suites pass in file order (121/121) |
| courtsMap + crash on #506 | 89/89; with #502's `courts.tsx`, 2 fail |
| deskQualification (WS1) | 31 (incl. 1 expected failure documenting F-R2-WS1-1) |
| WS5 DST (local database) | 10/10, also under TZ=America/New_York |
| Proposed time helper | 0 mismatches / 52,608 pairs × 6 zones (the current helper has 6–12) |
| WS7 revocation in background (local database) | 1/1 |
| WS8 chat endurance (local database) | 3/3 rounds; the control fails as it should |
| WS11 isolation | 56/56; the control fails 43 |
| Mutation | 13/14 killed, 1 equivalent |
| Release excludes on #506 | PASS (104 checks, with positive controls) |

## 6. Booking endurance (WS2)
These ran through the app's own code (quote → reserve → reconcile by token; walk-in with request ids; desk cancel; close/reopen; desk payments with a phone-side record; voids) against PostgreSQL 16 with the 0.9.0 schema. Faults were injected before and after commit, with delays and reordering.

The invariants were checked every 2 minutes:
- B1 no overlap; B2 no token or request twice; B3 ownership; B4 cancellation state; B5 nothing booked inside an earlier closure;
- P1 paid within the price; P2 a void is exactly one reversal; P3 drawer attribution; P4 no request recorded twice;
- A1 what the app concluded = the database.

| Round | Seed | Duration | Operations | Faults (before/after commit) | Latency p50 / p95 (reserve) | Violations |
|---|---|---|---|---|---|---|
| contention (16 workers, drop 2 %, 150 ms) | 101 | 31.5 min | 77,322 | 2 % / 2 % | 104 / 472 ms | **0** |
| network (10 workers, drop 12 %, delays to 2.5 s, reordered) | 202 | 30 min | 7,574 (7,276 player calls; 914 before / 902 after) | 12 % / 12 % | 1,419 / 3,128 ms | **0** |
| mixed (12 workers, drop 6 %, 800 ms) | 303 | 30.1 min | 27,167 | 6 % / 6 % | 423 / 799 ms | **0** |

The contention round included 7,269 reservations won, 28,044 refused as slot taken and 602 uncertain (all settled by the token check); 3,671 walk-ins; 2,950 desk payments recorded and 3,744 refused as changed elsewhere.
- Maximum latencies of 40–50 s coincide with other test jobs sharing the 2 cores, so they are not database waits. p95 stays under 0.7 s.
- The mixed round's slots fill quickly (1,812 closures, 1,205 payments, 1,123 voids, 7,538 walk-in attempts), so most later attempts are correctly refused as slot taken; every outcome is still checked.
- First run (01:46Z): 7 false A1 results from a harness race (T-3), kept as `WS2-contention-101-run1-harness-race.json`.

## 7. Parity matrix
Full table: `WS3-WS4-operations-parity.md`.

**Your decisions (Q):**
- Q1 close the whole club for a day (website only);
- Q2 list of cancelled bookings (website only);
- Q3 remove a guest's details (website only);
- Q4 late arrival and reschedule proposals are mobile only (the website cannot withdraw a proposal made on the phone; Main to confirm).

Everything else is the same, or intentional (owner money, payouts and setup are website-only by decision).

## 8. DST analysis and options
Transitions:
- autumn (the 23:00 hour repeats): 21:00Z on 24 Oct 2026, 30 Oct 2027 and 28 Oct 2028;
- spring: 22:00Z on 28 Mar 2026, 27 Mar 2027 and 25 Mar 2028.

At Cedars as configured, nothing is affected: the price rules end at 23:00, so the repeated hour cannot be quoted or booked, and the desk shows real lengths.

The defect needs a club open past midnight with a late price rule. For such a club, choose:
- **Option A — close at the first 23:00.** The server's open range ends at 20:00Z. The second 23:00 hour is not bookable. The desk already ends there. Simplest; one late hour lost once a year.
- **Option B — close at the second 23:00.** Both hours stay bookable. Both clients must then place bookings by instant, not wall-clock minute (the repeated hour drawn twice), and the usage report must bucket by instant.

Tests exist for both options (`localdbDstRepeatedHour`); they fail today, waiting for your choice. Main agrees: your decision, not a 0.9.0 blocker.

## 9. Performance
- Chat: merging a 20-message poll takes ≤ 1 ms up to 5,000 messages. Building the rows takes 14 / 21 / 102 / 169 ms for 50 / 200 / 1,000 / 1,230 messages (Node).
- A full reload of a 1,230-message chat makes 5 calls and shows 1,000 messages.
- Desk calendar for 12 courts takes 1–3 ms for 120–720 bookings.
- Round 1: 0 requests in the background and after close on all 10 screens.
- These are Node figures; a phone is slower (§12).

## 10. Fingerprint comparison
| | Build `58318699` | #502 `eb0375e7` | #506 `95a11186` |
|---|---|---|---|
| version / runtime | 0.9.0 / 0.9.0 | same | same |
| staging android | `858f6a5a…` | same | same |
| staging ios | `36abc53a…` | same | same |
| manifest staging / pilot | `8bc51445…` / `76f56534…` | same | same |
| native files changed | — | none | none |

## 12. Physical-device uncertainties (not provable here)
1. Whether the MapLibre view draws at all on the A17 and the iPhone 11. A native crash in it cannot be caught by any JavaScript boundary.
2. Whether a phone's JavaScript engine formats dates fast enough for large chats (F-R2-PERF-1). Pilot chats are small.
3. Android timers in the background (F-R2-MAP-2), and iOS suspending them.
4. Screen-reader order, Android back, iOS swipe, real large-text wrapping, safe areas.
5. The OTA download on a real network, and the two cold starts it needs.
6. The EAS build IDs and the `eas` branch rule (read-only checks 0a–0c in WS12).

## 13. Approval requests (exact)
1. **Candidate.** Choose one:
   - "I authorize adopting aux/090-ota-3 at 95a11186 (#506) as the 0.9.0 staging update."
   - or "I authorize adopting #502 at eb0375e7 as the 0.9.0 staging update."
2. **Branch rule** for the `eas` environment (WS12 0c), option A or B.
3. **Publish**, after a clean `check` run: "I authorize publishing the 0.9.0 staging update from <branch> at <commit> to channel staging, both platforms."
4. **Demo-club coordinates on staging.** This is Main's SQL on #486: one row, with rollback. "I authorize Main to set the Batroun demo club's coordinates on staging."
5. **DST policy:** Option A or Option B (not urgent; Oct 2027).
6. **Parity Q1–Q4:** keep as is, or schedule after 0.9.0.
7. **Optional, after 0.9.0:** the device-independent time helper (Main), the chat-rows speed-up, the background map timer, the T-2 test isolation, and `check`/`staging` as the workflow defaults.

## 14. Prioritized manual checklist (after the update; close and reopen the app twice; About must show Code: Update)
1. **M1 Map draws:** Courts → Map with location off, on both phones. You see the map of Lebanon; pan and zoom work; clubs are listed under it.
   - If instead the list shows "The map couldn't load", tell me. That is the fallback working; the map itself did not draw.
2. **M2 Map offline:** airplane mode → Map → "offline" note → back online → Try the map again.
3. **M3 Map and club:** open a club from the map list and go back. The map is where you left it.
4. **M4 Background:** open Map, switch to another app at once for 30 s, come back. Note whether "couldn't load" appears (F-R2-MAP-2), then tap Try again.
5. **D1 Desk offline** (from #502): New booking, Overview and a booking each say "You're offline" with Try again; they recover.
6. **R1 Revocation:** on the website, remove a receptionist while their phone has the club workspace in the background. Reopen the app: the workspace closes within one refresh and the club is gone from the list.
7. **C1 Chat on two phones, one account:** send from one; the other shows it once. Read it on one; the unread dot clears on both after a refresh.
8. **A1 TalkBack / VoiceOver:** Courts, a booking sheet, Walk-in. Every control is announced with a name, in reading order.
9. **A2 Largest text size:** Walk-in, Today's money, Edit profile. Nothing is cut off; the keyboard does not cover fields.
10. **A3 Android back / iOS swipe back:** from a booking sheet and from a club page.
11. **A4 Safe areas:** iPhone 11 notch and A17 navigation bar; nothing hidden under them.
12. **A5 Long names:** a long club or guest name on the calendar and the booking sheet.
13. **A6 Contrast:** grey text on the light green chips (free slots) is readable.
