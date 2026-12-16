# WS1 — Independent qualification of #502 (head `eb0375e7`) against the installed release `58318699`

**Files changed (16).**
- 13 app files: `courts.tsx`, `profile.tsx`, seven desk screens, `ClubMap.tsx`, `ClubMapParts.tsx`, `ConnectApple.tsx`, and the new `components/desk/ClubReadFailed.tsx`.
- 3 test files.
- Nothing in `lib/`, `shared/`, `app.json`, `app.config.ts`, `package.json` or the lockfile, so there is no native change. Fingerprints: see WS12.

**In scope.** Every change belongs to one of three fixes: the map (Paul's WS1), the Apple card (Paul's WS3), or the desk failure states (campaign F-C6-1). Each line is covered by a test that fails on the code before it. There are no style edits or refactors.

**Writes.** No write call was added. I searched the added lines for any rpc, from, insert, update, delete, payment, walk-in, cancel, closure or void call. The only additions are `refetch()` calls (reads) and `onRefusal`, which only re-reads memberships.

**Booking, payment and authorization.** These live in `lib/`, `lib/desk/source.ts` and the server, and none of them changed. The desk screens' success paths are unchanged: the "ordinary case" tests pass.

## The original defects, reproduced and resolved
`screenStatesSweep` was run on the base `58318699` and on the candidate, for the seven desk screens in the error and offline states (`WS1-before-after.json`):

| Screen | Before (58318699) | After (#502) |
|---|---|---|
| New booking | "Opening the desk…" for ever | "You're offline" / "Couldn't open this club", with Try again |
| Close a court | "Loading…" for ever | same as New booking |
| Overview | "This club has no courts yet" | same as New booking |
| Calendar | "Couldn't open this club." (no retry) | same as New booking |
| Club settings | "Couldn't read the club." (no retry) | same as New booking |
| Booking | "Booking not available: moved or cancelled" | "Couldn't open this booking", with Try again |
| Closure | "This closure is no longer there" | "Couldn't open this closure", with Try again |

## New adversarial tests: `deskQualification.test.tsx` (31 pass)
- **A missing record is not a failed read.** If the server answered and the record is absent, the screen still says so:
  - a booking that is not in the day's list → "Booking not available";
  - a closure answered with none → "no longer there";
  - a club with no courts → "no courts yet".
- **Repeated taps, a re-render apart (as fingers are):** one read while the retry runs, and the screen recovers.
- **Stale answers:** a slow failed retry followed by a success shows the success, and it stays.
- **No writes:** across offline, a server error, a refusal and "unavailable", with retries, the 28 write methods of the desk source are **never** called.

## Finding F-R2-WS1-1 (low, recorded; not a release blocker)
- **What happens:** five taps inside ONE frame (no re-render between them) start five reads, because the busy guard is React state.
- **Why it is harmless:** reads only, and react-query cancels the earlier fetches.
- **Possible fix:** use a ref. It is kept as a `test.failing`.
- **Optional:** fix it only if a successor candidate is made for another reason.
