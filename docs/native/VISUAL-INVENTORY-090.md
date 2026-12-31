# Mobile visual inventory for the shared A+ design system (Aux, 13 Dec night)

**Purpose.** What the app already has that Main's A+ proposal can reuse, and where each change would land.

**Rules for this work:**
- No new visual direction is integrated before Paul approves A+ screenshots.
- Direction A stays preserved: `aux/090-direction-a`, plus logos on `aux/090-club-logos`.
- MATCHi is a quality benchmark only: no layout or distinctive element is copied.

## 1. Where a visual change lands (one file per kind)

| Kind | File | Current contents | Notes for A+ |
|---|---|---|---|
| Colour tokens | `lib/theme.ts` `color` | `night`, `cedar`, `cedarDeep`, `cedarSoft`, `ground`, `line`, `card`, `ink`, `muted`, `red`, `redInk`, `redOnDark`, `danger(Soft)`, `warnSoft/warnInk`, `requestedSoft/Ink`, `cancelledSoft`, `booked`, `emptySlot`, `onDark(Muted)`; Direction A adds `panel`, `pressed`, `rule`, `track` | Direction A moved the last 23 hard-coded warm values into tokens. With it, A+ colours are token edits only. Without it, those 23 values must move first |
| Spacing | `space` | 4, 8, 12, 16, 20, 24, 32 | already a 4-pt scale |
| Radii | `radius` | 10/14/18/22 (current); 12/12/16/20 (Direction A) | one radius per role is a token edit |
| Type | `font` + `components/Text.tsx` variants | Inter 400/500/600/700; variants `title`, `heading`, `body`, `strong`, `secondary`, `label`, `caption`, `eyebrow`, `score` | weights and sentence case are variant edits. Pinned by `brandIdentity.test.tsx`, which needs Paul's brand amendment for any weight change |
| UI icons | `components/Icon.tsx` | 27 own line icons (24 grid, stroke 1.8); Direction A adds 5 filled tab states | Phosphor replaces this one file (§3) |
| Sports icons | `components/SportMark.tsx` (court plans); `components/SportGlyph.tsx` (equipment, Direction A) | 8 sports + "other" | stays our own set (§3) |
| Brand | `components/Brand.tsx` | approved artwork only (emblem pair, website logo, light logo) | sizes only; never redrawn |
| Club identity | `components/ClubLogo.tsx` (`ClubLogo`, `ClubThumb`) | logo tile or initials; cover with logo badge | reusable as is |
| Player identity | `components/Avatar.tsx` | photo or initials (uploads paused) | reusable as is |

## 2. Reusable components (no redesign needed to restyle them)

- **Button.** Variants `primary`, `secondary`, `quiet`, `dark`, `danger`, `dangerSolid`; busy and disabled states with tested contrast.
- **Chip, Segmented, DateStrip, TimeTile.** All take their colours and radii from tokens.
- **Ticket.** Booking confirmation.
- **StateView.** `Empty`, `ErrorState`, `Loading`: one pattern for every empty, error and loading state.
- **Club workspace.** `components/desk/ui.tsx` (`Card`, `Row` with a leading slot, `StatusChip` with words and shape).
- **Game components.** `GameCard`, `GameHero`, `GameDetailView`, `GameBanner`.
- **Club page.** `ClubInfoView`.
- **Map.** `ClubMap`, `ClubMapParts`: preview card, credits, toolbar.
- **Push.** `PushExplainer`: the permission card.
- **Layout safety.** `lib/insets.ts`: edges are handled once, for every screen.
- **Large-text rules.** Brand stacking, `MAX_FONT_SCALE` 1.6, capped tab labels.

## 3. Icons: Phosphor for the interface, our own sports set (confirmed direction)

| Topic | Plan |
|---|---|
| Phosphor in the app | `phosphor-react-native` 3.0.6 (MIT, npm latest 13 Dec). Its only peer dependencies are `react`, `react-native` and `react-native-svg` (all already in the app), so it is **JavaScript only: no native change and no fingerprint change**. The website uses `@phosphor-icons/react` from the same icon set |
| How | `components/Icon.tsx` keeps its API (`name`, `size`, `color`) and maps each name to a Phosphor component; `weight="regular"` inactive, `weight="fill"` for the selected tab. No screen changes |
| Mapping to agree with Main | home → `House` / `HouseSimple`; court → to choose (Phosphor has no court plan; candidates `SquaresFour`, `Racquet`); players → `UsersThree`; calendar → `CalendarBlank`; person → `User`; bell → `Bell`; chat → `ChatCircle` / `ChatTeardrop`; coach → `ChalkboardTeacher` (Phosphor has no whistle); search → `MagnifyingGlass`; pin → `MapPin`; filter → `SlidersHorizontal`; plus check, close, chevrons, info, alert, clock, heart, camera, send, offline (`WifiSlash`), compass |
| Sports | Phosphor lacks padel, squash and badminton, so the eight equipment pictograms stay ours (`SportGlyph`). To keep web and app identical, put the SVG paths in one file under `src/lib/` and copy it to `mobile/shared/`. The existing shared-copy check (`check-shared.sh`) then fails on any drift |
| Stroke | Phosphor regular is about 1.5 at 24 px; our sports glyphs are 1.75. A+ should pick one and redraw the sports to match |
| Open with Main | the Courts tab icon and the coach icon (no exact Phosphor match); whether the active tab keeps the red bar; the icon colour for selected chips |

## 4. What A+ integration would take on mobile (once Paul approves)

1. A branch from the approved successor.
2. Tokens and Text variants first, then `Icon.tsx` to Phosphor, then sports paths into the shared file. Screens change only where A+ changes a layout.
3. Tests:
   - the full jest suite;
   - `brandIdentity` and `homeRedesign` updated only with Paul's amendment;
   - the layout checks;
   - the before/after harness (`docs/native/visual-lab/`) re-run on the same 18 screens, at both phone sizes, larger text, empty states and the Arabic-phone case.
4. JavaScript only, unless A+ adds a native asset or font. That would join the coming native build.
