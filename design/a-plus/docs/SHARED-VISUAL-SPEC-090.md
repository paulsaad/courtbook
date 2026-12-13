# MatchSlot 0.9.0 — shared visual specification (Direction A+, revision 2)

**Status:** proposal, awaiting Paul's approval of the revision-2 screenshots and of the limited amendment to standards
v1.2. Nothing here is implemented in any release tree. One specification for both platforms: the website (Main) and the
app (Aux). Each platform uses its own code; what users see must match.

## 1. Colour tokens

| Token | Value | Role | Website (`globals.css` @theme today → A+) | App |
|---|---|---|---|---|
| `bg` | #F0F3F2 | page ground | `--color-paper` #F7F8F5 → #F0F3F2 | `colors.bg` |
| `surface` | #FFFFFF | cards, sheets, tab bar | `--color-card` | `colors.surface` |
| `surface2` | #F7F9F8 | inset rows, booked slots | new | new |
| `sunken` | #E9EEEC | segmented control, disabled | `--color-slate-soft` #E9EBE8 → #E9EEEC | |
| `ink` | #141E19 | text | `--color-ink` #0F1512 → #141E19 | |
| `ink2` | #4B5752 | secondary text (7.0:1 on white) | `--color-muted` #4A5450 → #4B5752 | |
| `ink3` | #626E69 | tertiary text (5.3:1 on white, 4.8:1 on bg) | new | |
| `disabled` | #9AA5A0 | disabled text and icons (never information) | new | |
| `line` | #E1E7E4 | hairlines, card edges | `--color-grid` #E6E8E5 → #E1E7E4 | Aux proposed #DCDFDB: to converge on one value |
| `line2` | #CFD8D4 | strong borders (secondary buttons, inputs) | new | |
| `em` | #063D30 | primary: buttons, selection, links, active tab | `--color-turf` (unchanged) | |
| `emTint` / `emTint2` / `emInk` | #E3EEEA / #CBE0D7 / #0A4A3A | chips, free slots, soft panels | `--color-turf-soft` #DCEBE4 → #E3EEEA | |
| `red` | #D9252A | badges, unread dots, urgency text (on white only) | `--color-cedar` #CC0000 → #D9252A | |
| `brandRed` | #FF0000 | slogan separators, brand graphics only | `--color-signature` (unchanged; no longer the active-tab bar) | |
| `ok` / `warn` / `err` | #0E6B45 on #E2F2E9 · #7A4E00 on #FBF0D4 · #B42318 on #FDECEC | status pills, errors (always with words) | `--color-danger` unchanged | |

Contrast: every text pair ≥ 4.5:1 (board "Shared visual system"). Red text never on the page ground (4.4:1).

## 2. Typography
Inter (variable). Display 1.72 rem/600 · Title 1.38/600 · Section 1.06/600 · Body 0.94/400/1.45 · Label 0.875/500 ·
Caption 0.8/400 · numbers tabular, 600 for the key time or total. **Floor: 12 px for all interface text; 11 px Bold only
for badge numbers.** The name MatchSlot beside the emblem is Inter Bold; nothing else is 700. Large text scales all
text; times, prices and rules wrap instead of truncating. The brand lockup is artwork: fixed size.

## 3. Spacing, radii, elevation
4-point scale (4 8 12 16 20 24 32 40). Page margin 20 phone, 40 desktop. Card padding 16, section gap 28.
Radii: card 18 · button/input 14 · tile 16 · slot 12 · chip 10 · pill 7 · avatar round. One radius per role.
Elevation: card = 1 px `line` + `0 1px 2px rgba(20,30,25,.05), 0 2px 10px rgba(20,30,25,.04)`; floating (ticket, sheet)
= `0 2px 4px …05, 0 10px 28px …08`. App: same values (iOS shadow; Android elevation 1–2 plus the hairline).

## 4. Icons
Phosphor 2.1 (MIT): regular for inactive, fill for the selected tab and favourite; sizes 16/20/22/25. Website
`@phosphor-icons/react` (per-icon imports), app `phosphor-react-native` 3.0.6 (Aux). Semantics fixed per meaning (board
"Icon system"): bell = notifications, chat-circle = messages, flag = report, prohibit = block, calendar-x = cancel booking,
coins = payment, clock = time/cutoff, map-pin = area, court-basketball = Courts tab, users-three = Games tab.
Sports: the in-house equipment set (one shared SVG source, `check-shared.sh`), with an accessible name when shown alone.
No icon is mirrored (English, left to right).

## 5. Components (same anatomy on both platforms)
- **Navigation:** five signed-in tabs (Home, Courts, Games, Bookings, Profile); signed out: Home, Courts, Games, Sign in.
  Active = filled emerald icon + emerald 600 label; **no red bar**. Desktop: the active link in emerald 600, no red
  underline.
- **Header:** emblem 64 + MatchSlot 24 Bold + FIND • BOOK • PLAY 12 px/0.18 em with #FF0000 separators; notification
  and message buttons (44 px, separate) with red numeric badges.
- **Card hierarchy:** cards only for tappable objects (club, booking, game, coach); static information in divider lists.
- **Booking ticket:** emerald stub (weekday, day number, month) with two notches; white body: time (600), court · club,
  club logo; pills: status, payment line, free-cancellation time. Used on Home (next booking), confirmation, My bookings.
- **Slots:** white tile with tint border, time (600) and price; booked = dashed, struck through, "Booked"; selected =
  emerald fill.
- **Date strip:** emerald rounded square for the chosen day; red dot under today.
- **Status:** pills with icon + words (Confirmed, Pay at the club · $45, Free cancellation until 14:00, Fictional demo club).
- **Empty:** tinted icon tile, one sentence, one or two actions. **Loading:** skeletons in the final layout.
  **Error:** what happened, that nothing changed, Try again.
- **Report:** flag button in the header plus a full row "Report this game / coach" (reasons: spam, abuse, inappropriate,
  threat or danger, something else). **Block** unchanged.
- **Avatars:** initials (emerald tint) by default; one photo per player when photos are enabled; failure → initials.
  Club logos with a monogram fallback.

## 6. Prices (active contract, never changed by visual work)
Pilot clubs are `at_desk`: Court $45 · Booking fee None · Total $45; button "Reserve: you pay at the club"; footnote
"Confirmed straight away · nothing is paid through the app · free cancellation until 6 h before" (`lib/fees.ts`,
`lib/courtPrice.ts`). The quote (`booking_quote`) and price acceptance stay the single source.

## 7. Accessibility
44 px minimum targets; labels on icon buttons ("Notifications, 3 unread"); selection never by colour alone (fill +
weight); focus ring 2 px emerald; keyboard avoidance (composer and bottom buttons above the keyboard); 135 % text tested;
screen reader order header → content → tab bar.

## 8. Branding
Standards v1.2 with the limited amendment (6 points, PDF page 4). Full approved logo on sign-in, email code, age screens,
splash and stores; the standalone emblem elsewhere; never two logos on one screen.

## 9. Convergence items with Aux (before implementation)
| Item | Main (A+) | Aux (Direction A, `aux/090-direction-a`) | Proposal |
|---|---|---|---|
| Hairline | #E1E7E4 + shadow | #DCDFDB | one token; check on both phones |
| Home emblem / slogan | 64 / 12 px | 72 dp / 11 pt | 64 / 12 (the standard's slogan size) |
| Active tab | fill, no bar | fill (bar question open) | no bar (Paul, 13 Dec) |
| Badge red | #D9252A, 11 px Bold | — | same |
| Courts / coach icons | court-basketball / chalkboard-teacher | open | Paul's choice on the icon board |
