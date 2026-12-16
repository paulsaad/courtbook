# MatchSlot 0.9.0: overnight mobile stabilization campaign, consolidated report (16 Dec)

Nothing was merged, published, built or deployed overnight. No staging or production data was changed. Payments, push notifications and photos are still off.

## Final correction candidate: draft PR #502 (`aux/090-ota-2`, head `eb0375e7`)
#501 is kept unchanged as the first candidate. The base is `58318699`, which is untouched.

| Commit | What it does |
|---|---|
| `e990d47f` | Map mode always draws the map, on Lebanon by default (same as #501) |
| `3a0bd9cf` | The Apple linking card moves from the top of Profile into Account and privacy (same as #501) |
| `87bf2ccf` | **New defect found and fixed (F-C6-1):** desk screens now say when a read failed and offer Try again |
| `c2983028` | Fixes from the first independent review (M1–M3, D2–D6, P1) |
| `eb0375e7` | Fixes from the second independent review: framing waits for the map, notes when locations fail, plain wording |

**OTA:** the candidate is JavaScript only. It touches only `mobile/app`, `mobile/components` and `mobile/__tests__`.
- The native fingerprints are identical to the build commit: manifest staging `8bc51445…`, pilot `76f56534…`; per platform (staging) android `858f6a5a…`, ios `36abc53a…`.
- Runtime is 0.9.0.
- No native build is needed.

**Tests:**
- 264 suites and 3,895 tests pass (run with one worker); tsc is clean.
- Preflight: 32/32.

**Evidence branch:** draft PR #503 (`aux/090-campaign`), which holds tests, scripts and reports only.

## Defects found tonight
- **F-C6-1, fixed.** When the club workspace could not read the club, a booking or a closure (offline or a server error), seven desk screens gave the wrong message or none:

  | Screen | What it showed |
  |---|---|
  | New booking | spinner forever |
  | Close a court | spinner forever |
  | Overview | "This club has no courts yet" |
  | Booking | "moved or cancelled" |
  | Closure | "no longer there" |
  | Calendar | a message with no retry |
  | Settings | a message with no retry |

  They now say "You're offline", "Couldn't open …" or "Not available yet", with Try again. 20 + 18 tests fail on the old code.
- **The first map fix (#501), corrected after review.**
  - Clubs are framed once when they arrive, but only after the map exists, and not if you already moved the map.
  - A failed read is never shown as "no clubs" or "no map point".
- **Recorded, not changed:**
  - **F-C5-1:** the server and the desk disagree on which 23:00 is closing on the night the clocks go back. This is a decision for you and Main; next occurrence 30 Oct 2027.
  - **F-C5-2:** the shared date helper depends on the phone's time zone on that same night. This is for Main.
  - **F-C3-1:** two calls with the same reservation token can race on the server; the app never does this.
  - **F-C9-1:** unread counts poll about 1.75× their designed rate.
  - **F-C4-1:** the game-action single-flight key does not include the account.

## Workstreams: new evidence (details in the C*.md files in this folder)
| | What was done | Result |
|---|---|---|
| C1 | All 64 desk functions called with the app's own arguments, by 9 kinds of caller, against the real 0.9.0 schema (`ae0d9b04`) and the club090 fixture; a second pass with real objects | No contract mismatch; no screen offers below the server's rank; no leak to outsiders; last owner refused at commit |
| C2 | The app's real desk client against a local database: another club's ids, revocation and demotion mid-session, last owner, signed out, platform admin | 13 tests; two server mutations caught |
| C3 | Seeded booking and walk-in stress with network faults, 400 seeds × 8 rounds | 0 violations across ~268k calls |
| C4 | Randomized games and chat, 120 seeds × 6 rounds: ~4,300 games, ~78k actions, ~55k messages, ~18k reconnect comparisons | 0 violations; two mutations caught |
| C5 | Beirut dates against PostgreSQL for 2026–2028 under 12 phone time zones | 0 unexpected mismatches; F-C5-1 and F-C5-2 |
| C6–C7 | 39 screens × 5 network states; accessibility and keyboard placement | F-C6-1 found and fixed; 0 crashes; 0 unnamed controls; 0 text fields outside a scrolling or keyboard-aware container |
| C8 | Map: no emulator here (no KVM) and the tile host is blocked; native linkage and fingerprint evidence; tests with zero clubs on the map | Drawing on a real device remains a phone check |
| C9 | 10 screens: foreground, background, return, after close | Background 0 calls and after close 0 calls everywhere; F-C9-1 |
| C10 | OTA gates re-run; the fingerprint gate shown to refuse a native change; rollback paths | Mechanism sound; fails closed |
| C11 | Sustained re-run after all fixes: C3 seeds 2001–2200, C4 seeds 501–560, C2 | 0 violations |
| C12 | Two independent reviewers (fresh context) | No blockers; every should-fix closed and covered by a test |

**Main:** on #486 I confirmed that mobile is not affected by the #500 club-navigation issue, and posted F-C5-1, F-C5-2, F-C3-1 and F-C9-1 there. Main has not answered yet.

## Approvals needed
1. Adopt #502 as the 0.9.0 staging OTA. This is a freeze amendment and needs your approval.
2. Publish it as a staging OTA:
   - Actions → Mobile update, action **check**, app **staging**, platform **all**, `approved_builds` = the EAS build IDs of Android 4 and iOS 5;
   - then the same with action **publish**.
   - Rollback: `rollback-to-previous` with a group ID, or `rollback-to-built-in`.
3. Main to set valid coordinates for the staging demo club, so it appears as a marker. This is a staging data change.
4. Decide F-C5-1: which 23:00 is closing on the night the clocks go back. Not urgent.

## Phone checklist (after the update; close and reopen the app twice)
1. **Courts → Map, location off:** the map of Lebanon appears; zoom and pan work; the demo club is listed under the map and opens.
2. **Location on, abroad:** the map shows Lebanon, with a note.
3. **Airplane mode, then Map:** "Couldn't load…" with Try again, then recovery when back online.
4. **iPhone Profile:** no Apple card at the top; "Connect Sign in with Apple" is under Account and privacy. Sign in with Apple still works.
5. **Club workspace in airplane mode:** New booking, Overview and a booking each say "You're offline" with Try again; turn the connection back on and tap Try again.
6. **Small screen and large text:** the keyboard does not cover fields on Walk-in and on Edit profile.
