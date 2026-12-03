import { Image, StyleSheet, View } from "react-native";
import { Text } from "./Text";
import { color, font } from "../lib/theme";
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
  staging: { backgroundColor: color.warnSoft, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  stagingText: { fontFamily: font.bold, fontSize: 12, letterSpacing: 0.8, color: color.warnInk },
});
