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
  night: "#002A19", // hero surfaces, tickets (MatchSlot dark emerald)
  cedar: "#063D30", // primary actions, free slots, success (MatchSlot primary emerald)
  cedarDeep: "#063D30", // green text on light surfaces (11.5:1 on ground)
  cedarSoft: "#DCEBE4", // emerald tint (cedarDeep on it 9.6:1)
  ground: "#F7F8F5", // page background: MatchSlot off-white (Paul, 3 Dec; was limestone #F3EFE7). Same value as the website.
  line: "#E2DCCF", // hairlines and borders; card edges (white cards are 1.07:1 on ground, so the edge is this line: 1.37:1 to white, 1.28:1 to ground)
  card: "#FFFFFF",
  ink: "#0F1512",
  muted: "#4A5450", // 7.4:1 on ground, 7.9:1 on white
  red: "#FF0000", // MatchSlot signature red: marks, edges, large bold text only (see above)
  redInk: "#CC0000", // signature red for small text and badge fills (5.9:1 on white; white on it 5.9:1)
  redOnDark: "#F2A0AC", // red for text on night surfaces (7.6:1)
  danger: "#B42318", // errors, always with words
  dangerSoft: "#FDECEA", // cancelled status chip fill (danger text on it 5.75:1)
  warnSoft: "#FCEFD2", // limited availability, pending states
  warnInk: "#7A4E00", // 6.3:1 on warnSoft
  // Status pills shared with the website (design standards v1, Main, 4 Dec): Requested and Cancelled.
  requestedSoft: "#F4EFE3",
  requestedInk: "#6B5214", // 6.6:1 on requestedSoft
  cancelledSoft: "#FBE7EA", // with redInk text: 5.1:1
  booked: "#6B6455", // unavailable slots, 5.5:1 on ground
  emptySlot: "#7D7565", // dashed open-spot circles, 4.6:1 on white
  onDark: "#FFFFFF",
  onDarkMuted: "#CFE6D8",
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

export const radius = { sm: 10, md: 14, lg: 18, xl: 22, pill: 999 } as const;

/**
 * Typefaces (SIL Open Font License, files in assets/fonts). Custom fonts carry their weight in the
 * family name, so components set fontFamily and never fontWeight (Android otherwise substitutes).
 */
export const font = {
  regular: "Inter_400Regular",
  medium: "Inter_500Medium",
  semibold: "Inter_600SemiBold",
  bold: "Inter_700Bold",
  // MatchSlot (3 Dec): Inter throughout — headings Bold, body Regular, buttons SemiBold, labels Medium. The token
  // names below stay (35 call sites), all now Inter.
  display: "Inter_700Bold",
  displayHeavy: "Inter_700Bold",
  score: "Inter_700Bold", // times, prices, counts
  scoreSemi: "Inter_600SemiBold",
} as const;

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
