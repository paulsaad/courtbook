# 0.9.0 accessibility and usability: audit and physical-device acceptance (Aux, 12 Dec)

## 1. What code can show (p8)

| Check | Method | Result |
|---|---|---|
| Every tappable element has a role | Static scan of all `app/` and `components/` screens (Pressable, Touchable*), web previews excluded | 2 without a role, **both deliberate**:<br>- the photo sheet's backdrop: hidden, the sheet has its own Close;<br>- the game form's +/− buttons: hidden, the field itself is an *adjustable* control with increment and decrement actions |
| No icon-only button without a spoken name | same scan (buttons with no text inside and no label) | the same 2, both deliberate |
| Images labelled or marked decorative | same scan | 3 unlabelled:<br>- avatar photo and my-photo: **decorative inside hidden containers**, the name is read beside them;<br>- the **chosen-photo preview** in the photo sheet: **fixed in p8**, now announced "The photo you chose, not yet saved" |
| Text fields have a label | same scan | 0 without |
| Touch targets | `TOUCH = 48` dp (theme) on buttons, chips and rows; small icons get `hitSlop` | at or above Android's 48 dp and Apple's 44 pt |
| Text contrast (WCAG AA ≥ 4.5:1) | 15 theme pairs recomputed | **all pass**, lowest: open-spot grey on white **4.56:1**, red text on the cancelled chip **4.97:1**. Two theme comments overstate slightly (requested 6.6 → 6.44, emerald on its tint 9.6 → 9.92); both still pass |
| Largest system font | `maxFontSizeMultiplier` per text style; layout tests (`a17Layout`, `a17Guards`) | 0.8.0: **PASS on both phones** (Paul, 12 Dec). 0.9.0's new screens (desk, map bar) need the device rows below |
| Keyboard | `chatKeyboard` tests; desk forms keep the field above the keyboard | 0.8.0 chat: **PASS on both phones**. 0.9.0 desk forms: device rows |

**Journeys on a real local database:** `a11y`, `a11y-tabs` and `a11y-report` (player journeys) check labels and roles
as rendered. They are part of the player journey run in the p8 report.

What code cannot show: how VoiceOver and TalkBack actually read and move. **11.1 was not done on 0.8.0.** The rows
below are the first screen-reader pass.

## 2. Turning the screen readers on and off

- **iPhone 11, VoiceOver:**
  - Settings → Accessibility → **Accessibility Shortcut** → tick VoiceOver. Then **triple-click the side button** turns it on and off.
  - With VoiceOver on: swipe right or left moves to the next or previous item; double-tap anywhere activates it; three-finger swipe scrolls.
- **Galaxy A17, TalkBack:**
  - Settings → Accessibility → **TalkBack** → turn on the **TalkBack shortcut** (press both volume keys for 3 seconds).
  - With TalkBack on: swipe right or left moves to the next or previous item; double-tap activates; two-finger swipe scrolls.

**Tip:** turn it off with the same shortcut before taking a screenshot of something else.

## 3. Rows (each on both phones unless marked; ~45 minutes per phone)

For every screen:
- **A** every item is read with a name that says what it is (never just "button" or "image");
- **B** the order follows the screen from top to bottom;
- **C** selected and disabled states are read (e.g. "selected", "dimmed");
- **D** nothing is read that is not visible (hidden sheets, the screen behind a sheet).

| Row | Screen | Do | Expected beyond A–D |
|---|---|---|---|
| AX-1 | Sign in | Read the whole screen; type an email code | The code field is announced with its purpose; an error is read out when it appears |
| AX-2 | Home | Read top to bottom | Section titles read as headings; "Free times today" and each club card readable |
| AX-3 | Courts (List) | Day strip, sport, area, search, a club | Each day: "Today, Sat 13 December, selected"; filters say what they filter |
| AX-4 | Courts (Map) | Switch to Map; Filters button; a marker; the card | The Filters button reads its summary and whether it is open; a marker reads "Name, distance, free times from HH:MM"; the credits are reachable links |
| AX-5 | Club page | Times, length, Reserve | A time reads its hour and state; Reserve says what it will do; Directions reads as a link |
| AX-6 | Booking detail | Cancel inside the cutoff; after the start | Cancel reads; the late-cancellation text is read before the button; after the start, the sentence replaces it |
| AX-7 | Find a game / a game / chat | Join request; open chat; send | Join and Leave say which game; a new message is announced or reachable; the send button is labelled |
| AX-8 | Post a game | Day, time, the player-count stepper | The stepper is **one** item: swipe up or down changes the number, and the number is read |
| AX-9 | Bell and Messages | Open each | Unread items say "unread"; the count is read on the tab |
| AX-10 | Profile, photo sheet | Open the photo sheet; choose a photo | The sheet traps focus (nothing behind is read); the chosen photo reads "The photo you chose, not yet saved"; Close is labelled |
| AX-11 | Desk calendar (staff account) | Day strip, a booking, walk-in | Bookings read time, court, customer state; walk-in fields labelled |
| AX-12 | Desk money / close drawer | Amounts, Record payment, Close | Amounts read with currency; confirmations read before acting; errors announced |
| AX-13 | Any form with an error | Submit an empty required field | The error is read without hunting for it |

## 4. Text size, small screens, keyboard (0.9.0 screens)

| Row | Do | Expected |
|---|---|---|
| TX-1 | Largest text (iPhone: Settings → Display & Brightness → Text Size, and Accessibility → Larger Text, max; A17: Settings → Display → Font size and style, max) → Courts List and Map, the map Filters panel, club page, booking detail | No text cut off mid-word; buttons stay reachable by scrolling; the map keeps at least its minimum height (it scrolls) |
| TX-2 | Same, club workspace: calendar, walk-in, money, close drawer | Same |
| SS-1 | iPhone 11 at standard text: every row above | No control hidden behind the keyboard or the home indicator |
| KB-1 | Chat, walk-in name and phone, money amount, closure reason | The field being typed stays visible above the keyboard; Done or Return moves on or closes the keyboard; no layout jump |

**Evidence:** for each row, note pass or fail and the item that failed (what was read, what was expected). Screenshots
only for layout rows (TX, SS, KB).

## 5. Overnight audit, 13 Dec (WS9)

Max-text passed on both phones on 12 Dec. That is **not** complete accessibility acceptance: the screen-reader rows above are
still to run.

**Fixed (small, separate commits):**

| Finding | Platform | Fix | Test |
|---|---|---|---|
| The age gate and the welcome step cover the app with a full-screen view. `accessibilityViewIsModal` hides what is behind only on iOS, so TalkBack could focus, and activate, the screens underneath (the age gate included) | Android | While a cover is up, the root layout marks the screens `no-hide-descendants` (`lib/a11yCover.ts`, `app/_layout.tsx`) | `a11yCover.test.tsx` C1–C4 |
| Courts: "You're offline, so the map can't load", "The map couldn't load…" and "Couldn't load club locations…" appear while the screen is open, but were not announced | both | `accessibilityRole="alert"` (announced by the shared `useAnnounce`, as elsewhere) | `courtsAnnounce.test.ts` |
| Desk calendar, overview and booking detail, the Bookings tab and the booking page kept "now" states from their last render (WS6); a screen reader read stale states | both | `useMinuteTick` | `minuteTick.test.tsx` |

**Checked, no change needed:**
- `Modal` sheets (7) are native windows, so focus stays inside on both platforms.
- Error and loading states are announced: `ErrorState`, `Loading`, the pending-reservation banner, the booking sheet's problems and the money screens' results.
- Touch targets come from the theme (48 dp); the Courts text links are 44 pt.
- Reduced motion is respected (`lib/motion.ts`).
- No screen-only colour meaning: states carry a word and a mark.

**Only a person with the phone can judge:** focus order, focus restoration after a sheet closes, modal navigation as read, and
whether announcements interrupt sensibly. Those are rows AX-1–13 (both phones, sessions 11–12 of the morning handover). Two
checks are added to AX-10 and AX-1: with TalkBack, nothing behind the age gate or the welcome step can be reached.
