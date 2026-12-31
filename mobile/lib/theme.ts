import { isArabic } from "./i18n";
import { ARABIC_FAMILY } from "./fonts";
/**
 * Design tokens. Every colour, size and radius in the app comes from here, so the visual pass
 * after the screen designs are approved is a change to this file, not to every screen.
 *
 * Values follow the "Court Lines" design (cedar night, cedar, limestone) with the stronger Lebanese
 * red approved on 2026-11-14:
 *   green — every action, selected time, success: the main colour;
 *   red   — brand accent only (wordmark, sport marks, selected sport, ticket edge and perforation,
 *           open player spots, badges). Never a status: errors, cancellations and "booked" have
 *           their own treatments, so red can never be read as "something went wrong".
 * STATUS: approved by Paul 2026-11-13 (refined round).
 *
 * MatchSlot branding (Paul, 3 Dec 2026; brand/approved/MatchSlot_Approved_Brand_Complete/10_Brand_Guidelines.txt): emerald and white, red as a
 * controlled accent. The greens and the accent red now use the official values; the token names stay so no screen
 * changes its meaning:
 *   night  → dark emerald #002A19        cedar, cedarDeep → primary emerald #063D30 (white on it 12.2:1)
 *   red    → signature red #FF0000, for marks, edges and large bold text only (4.0:1 on white, 3.75:1 on ground):
 *            never small text and never a fill behind small text;
 *   redInk → #CC0000, the signature red darkened for small text and badge fills (5.9:1 on white, white on it 5.9:1).
 *            An accessibility variant of the signature red, not a new brand colour.
 * Functional colours (danger, warnings, booked) are unchanged so states stay readable. The page background is the
 * MatchSlot off-white #F7F8F5 (Paul, 3 Dec), shared with the website.
 */
export const color = {
  // Direction A+ revision 2 (approved by Paul 13 Dec with the six-point amendment to standards v1.2); one shared
  // specification with the website: design/a-plus/docs/SHARED-VISUAL-SPEC-090.md (design/090-a-plus 6e0600f8) §1.
  night: "#002A19", // MatchSlot dark emerald: the Home hero only (unchanged)
  cedar: "#063D30", // em: primary buttons, selection, links, active tab, ticket stub
  cedarDeep: "#063D30", // em as text on light surfaces (12.2:1 on white)
  cedarSoft: "#E3EEEA", // emTint: chips, free slots, soft panels (was #DCEBE4)
  cedarSoft2: "#CBE0D7", // emTint2: free-slot border, pressed tint
  emInk: "#0A4A3A", // emerald text on emTint (8.9:1)
  ground: "#F0F3F2", // bg: cool neutral page ground (amendment 1; was #F7F8F5). Same value as the website
  line: "#E1E7E4", // hairlines and card edges, always with the card shadow below (amendment 2; was #DCDFDB)
  line2: "#CFD8D4", // strong borders: secondary buttons, inputs
  card: "#FFFFFF", // surface: cards, sheets, tab bar
  surface2: "#F7F9F8", // inset rows, booked slots
  ink: "#141E19",
  muted: "#4B5752", // ink2: secondary text (7.0:1 on white, 6.4:1 on ground)
  ink3: "#626E69", // tertiary text (5.3:1 on white, 4.8:1 on ground)
  disabled: "#9AA5A0", // disabled text and icons, never information
  red: "#FF0000", // brand red: slogan separators and brand graphics only (amendment 3)
  redInk: "#D9252A", // notification red: badges, unread dots, urgency text on WHITE only (4.9:1; amendment 3, was #CC0000)
  redOnDark: "#F2A0AC", // red for text on night surfaces (7.6:1)
  danger: "#B42318", // err: errors, always with words (6.6:1 on dangerSoft)
  dangerSoft: "#FDECEC",
  ok: "#0E6B45", // ok status text on okSoft
  okSoft: "#E2F2E9",
  warnSoft: "#FBF0D4", // limited availability, pending states
  warnInk: "#7A4E00", // 6.1:1 on warnSoft
  // Status pills shared with the website: Requested and Cancelled
  requestedSoft: "#E9EEEC", // sunken (neutral)
  requestedInk: "#4B5752", // 6.0:1 on requestedSoft
  cancelledSoft: "#FDECEC", // with danger text (Cancelled is a status: err colours, never the notification red)
  booked: "#626E69", // unavailable slots (ink3), 4.8:1 on ground
  emptySlot: "#737B77", // dashed open-spot circles, 4.4:1 on white
  onDark: "#FFFFFF",
  onDarkMuted: "#CFE6D8",
  panel: "#F7F9F8", // inner panels (surface2)
  pressed: "#F3F6F5", // a pressed card or row
  rule: "#E1E7E4", // inner dividers (line)
  track: "#E9EEEC", // sunken: segmented control track, disabled fills
} as const;

/**
 * Card edge (amendment 2): a 1 px `line` hairline plus a soft shadow, because the hairline alone is 1.1:1 against the
 * cooler ground. `floating` is for the ticket and sheets. Android uses elevation with the same hairline.
 */
export const elevation = {
  card: { shadowColor: "#141E19", shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  floating: { shadowColor: "#141E19", shadowOpacity: 0.09, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 3 },
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

// Radii (spec §3, one per role): chip 10 · button/input 14 · card 18 · sheet 20; slot 12, tile 16 and status pill 7 by name.
export const radius = { sm: 10, md: 14, lg: 18, xl: 20, pill: 999, chip: 10, button: 14, card: 18, tile: 16, slot: 12, statusPill: 7 } as const;

/**
 * Typefaces (SIL Open Font License, files in assets/fonts). Custom fonts carry their weight in the
 * family name, so components set fontFamily and never fontWeight (Android otherwise substitutes).
 */
/** Inter: English, and the MatchSlot name and slogan in both languages (brand lockup). */
export const latinFont = {
  regular: "Inter_400Regular",
  medium: "Inter_500Medium",
  semibold: "Inter_600SemiBold",
  bold: "Inter_700Bold",
  // MatchSlot (3 Dec): Inter throughout — screen titles Bold, headings SemiBold, body Regular, buttons and labels Medium (Direction A, Paul 13 Dec). The token
  // names below stay (35 call sites), all now Inter.
  display: "Inter_600SemiBold", // headings (600)
  displayHeavy: "Inter_600SemiBold", // screen titles: 600 too (amendment 5); only the name MatchSlot beside the emblem is Bold
  score: "Inter_600SemiBold", // times, prices, counts (Direction A: the only weight in a row; was Bold)
  scoreSemi: "Inter_600SemiBold",
} as const;

/** The same roles in the Arabic face (lib/fonts ARABIC_FAMILY), weight for weight. */
const A = (w: "400Regular" | "500Medium" | "600SemiBold" | "700Bold") => `${ARABIC_FAMILY}_${w}`;
export const arabicFont: Record<keyof typeof latinFont, string> = {
  regular: A("400Regular"), medium: A("500Medium"), semibold: A("600SemiBold"), bold: A("700Bold"),
  display: A("600SemiBold"), displayHeavy: A("600SemiBold"), score: A("600SemiBold"), scoreSemi: A("600SemiBold"),
};

/** The interface's roles: decided once at start-up, as the language is (a change of language restarts the app). */
export const font: Record<keyof typeof latinFont, string> = isArabic ? arabicFont : latinFont;

/** Legacy size set used by M1 placeholder screens; new screens use components/Text variants. */
export const text = {
  title: { fontSize: 28, lineHeight: 32, fontWeight: "700" as const, letterSpacing: -0.5 },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: "700" as const },
  body: { fontSize: 16, lineHeight: 22, fontWeight: "400" as const },
  label: { fontSize: 14, lineHeight: 19, fontWeight: "600" as const },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: "400" as const },
} as const;

/** Minimum touch target (iOS 44 pt; Android asks 48 dp, so 48 is used everywhere). */
export const TOUCH = 48;

/** Largest text scale honoured before layouts are allowed to wrap rather than grow. */
export const MAX_FONT_SCALE = 1.6;

/** Smallest interface text (spec §2): 12; badge numbers alone may be 11 Bold. */
export const MIN_TEXT = 12;
export const BADGE_TEXT = 11;
