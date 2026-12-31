import { Pressable, StyleSheet, type ViewStyle } from "react-native";
import type { ReactNode } from "react";
import { Text } from "./Text";
import { color, font, TOUCH, radius } from "../lib/theme";
import { haptic } from "../lib/haptics";

/**
 * A filter or choice pill. `selected` is announced to screen readers, not only drawn.
 * tone "sport": the selected sport is outlined in red with a bold label (brand accent), so it never
 * looks like a selected time, which is green.
 */
export function Chip({ label, selected = false, onPress, icon, style, tone = "filter", disabled = false, testID, role = "button" }: { label: string; selected?: boolean; onPress: () => void; icon?: ReactNode; style?: ViewStyle; tone?: "filter" | "sport"; disabled?: boolean; testID?: string; role?: "button" | "radio" }) {
  const on = tone === "sport" ? styles.sportOn : styles.on;
  const textOn = tone === "sport" ? styles.sportTextOn : styles.textOn;
  return (
    <Pressable
      testID={testID}
      // "radio" for one choice among several (the court): announced as checked, inside its radio group
      accessibilityRole={role}
      accessibilityState={role === "radio" ? { checked: selected, disabled } : { selected, disabled }}
      disabled={disabled}
      // Drawn 44 tall; the touch area reaches 48 (TOUCH) so it meets Android's target size too.
      hitSlop={{ top: 2, bottom: 2 }}
      onPress={() => {
        haptic.select();
        onPress();
      }}
      style={({ pressed }) => [styles.chip, selected ? on : styles.off, pressed && { opacity: 0.85 }, disabled && !selected && { opacity: 0.5 }, style]}
    >
      {icon}
      <Text style={[styles.text, selected && textOn]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: { minHeight: TOUCH - 4, paddingHorizontal: 14, borderRadius: radius.chip, flexDirection: "row", alignItems: "center", gap: 6 },
  // Direction A+ (shared spec §5, §7): one selected style everywhere, the emerald tint with emerald 600 words, so the
  // choice is shown by fill AND weight, never colour alone. Red is never a chip border.
  on: { backgroundColor: color.cedarSoft, borderWidth: 1, borderColor: color.cedarSoft2 },
  off: { backgroundColor: color.card, borderWidth: 1, borderColor: color.line2 },
  text: { fontFamily: font.medium, fontSize: 15, color: color.ink },
  textOn: { fontFamily: font.semibold, color: color.emInk },
  sportOn: { backgroundColor: color.cedarSoft, borderWidth: 1, borderColor: color.cedarSoft2 },
  sportTextOn: { color: color.emInk },
});
