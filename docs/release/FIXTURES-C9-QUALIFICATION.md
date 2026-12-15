# Device fixtures dfx-080-c9.1: final qualification (Main, 10 Dec night)

**What this is:** a test-only successor to #394. Branch `ops/080-device-fixtures-c9q` starts from #394's reviewed head
`4cb6346ceaeeaade8f59134f72cf48c709780f87`. That head stays as it is; nothing in `.github/scripts/` changes. The branch:

- adds round 3 (Q1–Q10) to `.github/tests/staging-device-fixtures.sh`;
- adds `.github/tests/staging-device-fixtures-controls.sh` (four negative controls).

Everything runs on a disposable local PostgreSQL 16 database built to 0135 (the rehearsal builds it and drops it). No
staging workflow was run. Nothing was merged, loaded, retired or removed.

## The pinned inputs

| Input | Value | Checked how |
|---|---|---|
| Fixture commit | `fx/080-device-fixtures-c9` `2af15931f593f79720d3358810aa8d707ce14002` | `git ls-remote`: still the branch head; `files.sha256` `# ref` line |
| Fixture version | `dfx-080-c9.1` | `00-common.sql` refuses any other `courtbook.fixture_version` (F12, P-checks) |
| The 10 staging files | sha256 as listed in `files.sha256` | `sha256sum -c`: 10 of 10 OK against `2af15931`'s tree; F8 refuses a changed file |
| Aux's confirmation | #392, 20:23 UTC: selftest 29/29, app-check 5/5, verify 13/13 | read on GitHub |
| #394 merge tree against int `dd4b627c` | `e413412dc717db8b422a92f72791067503bf5f9f` | `git merge-tree --write-tree` at 21:20 UTC |

## Results

- **Rehearsal: 117 of 117 PASS** (102 of #394 plus Q1–Q10, Q6b–Q9c).
- **Negative controls: 4 of 4 caught.** Each control breaks ONE property in a copy of the scripts; the rehearsal must FAIL
  on the named checks.

| Control | What is broken | Caught by |
|---|---|---|
| c1-guard-no-lock | `guard.sql` no longer holds the fixture account rows `FOR UPDATE` | W1, W5 (and W2, W3) |
| c2-no-token-check | `end-remove.sql` no longer fails closed on a fixture session or refresh token | W7 |
| c3-real-chat | removal also deletes a REAL chat message (the script's own comparison active) | Q1, Q4 (and 48 more) |
| c4-real-chat-unguarded | the same, with the script's own before/after comparison switched off | F19, Q5 (and 13 more) |

## Coverage of the requested adversarial cases

| Case | Checks |
|---|---|
| Wrong database identity / another project / the live project | I1, I2, I5, I6, I7 |
| Wrong service key (another project's, anon) / the API refusing it | I3, I4, I8 |
| Wrong fixture commit (evidence) / not a full sha | F3c, F3d |
| Modified hashes / a file that is not the reviewed one / empty list | F8, F3, F3b |
| Missing markers (staging marker, version, staging mode, phrase) | F4, F12, F21, F22, F1, F2, F18, T1 |
| Push on / payment provider other than simulated | F7, P2 |
| Legacy doors open (S1 first) / 0135 not applied | F6, F5 |
| Real accounts on fixture phones/emails | F9, F10 |
| Duplicate or partial accounts (API down part way, lost answers, bad mapping) | R1–R4, R6, R8, M1–M5 |
| Collisions with real players and cross-boundary links (13 kinds) | X1–X13, B1, B2 |
| Concurrent writes during load (real booking and real chat kept) | Q5 |
| Concurrent writes during removal (wait, then refused by FK; unrelated write kept) | C1–C6 |
| Failed Auth API (create, password, delete refused) | R1, R4, R7 |
| Interrupted transactions (connection killed inside load, retire, remove) | Q6/Q6b, Q7/Q7b, Q8/Q8b |
| Interrupted cleanup (remove after a failed load; remove again; remove with nothing) | F13, R8, F20, R9 |
| Tokens and sessions after retirement (session, refresh token alone, sign-in racing retire/remove) | T4, T7–T7h, W1–W8 |
| New sessions restart the wait (only that account; never shortened or lengthened without cause) | T5, T7b–T7h, W3 |
| Clock differences (the runner 5 h or 3 days behind; the script never reads the runner's clock) | Q9, Q9b, Q9c |
| Repeated retire / remove | T5, T7h, F20, R9 |
| Rollback with no partial state | X9, X10, Q6, Q7, Q8, W7 |
| Cleanup cannot remove or modify real users, clubs, bookings, games, chat, reports, payments or staff | Q1–Q4, Q10 (byte-for-byte content of every real row of every public and auth table; 424 rows, including payments, chat, reports, staff and players), F15, F19, C6, T10, F23 |

**How Q1–Q10 compare.** `staging_meta.snap()` stores `to_jsonb(row)::text` for every row of every public and auth table
whose text does not contain a fixture id. `real_missing()` reports every stored row that no longer exists byte for byte.
A row that changed in any column counts as gone, so a modification is caught as surely as a deletion.

The real world used by the checks:
- two real people, both signed in during round 3;
- a real club with staff;
- a real game with players and a chat message;
- a report;
- a paid payment on a real booking.

## What is not covered here (and why)

- **The real Supabase Auth service.** It is stood in by `fake-auth-admin.mjs`, which plays its documented answers,
  including refusals and lost answers. The staging run is the first time the real one is used. `check` runs first and
  is read only.
- **Supavisor transaction pooling.** This is #398's subject (F-RO1). The fixture workflow's sessions are ordinary
  read-write sessions.

## Boundaries

- Nothing on staging was touched. The installed builds (Android #21, iOS #23), candidate 9 `56e79127` and the build
  commit `b4a7498d` were not touched.
- #394 is unchanged at `4cb6346c`. This branch is a draft for review: merging #394 (or this successor instead) is Paul's
  decision.
