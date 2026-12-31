import { useContext, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { Text } from "./Text";
import { color, font, space } from "../lib/theme";

/**
 * A tab's page title (design standards v1: phone page title 26–28 Bold, sentence case), drawn in the page instead of
 * a navigation bar, with an optional action on the right (Post a game). Wraps under large text instead of cutting.
 */
export function ScreenTitle({ title, action, inset = true }: { title: string; action?: ReactNode; inset?: boolean }) {
  const top = useContext(SafeAreaInsetsContext)?.top ?? 0;   // no provider (a lone screen in a test): no inset
  return (
    <View style={[styles.row, inset && { paddingTop: top + space.md }]}>
      <Text style={styles.title} accessibilityRole="header">{title}</Text>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.md },
  title: { fontFamily: font.semibold, fontSize: 26, lineHeight: 32, letterSpacing: -0.4, color: color.ink, flexShrink: 1 },
});
