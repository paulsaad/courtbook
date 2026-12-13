import { ActivityIndicator, Pressable, StyleSheet, Text, type PressableProps } from "react-native";
import { color, font, radius, TOUCH, MAX_FONT_SCALE } from "../lib/theme";
import { LAB } from "../lib/visualLab";

type Props = Omit<PressableProps, "children" | "style"> & {
  label: string;
  variant?: "primary" | "secondary" | "quiet" | "dark" | "danger" | "dangerSolid";
  busy?: boolean;
};

/**
 * The one button. While `busy`, it ignores presses and says so to screen readers — the first line
 * of defence against a second tap; the database's idempotency is the real one.
 */
export function Button({ label, variant = "primary", busy = false, disabled, onPress, ...rest }: Props) {
  const inactive = busy || !!disabled;
  // Disabled (not busy): a solid neutral button with muted text, 5.75:1 — never a faded colour.
  // The 50 % fade made white text on pale green 2.15:1, too faint to read (O3, Galaxy, 18 Nov).
  const off = !!disabled && !busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      onPress={inactive ? undefined : onPress}
      style={({ pressed }) => [styles.base, off ? styles.disabled : styles[variant], busy && styles.inactive, pressed && !inactive && styles.pressed]}
      {...rest}
    >
      {busy ? (
        <ActivityIndicator color={variant === "primary" || variant === "dark" || variant === "dangerSolid" ? color.onDark : variant === "danger" ? color.danger : color.ink} />
      ) : (
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.text, off ? styles.textDisabled : variant === "primary" || variant === "dark" || variant === "dangerSolid" ? styles.textOnPrimary : variant === "danger" ? styles.textDanger : styles.textPlain]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: TOUCH + 6, borderRadius: radius.md + 2, alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
  primary: { backgroundColor: color.cedar },
  secondary: { backgroundColor: color.card, borderWidth: 1, borderColor: color.line },
  quiet: { backgroundColor: "transparent" },
  dark: { backgroundColor: color.night },
  // Destructive actions (as the website's btn-danger): an outlined button in the error red; the final confirmation solid.
  danger: { backgroundColor: color.card, borderWidth: 1.5, borderColor: color.danger },
  dangerSolid: { backgroundColor: color.danger },
  inactive: { opacity: 0.5 },
  disabled: { backgroundColor: color.line },
  pressed: { opacity: 0.85 },
  text: { fontFamily: LAB ? font.medium : font.semibold, fontSize: LAB === "B" ? 16 : 17 },   // buttons: Inter SemiBold (brand)
  textOnPrimary: { color: color.onDark },
  textPlain: { color: color.ink },
  textDanger: { color: color.danger },
  textDisabled: { color: color.muted },
});
