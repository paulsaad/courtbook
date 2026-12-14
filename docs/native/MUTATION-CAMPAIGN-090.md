# Native mutation campaign (WS48, 11 Dec — Aux)

Each row is a deliberate defect applied to the production code locally, the named tests run, the code restored (no
weakened code was ever committed). "Caught" = at least one test failed.

| Area | Mutation | Tests run | Result |
|---|---|---|---|
| Desk money (lib/desk/payments.ts) | a second payment for a booking with one unresolved: allowed | deskPayments | caught (1) |
| | a lost answer treated as a refusal (resend allowed) | deskPayments | caught (16) |
| | the ledger revision no longer required | deskPayments | caught (1) |
| | two pending payments for one booking in storage accepted | deskPayments | **not caught → test fixed** (the case lacked `seen` and failed for the shape); now caught (1), with a control |
| | an uncertain outcome settled (pending record dropped) | deskPayments | caught (14) |
| | a refusal after the first attempt believed (no "may have been recorded") | deskPayments | caught (1) |
| Live calendar check (lib/desk/livePoller.ts) | overlapping requests allowed | deskLivePoller | caught |
| | no back-off offline | deskLivePoller | caught |
| | timers left running in the background | deskLivePoller | **not caught → test added** (timer count right after going to background); caught |
| | a late (abandoned) answer used | deskLivePoller | caught |
| Read rules (lib/seenTracker.ts) | timers not cancelled in the background | seenTracker + read-rule suites (150) | not caught alone: two further layers (the visible set is cleared; ok() requires active) still prevent a mark: defence in depth, behaviour holds |
| | ok() without the foreground condition | same | not caught alone (same reason) |
| | ok() without the account check | seenTracker | **not caught → test added** (account changes with no screen update while the timer runs); caught |
| | the visible set kept after a return | seenTracker | caught |
| Booking recovery (#409) | quiet period 30 s → 1 s | pendingReservation | caught |
| Build guard (#408) | unknown profile allowed; eas.json contradictions; feature-name, contradiction, "1"-only, profile-env checks; variant/database | buildGuard | 16 mutations, all caught |
| iOS credentials (#407) | ambiguity, selection from the filtered list, ACTIVE status, certificate expiry, profile expiry, two app records | eas-credentials-check | 6/6 caught (the last after the test was made specific) |
| checks_only (#407) | Build not skipped; CHECKS_ONLY not passed; injected git push / gh api POST / vercel / supabase db push / eas update; GraphQL mutation | checks-only.py | all caught |
| Stage policy (#407) | unknown passes a real build | stage-policy.sh | caught |
| OTA workflow (#407) | no database-stage dependency; shallow checkout; guard call removed | ota-workflow.py | 3/3 caught (the last after the check was tightened to the exact command) |
| Release artefacts | emulator sample games shipped (before the fix) | check-release-excludes (module + marker) | caught (the finding itself) |

Limits: mutations were chosen by reading the code, not generated; the money and read-rule modules were covered,
player chat de-duplication and notification counters were not mutated in this campaign (their suites from 0.8.0 stand).

## WS49 logging privacy (11 Dec)
- The app's only console output is the emulator-test copy of an error report (`logForTests`, called only when
  EXPO_PUBLIC_E2E=1); no other `console.*` in app, lib, components or shared.
- Error reports are rebuilt from an allowlist (scrubEvent): message and exception text only when a known code or
  fixed message; routes and API paths keep known segments only; extras, user, tags (except update id) dropped.
- New test: club data (guest name and phone, a staff note, an amount, booking and request ids) in message,
  exception, request URL, extras and three breadcrumb kinds: none survives; the function name does.
  Mutations: extras passed through → caught; exception text kept → caught.

## Regression found by the full suite (11 Dec)
The WS15 reschedule components (booking screen, Bookings tab) were added after the last full run; nine existing
screen suites (32 tests) render those screens with a session mock lacking `session.user`, and crashed in
`useMyId`. Not a production fault (the real session always carries the user), but the screens' own tests were broken
on 24949a6c…61f41611. Fixed the way the suites already isolate child components (ClubContactAction): the two
components are mocked there, and get their own rendered suite `rescheduleUI` (8): side-by-side display, another
booking's proposal hidden, server without 0149 silent, slot_taken and a lost answer never claim success, expired
proposal has no Accept, signed out makes no read, banner lists open ones only. Mutations: expiry ignored → caught;
failed read as accepted → caught; lost answer read as accepted → caught.
Full suite after the fix: 2878 pass, 0 fail, 219 suites (local, 11 Dec).
