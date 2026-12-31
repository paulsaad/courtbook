# WS7 — Independent review of the lost-response test mechanism (13 Dec, Main)

**Reviewed revision:** Aux's `aux/090-p11-wip` at **`2881a8eebf60bd099a27cd877b902972fbd78667`** (the successor branch
Aux is qualifying on #461). The mechanism was last changed in `46a8264e` (fail closed, off by default, controls) after
`ddf20485`/`0c9f0fe9` (fixture-only gate); p11 contains it unchanged. Checked out read-only in a detached worktree;
nothing was written to Aux's branches. If Aux changes `mobile/lib/testFaults.ts`, `mobile/lib/pendingReservation.ts`,
`mobile/lib/testBuild.ts`, `mobile/lib/appIdentity.ts` or the profile screen's test tools, this review covers only the
blobs below and must be repeated.

| File | Blob at 2881a8ee |
|---|---|
| `mobile/lib/testFaults.ts` | `c42ac1d7` |
| `mobile/lib/pendingReservation.ts` | `e9f8fa34` |
| `mobile/lib/testBuild.ts` | `ad42c4db` |
| `mobile/lib/appIdentity.ts` | `c4cc01a9` |

## 1. What the mechanism is

A **client-only** switch in the staging app's Profile → Test tools (`app/(tabs)/profile.tsx` 261–280): *Answer lost*
(the reservation is really sent and handled by the database; the app then discards the answer) or *Request lost*
(nothing is sent). It wraps the app's reserve and token-lookup calls (`lib/pendingReservation.ts` 601–603:
`withReserveFault`, `withLookupFault`). **It has no server component**: no endpoint, flag, header, parameter or table;
the database cannot tell a faulted client from one whose network dropped.

## 2. Findings against each requirement

| Requirement | Verdict | Where / evidence |
|---|---|---|
| Old mechanism removed | **Met.** The fault no longer keys on `TEST_BUILD` (dev, the live app's `preview` channel, staging); `testFaults.ts` does not import `testBuild`; `setFault` is called only from the profile screen | `testFaults.ts` 37 (`available = installedVariant === "staging"`); source walk `git grep setFault`; Aux control U5 (old mechanism back) caught |
| Cannot enter production bundles improperly | **Met, by runtime boundary.** The code is present in every bundle but inert unless the **native bundle ID** is the staging app's. The bundle ID is fixed at build time and cannot be changed by an OTA update; a staging update sent to the live app's channel makes the app refuse to connect (`lib/variant.ts`) | `appIdentity.ts` (expo-application `applicationId`); `variant.ts` 34–39; unit tests `testBuild.test.tsx`; Main control M1 (unknown variant treated as available) caught |
| Restricted to staging | **Met** (staging app only; the live app on any channel, development builds included, gets nothing) | `testFaults.ts` 37, 70–71; controls U1, M1, M4 caught |
| Restricted to synthetic fixtures | **Met.** Acts only when the signed-in account id matches the dfx-090 fixture pattern **and** its email ends `@courtbook.test` **and** the club's server-set `fixture_generation` starts `dfx-090-` (read fresh at reservation time; a club owner cannot set it: `clubs_onboarding_columns_guard`, draft 0153) | `testFaults.ts` 46–59; controls U3, U4, C5, C6, M2 caught |
| Ordinary authenticated / anonymous users cannot activate it | **Met.** Nothing to activate server-side; on the client only the staging app shows the switch, and outside fixtures it is refused with a visible message while the reservation is sent normally | `testFaults.ts` 81–85; journey F1/F2; control M5 (non-fixture reservation dropped) caught |
| Client headers/parameters cannot bypass | **Met / not applicable**: the module reads no header, URL, deep link or remote value; bypassing it on one's own phone gains nothing a dropped connection would not | source walk |
| Misconfiguration fails safely | **Met.** Undeterminable variant → unavailable; gate error → not applied (control M6, gate error treated as pass, caught); fault kept in memory only, off at start | `testFaults.ts` 37–38, 84 |
| Unauthorized attempts do not change booking or money | **Met.** The gate refuses before any change and sends the real reservation; the server refuses another player's token and anonymous calls | `server_idempotency.sh` I5–I7 |
| Lost responses stay idempotent | **Met.** The retry with the same token returns the same booking marked `replayed`, one row | `server_idempotency.sh` I1–I4; core suite B12/BF13; journey L1–L10 |
| No duplicate bookings or money records | **Met** | I3, I8; journey L10 (control C3 caught) |
| Cancellation retries | **Met.** A repeated cancel answers `not_confirmed` and changes nothing (no second ledger row) | I8, I9 |

## 3. Evidence (all local, on the revisions above)

| Run | Result |
|---|---|
| Aux unit tests `testFaults`, `testBuild`, `testFaultStrip` | 40 / 40 |
| Aux unit controls `scripts/fault-gate-controls.sh` U1–U6 | 6 / 6 caught |
| **Main's own controls** `main-controls.sh` M1–M6 (unknown variant, email unchecked, answer-lost not sent, setFault ignores availability, non-fixture dropped, gate fails open) | **6 / 6 caught** |
| Real-database journey `e2e/journeys/lost-response-run.sh` (stage 090m = #461 drafts) | 15 / 15, controls C1–C6 caught (`lost-response-run-2881a8ee.log`) |
| **Main's server check** `server_idempotency.sh` on club090 (#461 + retired-club change) | **9 / 9** |

## 4. Residual and conditions

- The mechanism ships in the live bundle as inert code (runtime boundary, not build-time removal). Acceptable: the
  native bundle ID cannot be changed over the air, and the live app's database check refuses a mismatched bundle.
  A build-time strip would be stronger; not required.
- A fixture account's session could be used on a staging app by anyone holding it; fixture accounts sign in only
  through the staging-only test sign-in (#450), synthetic data only.
- **Accepted for the successor** on the condition that the four files keep the blobs above; any change → re-review.
