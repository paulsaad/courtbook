import { Platform, StyleSheet, Text as RNText, useWindowDimensions, type StyleProp, type TextProps, type TextStyle } from "react-native";
import { color, font, MAX_FONT_SCALE } from "../lib/theme";
import { plainText, useAnnounce } from "../lib/announce";
import { isArabic, tr, trChildren } from "../lib/i18n";

/**
 * The type scale. Readability floor from the approved design: body 16–17, secondary 15,
 * captions 13, nothing smaller except tab labels (12). Every variant follows the phone's text
 * size up to MAX_FONT_SCALE; layouts wrap rather than clip beyond that.
 */
export const variants = {
  // Direction A+ type (shared spec §2): titles and headings 600; 12 is the floor for every interface text
  title: { fontFamily: font.displayHeavy, fontSize: 27, lineHeight: 33, letterSpacing: -0.5, color: color.ink },
  heading: { fontFamily: font.display, fontSize: 18, lineHeight: 24, color: color.ink },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 22, color: color.ink },
  strong: { fontFamily: font.semibold, fontSize: 16, lineHeight: 22, color: color.ink },
  secondary: { fontFamily: font.regular, fontSize: 15, lineHeight: 20, color: color.muted },
  label: { fontFamily: font.medium, fontSize: 15, lineHeight: 20, color: color.ink },   // labels: Inter Medium (brand)
  caption: { fontFamily: font.regular, fontSize: 13, lineHeight: 17, color: color.ink3 },
  eyebrow: { fontFamily: font.medium, fontSize: 14, lineHeight: 18, color: color.muted },   // section labels: sentence case, Medium (Direction A; was Bold capitals)
  score: { fontFamily: font.score, fontSize: 32, lineHeight: 34, color: color.ink },
} satisfies Record<string, TextStyle>;

export type Variant = keyof typeof variants;

/**
 * Interface text is translated where it is drawn (lib/i18n): `children` and the screen-reader label. Text that people
 * wrote (names, messages, notes, bios, addresses) is passed with `noTranslate`, so it is never looked up.
 */
export function Text({ variant = "body", style, maxFontSizeMultiplier = MAX_FONT_SCALE, noTranslate, children, accessibilityLabel, ...rest }: TextProps & { variant?: Variant; noTranslate?: boolean }) {
  const capped = useCappedLineHeight([variants[variant], style], maxFontSizeMultiplier, rest.allowFontScaling);
  const shown = noTranslate ? children : trChildren(children);
  const alert = useAlertProps({ ...rest, children: shown });
  const label = accessibilityLabel && !noTranslate ? tr(accessibilityLabel) : accessibilityLabel;
  return <RNText maxFontSizeMultiplier={maxFontSizeMultiplier} style={[variants[variant], style, capped, isArabic ? ARABIC : null]} {...alert} {...rest} accessibilityLabel={label}>{shown}</RNText>;
}
/** Arabic letters join: Latin letter-spacing (titles use -0.5) would break the joins. */
const ARABIC = { letterSpacing: 0 } as const;

/**
 * React Native's own Text, unstyled, for screens that use it, with the same read-out as Text when it is an alert.
 * Use it for a message that appears after an action, with `accessibilityRole="alert"`.
 */
export function AlertText({ children, ...props }: TextProps) {
  const shown = trChildren(children);
  const alert = useAlertProps({ ...props, children: shown });
  return <RNText {...alert} {...props}>{shown}</RNText>;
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

/** React Native's own Text with no type-scale style, translated like Text (for the screens that style it themselves). */
export function PlainText({ children, accessibilityLabel, noTranslate, ...props }: TextProps & { noTranslate?: boolean }) {
  return <RNText {...props} accessibilityLabel={accessibilityLabel && !noTranslate ? tr(accessibilityLabel) : accessibilityLabel}>{noTranslate ? children : trChildren(children)}</RNText>;
}
