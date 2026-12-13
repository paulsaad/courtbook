import type { ReactNode } from "react";
import { Image, StyleSheet, View, useWindowDimensions } from "react-native";
import { Text } from "./Text";
import { color, font } from "../lib/theme";
import { installedVariant as appVariant } from "../lib/appIdentity";
import { APP_NAME } from "../lib/brand";
import { LAB } from "../lib/visualLab";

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
 * Home header (approved 4 Dec, reference for the website): the standalone emblem at 120 dp, then MatchSlot (Inter Bold,
 * emerald) above the official slogan FIND • BOOK • PLAY (SemiBold capitals, red separators). Keep these proportions.
 */
/** The slogan grows with the phone's text size only this far; above 1.3 the brand is stacked anyway. */
export const SLOGAN_MAX_SCALE = 1.3;

export function HomeBrand({ size: size0 = 120, actions }: { size?: number; actions?: ReactNode }) {
  const size = LAB === "A" ? 72 : LAB === "B" ? 52 : size0;   // VISUAL LAB: a smaller brand block
  // Narrow screens and large text stack the name under the emblem; the emblem itself keeps its size (review, 4 Dec).
  const { width, fontScale } = useWindowDimensions();
  const stacked = width < 360 || fontScale >= 1.3;
  // Home header icons (device test 5 Dec): in the brand's top-right corner, not on a row of their own. The name and
  // slogan sit under them, bottom-aligned with the emblem, so nothing overlaps at any width. The logo is unchanged.
  // Stacked (narrow or large text): a compact row above the centred emblem, which has no free corner there.
  const beside = !!actions && !stacked;
  return (
    <View testID="home-header">
      {actions && stacked ? <View style={styles.actionsRow} testID="home-header-actions-row">{actions}</View> : null}
      {beside ? <View style={styles.actionsCorner} testID="home-header-actions-corner">{actions}</View> : null}
    <View style={[styles.homeRow, beside && styles.homeRowUnderActions, stacked && styles.homeStacked]} accessible accessibilityRole="header" accessibilityLabel={`${APP_NAME}. Find, book, play.`} testID={stacked ? "home-brand-stacked" : "home-brand"}>
      <Emblem width={size} />
      <View style={[{ flexShrink: 1, gap: 6 }, beside && styles.textUnderActions, stacked && styles.homeStackedText]} testID="home-brand-text">
        <Text style={[styles.name, LAB === "A" && { fontSize: 24, lineHeight: 28 }, LAB === "B" && { fontSize: 20, lineHeight: 24, fontFamily: font.semibold }, stacked && { textAlign: "center" }]}>{APP_NAME}</Text>
        {/* the slogan's separators are red marks (graphics), not red text */}
        <View style={[styles.sloganRow, stacked && { justifyContent: "center" }]} accessible={false} testID="home-slogan">
          <Text style={styles.slogan} maxFontSizeMultiplier={SLOGAN_MAX_SCALE}>FIND</Text><View style={styles.dot} /><Text style={styles.slogan} maxFontSizeMultiplier={SLOGAN_MAX_SCALE}>BOOK</Text><View style={styles.dot} /><Text style={styles.slogan} maxFontSizeMultiplier={SLOGAN_MAX_SCALE}>PLAY</Text>
        </View>
        {appVariant === "staging" && (
          <View style={[styles.staging, { alignSelf: stacked ? "center" : "flex-start" }]} accessibilityLabel="Staging app, test database"><Text style={styles.stagingText}>STAGING</Text></View>
        )}
      </View>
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
        <View style={styles.staging} accessibilityLabel="Staging app, test database"><Text style={styles.stagingText}>STAGING</Text></View>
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
  homeRow: { flexDirection: "row", alignItems: "center", gap: 16 },
  // Stacked (narrow or large text, review 4 Dec): emblem, name and slogan centred on one vertical axis, evenly spaced.
  // header icons (44 pt) in the top-right corner; the name starts below them (44 + 8)
  actionsCorner: { position: "absolute", top: 0, right: 0, zIndex: 1 },
  actionsRow: { flexDirection: "row", justifyContent: "flex-end", marginBottom: 4 },
  homeRowUnderActions: { alignItems: "flex-end" },
  textUnderActions: { paddingTop: LAB ? 0 : 52 },
  homeStacked: { flexDirection: "column", alignItems: "center", alignSelf: "stretch", gap: 12 },
  homeStackedText: { alignItems: "center" },
  name: { fontFamily: font.bold, fontSize: 30, lineHeight: 36, letterSpacing: -0.3, color: color.cedar },
  // One line, always (iPhone test, 5 Dec): a wrapping row let iOS shrink the text column to the name's width and break
  // FIND / BOOK / PLAY onto separate lines. Narrow screens and large text use the stacked layout, which has the room.
  sloganRow: { flexDirection: "row", alignItems: "center", flexWrap: "nowrap", columnGap: 10 },
  slogan: { fontFamily: font.semibold, fontSize: 12, lineHeight: 16, letterSpacing: 2.9, marginRight: -2.9, color: color.cedar },
  dot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: color.red },
  staging: { backgroundColor: color.warnSoft, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  stagingText: { fontFamily: font.bold, fontSize: 12, letterSpacing: 0.8, color: color.warnInk },
});
