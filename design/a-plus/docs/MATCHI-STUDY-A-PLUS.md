# WS1 — What makes MATCHi look polished, and what MatchSlot takes from it (13 Dec, Main)

Source: Paul's six screenshots of the MATCHi app (iPhone, 13 Dec): Home (top and scrolled), Play (court discovery),
a club's Play tab, Bookings, Profile. Compared with the current MatchSlot website at phone width and with the earlier
A/B boards. **MATCHi is a quality reference, not a template** (Paul, 13 Dec): no layout, card composition, navigation
styling, colour combination or distinctive element is copied.

## 1. Observations, element by element

| Element | MATCHi (what the screenshots show) | Current MatchSlot | Lesson (not a copy) |
|---|---|---|---|
| Typography | one geometric sans; very large, heavy greeting and section titles; regular body; almost no medium weights; grey secondary text | Inter; 600–700 on buttons, chips, labels, prices; uppercase eyebrows | contrast between few heavy titles and quiet body is what reads "premium"; MatchSlot keeps Inter and limits 600 to titles and one key number per card |
| Hierarchy | one heading per section, then one card; every card has one obvious main line (court + time) | several equal-weight cards; time, price and status compete | one first-stop per card: the time (or the club) at 600, everything else 400 |
| White space | wide margins (~24 px), 32–40 px between sections, tall cards with internal air | tighter, uneven gaps; dense rows | MatchSlot: 20 px margins on phones, 28 px section gaps, 16 px card padding, 4-point scale |
| Cards and radii | white cards, one large radius (~20 px), the same everywhere | 16/20 px radii mixed; nested cards (club Info, confirmation) | one radius per role (card 18, control 14, slot 12, chip 10); no card inside a card |
| Background | light neutral grey page, white cards | cool off-white page, warm beige hairlines in the app | cool neutral page `#F0F3F2`, white surfaces, neutral hairline (no beige) |
| Shadows | soft, wide, low-opacity shadows; almost no borders | flat cards with a border, or shadow-only | hairline **and** a soft shadow: on a light page a hairline alone is 1.1:1 and disappears |
| Calendar | week strip, weekday letter over date, selected date in a filled circle | emerald header blocks; dates in chips | MatchSlot strip: emerald **rounded square** for the selected day and a small **red today tick** (from the logo's clock ticks) |
| Time slots | plain white tiles on a grey band inside the club card; time only | emerald-outlined chips | MatchSlot slot tile: time **and price**, emerald hairline; booked = dashed, struck through, labelled "Booked" (never hidden) |
| Club logos | real logos on every club, booking and match | monogram tiles (no logos yet) | design for both: logo tile 12 px radius with hairline; monogram fallback on emerald tint |
| Player photos | round photos on bookings, matches and the profile tab | initials only | round photo with initials fallback, 2 px surface ring when stacked |
| Sports icons | tennis-ball tab icon; a racket in a grey tile for each court | court-plan marks (hard to tell apart at 24 px) | in-house **equipment** icons on Phosphor's grid (padel paddle, tennis ball, squash racket, shuttlecock, …) |
| Navigation icons | outline icons, filled when selected; profile tab shows the photo | one-weight outline, colour only | Phosphor regular / fill; five MatchSlot tabs unchanged; profile tab keeps the icon (photo optional later) |
| Personalized Home | greeting, pill search, three pastel circular shortcuts, next booking, recommended matches, favourite venues | big brand block, slogan, shortcuts below the fold | compact original logo; time-based greeting with the date; search; three **tinted tiles in cards**; next booking as a **ticket**; your games; favourite clubs. No recommendation engine |
| Upcoming booking | logo + court + club on the left, time and date on the right, players row with "+" | text list | MatchSlot **ticket**: emerald date stub with perforation notches, time first, payment and free-cancellation lines (financial clarity first) |
| Favourites | green heart on every club card | heart exists | emerald filled heart; favourite clubs row on Home with next free times |
| Profile | big photo, location, friends and wallet cards, sport chips, big level number | form-like page | photo with camera badge, sport cards with the level as the key number, settings in divider lists. No friends, wallet or match results (not MatchSlot functions) |
| Notification / message entry | two outline icons top right | bell only | two icon buttons with **red numeric badges** |

## 2. Why it looks polished (independently of more features and real photos)

1. **Consistency**: one radius, one shadow, one grey, one type family, repeated everywhere. The user never sees two
   versions of the same component.
2. **Restraint**: colour is rare (shortcuts, a heart, a badge); most of the screen is white, grey and black, so the few
   accents carry meaning.
3. **Typographic contrast**: large heavy titles against quiet regular text; few weights.
4. **Air**: generous margins and section gaps; cards are allowed to be tall.
5. **Alignment**: every card uses the same inner grid (identity left, data right); avatars and tiles sit on one baseline.
6. **Cards used for objects, not for decoration**: MATCHi uses many cards, but each is one tappable thing; sections are
   separated by space and headings, not by more boxes.
7. **Real content**: logos and photos make cards feel finished (MatchSlot has the club media workflow and the profile
   photo; the design must also look complete without them).

## 3. How Direction A+ stays MatchSlot (original choices)

- **Brand**: the approved logo and slogan, compact (mark + wordmark with "FIND • BOOK • PLAY") in headers; full logo on
  splash and stores. Emerald `#063D30` primary, red `#D9252A` as the accent (badges, today tick, slogan dots, last spot,
  destructive). The official slogan FIND • BOOK • PLAY stays exactly as defined (capitals, red separators) under the name; signed-out Home leads with the approved supporting copy "Your game. Your court. Your time."
- **Signature components**: the booking **ticket** (emerald stub, perforation notches); **slot tiles with prices**;
  the date strip's **red today tick**; **tinted squircle** icon tiles (not circles); emerald-tint selection (never black).
- **Information first**: prices on slots and in discovery, payment arrangement and free-cancellation time on every
  booking, booked times visible, rules strip on the club page.

## 4. What is deliberately not taken

Pastel circular shortcuts, black selected chips and segments, the green selected-date circle, pill-shaped search,
recommendation carousels, member badges, wallet / friends / match results, invitations and pending booking categories,
photo-as-tab icon. None of these is in the prototypes.
