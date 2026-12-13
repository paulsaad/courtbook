import { Platform, StyleSheet, Text as RNText, useWindowDimensions, type StyleProp, type TextProps, type TextStyle } from "react-native";
import { color, font, MAX_FONT_SCALE } from "../lib/theme";
import { LAB } from "../lib/visualLab";
import { plainText, useAnnounce } from "../lib/announce";

/**
 * The type scale. Readability floor from the approved design: body 16–17, secondary 15,
 * captions 13, nothing smaller except tab labels (12). Every variant follows the phone's text
 * size up to MAX_FONT_SCALE; layouts wrap rather than clip beyond that.
 */
export const variants = {
  title: { fontFamily: font.displayHeavy, fontSize: LAB === "B" ? 28 : 30, lineHeight: 34, letterSpacing: -0.6, color: color.ink },
  heading: { fontFamily: font.display, fontSize: 20, lineHeight: 26, color: color.ink },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 22, color: color.ink },
  strong: { fontFamily: font.semibold, fontSize: 16, lineHeight: 22, color: color.ink },
  secondary: { fontFamily: font.regular, fontSize: 15, lineHeight: 20, color: color.muted },
  label: { fontFamily: font.medium, fontSize: 15, lineHeight: 20, color: color.ink },   // labels: Inter Medium (brand)
  caption: { fontFamily: font.regular, fontSize: 13, lineHeight: 17, color: color.muted },
  eyebrow: LAB ? { fontFamily: font.medium, fontSize: 14, lineHeight: 18, letterSpacing: 0, textTransform: "none", color: color.muted }
    : { fontFamily: font.bold, fontSize: 14, lineHeight: 18, letterSpacing: 0.8, textTransform: "uppercase", color: color.muted },
  score: { fontFamily: font.score, fontSize: 32, lineHeight: 34, color: color.ink },
} satisfies Record<string, TextStyle>;

export type Variant = keyof typeof variants;

export function Text({ variant = "body", style, maxFontSizeMultiplier = MAX_FONT_SCALE, ...rest }: TextProps & { variant?: Variant }) {
  const capped = useCappedLineHeight([variants[variant], style], maxFontSizeMultiplier, rest.allowFontScaling);
  const alert = useAlertProps(rest);
  return <RNText maxFontSizeMultiplier={maxFontSizeMultiplier} style={[variants[variant], style, capped]} {...alert} {...rest} />;
}

/**
 * React Native's own Text, unstyled, for screens that use it, with the same read-out as Text when it is an alert.
 * Use it for a message that appears after an action, with `accessibilityRole="alert"`.
 */
export function AlertText(props: TextProps) {
  const alert = useAlertProps(props);
  return <RNText {...alert} {...props} />;
}

/** A Text with the alert role is read out when it appears (lib/announce.ts); on Android it is also a polite live region. */
function useAlertProps(p: TextProps): Pick<TextProps, "accessibilityLiveRegion"> {
  const isAlert = p.accessibilityRole === "alert" || p.role === "alert";
  useAnnounce(isAlert ? plainText(p.children) : null, { liveRegion: true });
  return isAlert ? { accessibilityLiveRegion: "polite" } : {};
}

/**
 * React Native on Android scales `lineHeight` by the phone's full text size and ignores
 * `maxFontSizeMultiplier`, while the letters stop growing at the cap (TextAttributeProps.kt). At the
 * largest sizes that left wide gaps between lines (×2.0 phone setting, ×1.6 cap: lines 1.25× too far
 * apart). Past the cap, the line height given here is pre-shrunk so it lands where the cap puts the
 * letters. iOS already applies the cap to both, so nothing changes there.
 */
export function cappedLineHeight(lineHeight: number | undefined, fontScale: number, cap: number | undefined, os: string, allowFontScaling = true) {
  if (os !== "android" || !allowFontScaling || !lineHeight || !cap || cap < 1 || fontScale <= cap) return null;
  return { lineHeight: (lineHeight * cap) / fontScale };
}

export function useCappedLineHeight(style: StyleProp<TextStyle>, cap: number | undefined, allowFontScaling?: boolean) {
  const { fontScale } = useWindowDimensions();
  return cappedLineHeight(StyleSheet.flatten(style)?.lineHeight, fontScale, cap, Platform.OS, allowFontScaling);
}
