/**
 * Font files loaded at start-up; keys are the family names used in theme.font. MatchSlot uses Inter only (3 Dec 2026).
 * No italic face is loaded: never use fontStyle "italic" (Android fakes it by slanting, which draws wider than the text
 * was measured, and the last word is cut off; A17 acceptance, 2 Dec). `fontGuard.test.ts` enforces this.
 */
export const FONTS = {
  Inter_400Regular: require("../assets/fonts/Inter_400Regular.ttf"),
  Inter_500Medium: require("../assets/fonts/Inter_500Medium.ttf"),
  Inter_600SemiBold: require("../assets/fonts/Inter_600SemiBold.ttf"),
  Inter_700Bold: require("../assets/fonts/Inter_700Bold.ttf"),
};
