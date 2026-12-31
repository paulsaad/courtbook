# Reducing Paul's manual testing (K44; 7 Dec 2026, Aux)

| Today by hand | Now automated (local, no phone) | Still needs the phone |
|---|---|---|
| Booking: compete, repeat, lost answer, cutoff, club cancel, price change, expiry | booking-lifecycle journeys (8) on the local database | one smoke booking (L1-3/4) |
| Games: join, approve, court lost, replacement, report, private, cancel, withdraw, stale screens | matchmaking journeys (22 + lifecycle 5) | G1–G5 once per release |
| Chat: send, offline, lost answer, delete, block, long threads, keyboard follow | messaging journeys (12) + chat unit tests | keyboard geometry (C1, C2) |
| Payments | payments harness (24 scenarios) | none until payments are switched on |
| Screens at many sizes | web previews (15 scenes × 4 sizes) | launcher icon, status bar, Dynamic Type |
| Release readiness | release doctor (identity, separation, dev tools, notifications, migration level, Firebase, artwork, categorized blockers) | — |

**Prepared improvements:**
1. **Deterministic fixtures:** `e2e/journeys/seed*.sql`, perf datasets at 1–500 clubs, synthetic images. One command each.
2. **Test accounts:** staging test accounts A/B with a password box on the staging sign-in screen only (no email needed).
3. **Repeatable journeys:** `bash mobile/e2e/journeys/run.sh <stage>`, which writes a JSON report.
4. **Screenshot capture:** `e2e/screens` (previews) and `maestro/store-scenes.yaml` (device).
5. **Failure diagnostics:** journey failures print the screen text and the requests made; the perf report lists every request with its size and time.
6. **Structured acceptance report:** a reply of one line per failed ID (`DEVICE-ACCEPTANCE.md`); everything else counts as passed.

**What stays manual, and why:** real push delivery, badges, keyboard and safe areas, screen readers, the camera roll, Apple sign-in and deletion. These are OS behaviours that jest and web previews cannot reproduce.

**Guardrail:** no test-only switch is accepted in a store profile (doctor), and no test tooling ships in release bundles (bundle check). Authentication is never bypassed. Test accounts are real accounts on staging.
