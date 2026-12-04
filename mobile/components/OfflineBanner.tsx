import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useOnline } from "../lib/online";
import { useAnnounce } from "../lib/announce";
import { color, space } from "../lib/theme";

/**
 * Floats over the top of the screen only while the phone is offline; renders nothing otherwise,
 * so it never shifts layout. What was already loaded stays on screen underneath.
 */
export function OfflineBanner() {
  const insets = useSafeAreaInsets();
  const online = useOnline();
  useAnnounce(online ? null : OFFLINE);   // read out each time the bar appears (lib/announce.ts); a live region is silent when a view appears
  if (online) return null;
  return (
    <View
      accessibilityRole="alert"
      pointerEvents="none"
      style={[styles.bar, { paddingTop: insets.top + space.xs }]}
    >
      <Text style={styles.text}>{OFFLINE}</Text>
    </View>
  );
}

const OFFLINE = "You're offline. Showing what was last loaded.";

const styles = StyleSheet.create({
  bar: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 10, backgroundColor: color.ink, paddingBottom: space.sm, paddingHorizontal: space.lg },
  text: { color: color.onDark, fontSize: 13, fontWeight: "600", textAlign: "center" },
});
