import { StyleSheet, View } from "react-native";
import { PlainText as Text } from "./Text";
import { Image } from "expo-image";
import { usePhotoImage } from "../lib/playerPhoto";
import { initials } from "../lib/profile";
import { color, font, MAX_FONT_SCALE } from "../lib/theme";

/**
 * B3: a player's picture, or their initials when there is none or the viewer may not see it. Decorative for screen
 * readers (the name is always written next to it). Used only in a game's players list, its join requests and the
 * game chat (avatarPlaces.test keeps it there): never on club, coach, search, booking or notification screens.
 */
export function Avatar({ id, name, version, size = 28 }: { id: string; name: string | null; version: number | null | undefined; size?: number }) {
  const box = { width: size, height: size, borderRadius: size / 2 };
  const fallback = <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.initials, { fontSize: Math.round(size * 0.4) }]}>{initials(name)}</Text>;
  return (
    <View style={[styles.box, box]} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden testID={`avatar-${id}`}>
      {version != null ? <Photo id={id} version={version} box={box} fallback={fallback} /> : fallback}
    </View>
  );
}

/** Only for a player with a visible photo: the image is read once per version, initials until (or unless) it arrives. */
function Photo({ id, version, box, fallback }: { id: string; version: number; box: object; fallback: React.ReactElement }) {
  const img = usePhotoImage(id, version);
  return img.data ? <Image source={{ uri: img.data }} style={box} contentFit="cover" cachePolicy="memory" testID={`avatar-photo-${id}`} /> : fallback;
}

const styles = StyleSheet.create({
  box: { backgroundColor: color.cedarSoft, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  initials: { fontFamily: font.semibold, color: color.cedarDeep },
});
