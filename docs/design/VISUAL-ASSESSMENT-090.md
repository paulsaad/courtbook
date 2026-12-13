# MatchSlot visual quality: independent assessment, design system, icons, 0.9.0 scope (13 Dec, Main)

**Read first.**
- **Paul's 13 Dec MATCHi and MatchSlot screenshots did not reach this session** (they are not among the attachments
  available to me). The comparison below rests on:
  - the MATCHi screens Paul shared on 11 Nov (recorded in the Phase 7 proposal);
  - MATCHi's public product;
  - the actual MatchSlot code (website `src/`, app `mobile/`): tokens, components, icons;
  - local renders of the current website (comparison page).
- Where a point depends on the new screenshots, it says so. Aux holds the screenshots and leads the mobile visual
  assessment; my numbers for the app come from its code, not from its screens.
- Comparison canvas (current screenshots next to Direction A and Direction B, six phone screens, plus sports and
  navigation icons): https://claude.ai/artifact/9TAS5r6N8x5iJv5GSjhe1w (private to Paul until shared).
- Nothing here is implemented in any release tree.

## 1. Independent comparison (WS10)

### What is genuinely weaker in MatchSlot (design, not content)

| # | Finding | Evidence | Effect |
|---|---|---|---|
| V1 | **Two icon sets that disagree.** The website and the app each draw their own line icons (website `src/components/Icons.tsx`, 18 icons; app `mobile/components/Icon.tsx`, 27 icons). The same 1.8 stroke but different geometry: the home, person, bell and court shapes differ path for path. Neither set has filled (selected) variants | code | inconsistent identity between web and app; tab bars have only colour to show the active tab |
| V2 | **Sports icons are hard to tell apart.** `SportMark` draws each sport as its court plan (rectangle plus lines). At 22–28 px, padel, volleyball and badminton are three rectangles with horizontal lines; football and basketball differ by a few pixels | `mobile/components/SportMark.tsx` | the one place an icon must be recognised instantly (choosing a sport) is the weakest |
| V3 | **Warm hairlines on a cool page.** The app's page is the cool off-white `#F7F8F5`, but its borders are the old limestone line `#E2DCCF` (warm beige). The website uses neutral `#E6E8E5` and shadow-only cards. The "beige" Paul sees on the app is mostly this line plus `sand` chips (`#F4EFE3`) for walk-ins and pending states | `mobile/lib/theme.ts`, `globals.css` | the app reads slightly dated and less crisp than MATCHi's neutral greys |
| V4 | **Too many equal-weight surfaces.** Every block is a white card with the same radius (20 px desktop / 16 px phone) and the same shadow; sections inside a card are cards again on some screens (club Info, booking confirmation). MATCHi groups with spacing and thin dividers, keeping cards for tappable objects | components | flat hierarchy: the eye has no first stop |
| V5 | **Bold everywhere.** Buttons, chips (600), card titles, prices and labels all at 600–700; the eyebrow style is uppercase 600 | `globals.css` `.chip`, `.btn`, `.eyebrow` | heavy, less "classy"; the important numbers (time, price) do not stand out because everything is bold |
| V6 | **Brand weight on Home.** The emblem at 100 px plus name plus slogan on the phone Home (standards v1.2 §1) takes a large part of the first screen. MATCHi shows a small mark and gives the first screen to the user's next booking and to search | standards v1.2 | premium apps spend the first screen on the user, not on the logo |

### What is genuinely stronger in MatchSlot (keep)

- **Booking information:** total price shown before reserving (quote → accept, 0130); cancellation cutoff stated
  per booking; payment status in words. ChatGPT is right on this.
- **Accessibility floor:** contrast documented per token (AA or better everywhere), 44 px chips, no colour-only
  meaning, text that survives large type. MATCHi does not visibly hold the same floor.
- **Distinctive brand:** deep emerald with a controlled red. More recognisable than a generic blue.
- **The staff desk:** keyboard-first walk-ins, lost-answer recovery and money. No consumer app shows this; it is a real
  strength in front of a club owner.

### Differences that are not design quality

| Difference | Cause |
|---|---|
| MATCHi looks "alive": faces, club photos, "Hi Paul", upcoming bookings, friends | **real content and a signed-in account**. MatchSlot's screenshots were signed-out staging with synthetic clubs, no logos, no photos and no profile pictures (P9, P21 in the register). With content, MatchSlot's Home also shows the next booking and games |
| No profile pictures in MatchSlot lists | uploads paused (P21), not a design gap |
| Fewer clubs and empty states | staging data |
| No push or badges | deliberately off (P19, P20) |

### Points of agreement and disagreement with ChatGPT

- **Agree:**
  - MATCHi is more refined in typography weight, surface restraint and icon consistency;
  - MatchSlot is stronger in price transparency and booking information;
  - MatchSlot's branding is more distinctive.
- **Disagree (partly):** "MATCHi more visually refined" is over-attributed. A large part of the gap in signed-out
  screenshots is **missing content** (photos, logos, faces, a personal Home). A redesign would not close it; real club
  content and profile photos would. The genuine design gaps are V1–V6. They are narrow and mostly cheap.
- **Disagree with a full redesign:** the structure (tabs, booking flow, club page, desk) is sound and recently
  reviewed. Paul himself froze the concept on 4 Dec. Repeating the redesign would cost the release without fixing the
  content gap.

## 2. Unified design system proposal (WS11): delta to standards v1.2, not a new system

**Colours.** The brand stays: deep emerald primary, red as a controlled accent.

| Role | Light | Dark (proposal; the website has no dark mode today) | Change |
|---|---|---|---|
| Primary (actions, selected, free slots) | `#063D30` | `#5FC79A` on `#0E1512` | — |
| Primary deep (hero, ticket) | `#002A19` | `#0A2A1E` | — |
| Accent (marks, badges, heart, today) | `#CC0000` (small), `#FF0000` (large marks only) | `#F2A0AC` | — |
| Page | `#F7F8F5` | `#0E1512` | — |
| Surface (cards) | `#FFFFFF` | `#151D19` | — |
| **Hairline** | **`#E6E8E5` everywhere (app's `#E2DCCF` retired)** | `#26302B` | **V3** |
| Muted text | `#4A5450` | `#A6B0AB` | — |
| Pending / limited (was sand) | **`#7A4E00` on `#FCEFD2`** (the app's warn pair) everywhere; walk-in chips **neutral** (`#4A5450` on `#EEF0EE`) | | **V3: no beige surfaces** |
| Error | `#B42318` on `#FDECEA`, always with words | `#F4A39A` | — |
| Success | primary | | — |

**Typography (Inter):**

| Use | Size / weight | Change |
|---|---|---|
| Display (Home greeting, club name) | 28 / 650 | — |
| Title (section, card title) | 18 / 600 | — |
| Body | 16 / 400 | — |
| Label (chips, buttons) | 15 / **500** (was 600) | **V5** |
| Caption, eyebrow | 13 / 500, **sentence case** (was 12 uppercase 600) | **V5** |
| Numbers (time, price) | tabular, 600 | the only bold in a row |

**Spacing** 4-pt scale: 4, 8, 12, 16, 24, 32, 48. Card padding 16 (phone), 24 (desktop). Section gap 24/32.

**Radii:** cards 16; controls (chips, inputs, buttons) 12; sheets 20 top; avatars round. **One radius per role**
(today 20 / 16 / 14 / 999).

**Borders and depth:**
- tappable cards: hairline 1 px **or** the soft shadow, never both;
- static groups: no card, spacing plus a divider (**V4**);
- no gradients except the existing night hero;
- no shadow on chips or inputs.

**Components:**
- **Navigation:** 4 tabs; icon 24, stroke 1.75, label 12/500; active = **filled icon** + primary colour + label 600;
  inactive = outline + muted (V1).
- **Buttons:** primary filled (one per area), secondary outline hairline, tertiary text. Height 48; destructive = error
  outline.
- **Inputs, search, filters:** 48 high, radius 12, hairline, focus ring 2 px primary. Filter chips: outline when off,
  filled primary when on, with a count badge on the Filter button.
- **Date strip:** 7 days, selected = filled primary disc, today = red dot under the date (no red fill).
- **Duration selector:** segmented control (60 / 90 / 120), not chips.
- **Availability card:** club logo 40, name 16/600, town 13/muted, a row of time chips (outline, 15/500, tabular), price
  "from $X" right-aligned 15/600. Unavailable times: not shown (no hatching on the consumer side).
- **Status:** chip with icon + word (Confirmed, Pending, Cancelled, Paid, Owed); never colour alone.
- **Empty states:** one line + one action, no illustration.
- **Loading:** skeleton rows in the layout's shape (no spinners on lists).
- **Dialogs** for confirmation only; **sheets** for choices.
- **Avatars:** 32 / 40 / 64, initials fallback on primary-tint.
- **Club logos:** 40 in lists, 64 on the club page, square with radius 12, a neutral tile when missing.

**Accessibility:** unchanged floor (AA, 44–48 px targets, large text, no colour-only meaning). Dark mode only after the
light mode is settled (see §4).

## 3. Iconography (WS12): three coherent directions, presented for approval (nothing implemented)

All directions:
- **one set** shared by website and app (one SVG source, generated for both);
- 24 grid, stroke 1.75, round caps and joins;
- outline for inactive, filled for selected;
- an accessible label carried by the control.

No paid dependency.

| | Direction I-1: MatchSlot line (refine what exists) | Direction I-2: Lucide base + own sports | Direction I-3: Phosphor base + own sports |
|---|---|---|---|
| Source | our own icons, redrawn once as one set, plus filled variants | Lucide (ISC licence, free) for UI icons | Phosphor (MIT, free; has regular **and** fill weights for every icon) |
| Sports | **equipment pictograms** drawn by us (padel racket + ball, tennis ball, football, basketball, volleyball, squash racket, shuttlecock, table-tennis paddle) | same, drawn on Lucide's grid | same, drawn on Phosphor's grid |
| Pros | fully own identity; smallest change | large, consistent, maintained set; matches the stroke | outline + fill pairs built in (selected states solved) |
| Cons | we maintain every icon | no filled variants (we would draw them) | slightly rounder, friendlier look than our current style |
| Recommendation | | | **I-3** for UI icons (selected states free), with **our own equipment sports icons** |

**Sports: equipment versus court plans (V2).**
- Equipment silhouettes are recognised at 20 px; court plans are not.
- Keep the court plan only where it explains something: the club page's court list, as a small secondary mark.

The comparison page shows the eight equipment icons drawn for this proposal, next to the current court plans.

## 4. What can go into 0.9.0 (WS14)

| Cat. | Change | Effort | Regression risk | Testing | Recommendation |
|---|---|---|---|---|---|
| **A** | Hairline and walk-in/pending colours to neutral (V3) | 0.5 day web + app | very low (tokens) | visual review, contrast test | **0.9.0, after approval** |
| A | Label/eyebrow weights and sentence case (V5) | 0.5 day | low (text wrapping at large type to check) | screenshots at 100% and 160% | 0.9.0 |
| A | One radius per role; remove nested cards on club Info and confirmation (V4) | 1 day | low-medium | screenshot review per screen | 0.9.0 |
| A | Smaller Home brand block (V6) | 0.5 day | low | Home screenshots | 0.9.0 (needs Paul to amend standards v1.2 §1) |
| A | Equipment sports icons (V2) | 1 day draw + 0.5 wire | low | recognition check with Paul; a11y labels | 0.9.0 |
| **B** | One shared UI icon set with filled selected states (V1, I-3) | 2 days | medium (every screen) | full screenshot pass web + app | 0.9.1, unless Paul wants it with A |
| B | Home layout: next booking first, search, three actions | 2–3 days | medium | journeys | 0.9.1 |
| B | Availability card with time chips per club (MATCHi pattern) | 3 days | medium (booking flow) | booking journeys and race tests unchanged | 0.9.1 |
| **C** | Profile picture activation | config + session | — | register P21 | staging during 0.9.0, production later |
| C | Club photo management | none (exists) | — | real content needed | pilot onboarding |
| C | Favourites, recommendations, unified search, social | — | — | — | not in 0.9.0 |
| — | Dark mode | 3–5 days | medium | full pass | after 0.9.x |

**Integration and acceptance plan (if Paul approves category A):**
1. One branch per platform from the frozen 0.9.0 tree. Tokens and icons only: no logic, no database.
2. Screenshot pairs (before/after) of the 12 consumer screens at phone and desktop width, plus large text.
3. Contrast test suite and existing component tests unchanged and green.
4. Paul approves on the pairs.
5. Merge into the 0.9.0 candidate before the freeze, or as the first 0.9.0 OTA. The app's category A is JavaScript
   only (no native change), so it is OTA-compatible.

Schedule impact: about 4–5 working days across web and app, in parallel with the staging promotion. If they do not fit
before the freeze, ship them as 0.9.0's first update.
