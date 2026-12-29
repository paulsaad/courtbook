import { useSyncExternalStore } from "react";
import { StyleSheet, View } from "react-native";
import { PlainText as Text } from "./Text";
import { useWindowInsets } from "../lib/insets";
import { FAULT_LABEL, currentFault, subscribeFault } from "../lib/testFaults";
import { color } from "../lib/theme";

/**
 * While a test fault is on, a strip at the bottom of every screen says so — it cannot be forgotten. Test builds only
 * (lib/testFaults.ts: never in a distributed build). It takes its place in the layout below the screens (app/_layout.tsx
 * tells them the bottom edge is used), so it no longer covers buttons and tab labels (A17 acceptance, 2 Dec).
 */
export function TestFaultBanner() {
  const insets = useWindowInsets();
  const fault = useSyncExternalStore(subscribeFault, currentFault);
  if (fault === "off") return null;
  return (
    <View pointerEvents="none" style={[styles.bar, { paddingBottom: insets.bottom + 2 }]} accessibilityRole="alert" testID="test-fault-strip">
      <Text style={styles.text}>Test mode: {FAULT_LABEL[fault].toLowerCase()}. Turn it off in Profile → Test tools.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: color.warnInk, paddingTop: 4, paddingHorizontal: 12 },
  text: { color: color.onDark, fontSize: 12, fontWeight: "700", textAlign: "center" },
});
