import { StyleSheet, View } from "react-native";
import { PlainText as Text } from "./Text";
import { useWindowInsets } from "../lib/insets";
import { useOnline } from "../lib/online";
import { useAnnounce } from "../lib/announce";
import { color, space } from "../lib/theme";

/**
 * Shown at the top only while the phone is offline. It takes its place in the layout above the screens (app/_layout.tsx
 * tells them the top edge is used), so it never covers a header or a title (A17 acceptance, 2 Dec: it covered the
 * Courts and Bookings titles). While it shows, the status bar icons are light, readable on the dark bar; Shell in
 * app/_layout.tsx sets that, as the one place that decides the status bar.
 * Screens keep their own offline states: what was loaded stays, and a screen with nothing loaded says so itself.
 */
export function OfflineBanner() {
  const insets = useWindowInsets();
  const online = useOnline();
  useAnnounce(online ? null : OFFLINE);   // read out each time the bar appears (lib/announce.ts)
  if (online) return null;
  return (
    <View accessibilityRole="alert" style={[styles.bar, { paddingTop: insets.top + space.xs }]} testID="offline-banner">
      <Text style={styles.text}>{OFFLINE}</Text>
    </View>
  );
}

/** True whether or not anything was loaded before (a screen with nothing loaded says so itself). */
export const OFFLINE = "You're offline. What you see may be out of date.";

const styles = StyleSheet.create({
  bar: { backgroundColor: color.ink, paddingBottom: space.sm, paddingHorizontal: space.lg },
  text: { color: color.onDark, fontSize: 13, fontWeight: "600", textAlign: "center" },
});
