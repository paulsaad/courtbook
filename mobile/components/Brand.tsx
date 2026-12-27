import { tr } from "../lib/i18n";
import type { ReactNode } from "react";
import { Image, StyleSheet, View, useWindowDimensions } from "react-native";
import { Text } from "./Text";
import { color, latinFont } from "../lib/theme";
import { installedVariant as appVariant } from "../lib/appIdentity";
import { APP_NAME } from "../lib/brand";

/**
 * MatchSlot branding in the app (Paul, 3 Dec 2026). Only the approved artwork, exported by brand/exports.py from
 * brand/approved/MatchSlot_Approved_Brand_Complete; nothing here is drawn in code:
 *   - WEBSITE_LOGO: 06_Website/MatchSlot_Website_A.png, byte for byte (1000 × 260, its own dark emerald ground);
 *   - LOGO_LIGHT:   09_Transparent/MatchSlot_Emerald_B.png (Transparent B, for light surfaces), resized to 512 px.
 * Proportions are kept from the files themselves (aspectRatio), never stretched.
 */
export const WEBSITE_LOGO = require("../assets/brand/website-logo.png");
export const LOGO_LIGHT = require("../assets/brand/logo-light.png");
export const WEBSITE_LOGO_RATIO = 1000 / 260;
/** The canonical standalone emblem pair (brand/exports.py, Paul 4 Dec): emerald ring for light surfaces, white for dark. */
export const EMBLEM_LIGHT = require("../assets/brand/emblem-on-light.png");
export const EMBLEM_DARK = require("../assets/brand/emblem-on-dark.png");
export const EMBLEM_RATIO = 512 / 434;   // both files: the emblem's own width to height

/** The standalone emblem at its own proportions (never stretched). Decorative: the screen names MatchSlot in text. */
export function Emblem({ width, dark = false }: { width: number; dark?: boolean }) {
  return (
    <Image source={dark ? EMBLEM_DARK : EMBLEM_LIGHT} style={{ width, height: Math.round(width / EMBLEM_RATIO) }}
           resizeMode="contain" accessible={false} importantForAccessibility="no" testID={dark ? "brand-emblem-dark" : "brand-emblem"} />
  );
}

/**
 * Home header lockup (Direction A+ revision 2, amendment 6, Paul 13 Dec): the standalone emblem at 64, MatchSlot 24
 * Inter Bold in emerald, and the official slogan FIND • BOOK • PLAY at the standard's 12 px with 0.18 em tracking and
 * #FF0000 separators. The lockup is artwork: it keeps this size at every text size (shared spec §2), so it never
 * crowds the header icons; all other text follows the phone's text size.
 */
export const LOCKUP = { emblem: 56, name: 24, slogan: 12 } as const;   // Paul 26 Dec: emblem 64 → 56, a lower Home header
/** Brand artwork does not scale with text size (shared spec §2 / §8): the multiplier for the lockup's own text. */
export const LOCKUP_FONT_SCALE = 1;

export function HomeBrand({ size = LOCKUP.emblem, actions }: { size?: number; actions?: ReactNode }) {
  // Only very narrow screens stack the name under the emblem; text size no longer does, because the lockup is fixed.
  const { width } = useWindowDimensions();
  const stacked = width < 340;
  // Home header icons (device test 5 Dec): in the brand's top-right corner, not on a row of their own. The name and
  // slogan sit under them, bottom-aligned with the emblem, so nothing overlaps at any width. The logo is unchanged.
  // Stacked (narrow or large text): a compact row above the centred emblem, which has no free corner there.
  const beside = !!actions && !stacked;
  // Paul 26 Dec (Samsung review): one row — emblem, name and slogan centred on the emblem, the icons at the row's end —
  // so the logo lines up with the icons and the header is lower. A plain row is mirrored the same way in Arabic.
  return (
    <View testID="home-header">
      {actions && stacked ? <View style={styles.actionsRow} testID="home-header-actions-row">{actions}</View> : null}
    <View style={[styles.homeOuter, stacked && styles.homeStacked]}>
    <View style={[styles.homeRow, beside && { flex: 1 }, stacked && styles.homeStacked]} accessible accessibilityRole="header" accessibilityLabel={`${APP_NAME}. Find, book, play.`} testID={stacked ? "home-brand-stacked" : "home-brand"}>
      <Emblem width={size} />
      <View style={[{ flexShrink: 1, gap: 4 }, stacked && styles.homeStackedText]} testID="home-brand-text">
        <Text style={[styles.name, stacked && { textAlign: "center" }]} maxFontSizeMultiplier={LOCKUP_FONT_SCALE}>{APP_NAME}</Text>
        {/* the slogan's separators are red marks (graphics), not red text */}
        <View style={[styles.sloganRow, stacked && { justifyContent: "center" }]} accessible={false} testID="home-slogan">
          <Text style={styles.slogan} maxFontSizeMultiplier={LOCKUP_FONT_SCALE}>FIND</Text><View style={styles.dot} /><Text style={styles.slogan} maxFontSizeMultiplier={LOCKUP_FONT_SCALE}>BOOK</Text><View style={styles.dot} /><Text style={styles.slogan} maxFontSizeMultiplier={LOCKUP_FONT_SCALE}>PLAY</Text>
        </View>
        {appVariant === "staging" && (
          <View style={[styles.staging, { alignSelf: stacked ? "center" : "flex-start" }]} accessibilityLabel={tr("Staging app, test database")}><Text style={styles.stagingText}>STAGING</Text></View>
        )}
      </View>
    </View>
      {beside ? <View style={styles.actionsEnd} testID="home-header-actions-corner">{actions}</View> : null}
    </View>
    </View>
  );
}

/** Home header: the horizontal MatchSlot logo on its own dark tile, plus the staging marker in the staging app. */
export function Brand({ width = 240 }: { width?: number }) {   // review 3 Dec: about 28% larger than the first 188
  return (
    <View style={styles.row}>
      <Image
        source={WEBSITE_LOGO}
        style={[styles.logo, { width, height: Math.round(width / WEBSITE_LOGO_RATIO) }]}
        resizeMode="contain"
        accessible
        accessibilityRole="header"
        accessibilityLabel={APP_NAME}
        testID="brand-logo"
      />
      {appVariant === "staging" && (
        // The staging app must never be mistaken for the real one, on any screen that shows the brand.
        <View style={styles.staging} accessibilityLabel={tr("Staging app, test database")}><Text style={styles.stagingText}>STAGING</Text></View>
      )}
    </View>
  );
}

/** The full logo for light surfaces (sign-in). Decorative there: the screen's own heading names it. */
export function BrandLogo({ size = 120 }: { size?: number }) {
  return (
    <Image
      source={LOGO_LIGHT}
      style={{ width: size, height: size, alignSelf: "center" }}
      resizeMode="contain"
      accessible={false}
      importantForAccessibility="no"
      testID="brand-logo-light"
    />
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1 },
  logo: { borderRadius: 10, backgroundColor: color.night },
  homeRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  // Stacked (narrow or large text, review 4 Dec): emblem, name and slogan centred on one vertical axis, evenly spaced.
  // header icons (44 pt) in the top-right corner; the name starts below them (44 + 8)
  homeOuter: { flexDirection: "row", alignItems: "center", gap: 8 },
  actionsEnd: { flexDirection: "row", alignItems: "center", flexShrink: 0 },
  actionsRow: { flexDirection: "row", justifyContent: "flex-end", marginBottom: 4 },
  homeStacked: { flexDirection: "column", alignItems: "center", alignSelf: "stretch", gap: 12 },
  homeStackedText: { alignItems: "center" },
  name: { fontFamily: latinFont.bold, fontSize: LOCKUP.name, lineHeight: 28, letterSpacing: -0.3, color: color.cedar },   // the only Bold text besides badge numbers
  // One line, always (iPhone test, 5 Dec): a wrapping row let iOS shrink the text column to the name's width and break
  // FIND / BOOK / PLAY onto separate lines. Narrow screens and large text use the stacked layout, which has the room.
  // the slogan is a brand mark: FIND • BOOK • PLAY in this order, left to right, in every language
  sloganRow: { flexDirection: "row", direction: "ltr", alignItems: "center", flexWrap: "nowrap", columnGap: 6 },
  slogan: { fontFamily: latinFont.semibold, fontSize: LOCKUP.slogan, lineHeight: 16, letterSpacing: LOCKUP.slogan * 0.18, marginRight: -LOCKUP.slogan * 0.18, color: color.cedar },   // 12 px, 0.18 em (standards v1.2)
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: color.red },   // brand red: graphics only
  staging: { backgroundColor: color.warnSoft, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  stagingText: { fontFamily: latinFont.bold, fontSize: 12, letterSpacing: 0.8, color: color.warnInk },
});
