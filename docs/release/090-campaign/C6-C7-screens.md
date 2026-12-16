# Campaigns C6 and C7: every screen's states, accessibility and keyboard placement (16 Dec)

**What runs.** `mobile/__tests__/screenStatesSweep.test.tsx` renders the real screens and hooks, with only the network replaced:
- **Screens:** all 39 store routes (the two test-only screens are excluded).
- **States (5):** loading; error; offline (answered as supabase-js answers a failed fetch); empty; and offline-then-reconnect.
- **Club workspace screens:** rendered inside the real `DeskProvider`, behind the same club guard as `(ws)/_layout`.

The result table is in `C6-screens.json`. In total: 195 renders, **0 crashes, 0 blank screens**.

## Defect found and fixed: F-C6-1 (commit `b698c5e6`)
When the club workspace could not read the club, a booking or a closure (offline or a server error), seven screens said something wrong or nothing at all:

| Screen | Before |
|---|---|
| New booking | "Opening the desk…" for ever |
| Close a court | "Loading…" for ever |
| Overview | "This club has no courts yet" (it also flashed this on every load) |
| Calendar | "Couldn't open this club." with no way to retry |
| Club settings | "Couldn't read the club." with no way to retry |
| Booking detail | "Booking not available: moved or cancelled" |
| Closure | "This closure is no longer there: someone may have reopened it" |

**Now:** all seven use the existing empty-state component (no new design). It says "You're offline" or "Couldn't open this club / booking / closure", with **Try again**. An access refusal is handed to the workspace, which re-reads the memberships.

**Proof:** `deskClubReadFailed.test.tsx` has 28 cases; 20 of them fail on the old code.

## Checked, no defect
- **Player screens** (Bookings, Booking, Pay, Areas, Messages, Activity, My details, Coaches): each has its own error and offline wording with Try again, and recovers when the connection returns.
- **Game, Chat and Edit game:** they retry reads with back-off, then show "Couldn't load this" with Try again. This was measured after about 9 s.
- **Static screens** (Help, Notifications while push is off, Join a club's team, Sign in, Find, More): no network state applies.
- **Payment return:** payments are off; not judged.

## Accessibility, keyboard placement and requests (C7, C9)
Measured in the "empty" state:
- **Controls:** 156 tappable controls; **0** without an accessible name, **0** without a role. Wherever a control's size is set in code, it is at least 44 points tall, counting hitSlop.
- **Stepper:** the +/− buttons are hidden on purpose. The stepper is one adjustable element with increment and decrement actions.
- **Text fields:** 9 across the screens; **0** outside a scrolling or keyboard-aware container.
- **Requests on first render:** 124 across all screens. One repeat: Profile reads `profiles` twice (the name, then the details). It is two small reads, recorded only.

## What this harness cannot prove (physical phones)
- **Real layout** (no layout engine under Jest): clipping on small screens, large text, safe areas, the keyboard covering a field, the Android back gesture.
- **The app's own offline detection:** the online manager is wired in the root layout, which is not rendered here.
- **Foreground and background transitions:** covered by the existing poller tests (`deskLivePoller`, `activity`), not re-proven here.

These are in the phone checklist of the final report.
