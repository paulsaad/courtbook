import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { PlainText as Text } from "./Text";
import { Image } from "expo-image";
import { color, font, MAX_FONT_SCALE } from "../lib/theme";

/** The initials drawn for a club without a logo: the first letters of its first two words that are not filler. */
export function clubInitials(name: string | null | undefined): string {
  const words = (name ?? "").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w && !/^(the|club|and|of|de|du|al|el)$/i.test(w));
  return (words.slice(0, 2).map((w) => w[0]).join("") || "•").toUpperCase();
}

/**
 * A club's logo (13 Dec, WS3): the uploaded logo on a white tile, or, without one (or if it fails to load), the club's
 * initials on the emerald tint. Square with rounded corners at every size, so a row of clubs lines up. Decorative for
 * screen readers: the club's name is always written beside it.
 */
export function ClubLogo({ name, uri, size = 40, testID }: { name: string; uri: string | null | undefined; size?: number; testID?: string }) {
  const [failed, setFailed] = useState(false);
  const box = { width: size, height: size, borderRadius: Math.round(size * 0.25) };
  const show = !!uri && !failed;
  return (
    <View style={[styles.tile, box, show ? styles.withImage : styles.initialsTile]} accessible={false} importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden testID={testID ?? "club-logo"}>
      {show ? (
        <Image source={{ uri: uri! }} style={{ width: size - 6, height: size - 6 }} contentFit="contain" cachePolicy="memory-disk"
               onError={() => setFailed(true)} accessible={false} testID={`${testID ?? "club-logo"}-image`} />
      ) : (
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.initials, { fontSize: Math.round(size * 0.36) }]} testID={`${testID ?? "club-logo"}-initials`}>{clubInitials(name)}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
  withImage: { backgroundColor: color.card, borderWidth: 1, borderColor: color.line },
  initialsTile: { backgroundColor: color.cedarSoft },
  initials: { fontFamily: font.semibold, color: color.cedarDeep },
  badge: { position: "absolute", left: -4, bottom: -4, borderRadius: 8, backgroundColor: color.card, padding: 1 },
});

/**
 * The picture on a club's card (Courts list, map preview): its cover photo with the logo in the corner; without a cover,
 * the logo (or initials) fills the square. Replaces the court-line placeholder, which said nothing about the club.
 */
export function ClubThumb({ name, cover, logo, size = 64 }: { name: string; cover: string | null; logo: string | null; size?: number }) {
  const [coverFailed, setCoverFailed] = useState(false);
  if (!cover || coverFailed) return <ClubLogo name={name} uri={logo} size={size} testID="club-thumb-logo" />;
  return (
    <View style={{ width: size, height: size }} testID="club-thumb">
      <Image source={{ uri: cover }} style={{ width: size, height: size, borderRadius: 12 }} contentFit="cover" accessible={false} onError={() => setCoverFailed(true)} />
      {logo ? <View style={styles.badge}><ClubLogo name={name} uri={logo} size={Math.round(size * 0.4)} testID="club-thumb-badge" /></View> : null}
    </View>
  );
}
