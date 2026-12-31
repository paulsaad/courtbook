import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "./Text";
import { Icon } from "./Icon";
import { color, elevation, radius, space, TOUCH } from "../lib/theme";

/** The reasons named on the row, in the order the report sheet offers them (lib/safety REPORT_REASONS). */
export const REPORT_ROW_HINT = "Spam, abuse, something inappropriate, or a threat";

/**
 * Direction A+ revision 2 (Paul, 13 Dec): "Report this game" and "Report this coach" are a full row with the flag icon
 * and the reasons, not a grey caption. Opens the same report sheet as before; nothing about reporting itself changes.
 */
export function ReportRow({ label, onPress, testID }: { label: string; onPress: () => void; testID: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={REPORT_ROW_HINT} onPress={onPress} testID={testID}
               style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.pressed }]}>
      <Icon name="flag" size={20} color={color.muted} />
      <View style={styles.text}>
        <Text variant="strong">{label}</Text>
        <Text variant="caption">{REPORT_ROW_HINT}</Text>
      </View>
      <Icon name="chevronRight" size={18} color={color.ink3} />
    </Pressable>
  );
}

/** The same action as a 44 pt flag button for a screen header (A+: "a flag button in the header plus a full row"). */
export function ReportFlagButton({ label, onPress, testID }: { label: string; onPress: () => void; testID: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4} testID={testID}
               style={({ pressed }) => [styles.flag, pressed && { opacity: 0.8 }]}>
      <Icon name="flag" size={20} color={color.ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH + 16, paddingHorizontal: space.lg, paddingVertical: space.md,
    backgroundColor: color.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.line, ...elevation.card },
  text: { flex: 1, gap: 2 },
  flag: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: color.card, borderWidth: 1, borderColor: color.line },
});
