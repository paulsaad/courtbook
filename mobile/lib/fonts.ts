/**
 * Font files loaded at start-up; keys are the family names used in theme.font. English uses Inter (3 Dec 2026); Arabic uses ARABIC_FAMILY.
 * No italic face is loaded: never use fontStyle "italic" (Android fakes it by slanting, which draws wider than the text
 * was measured, and the last word is cut off; A17 acceptance, 2 Dec). `fontGuard.test.ts` enforces this.
 */
import { isArabic } from "./i18n";

const INTER = {
  Inter_400Regular: require("../assets/fonts/Inter_400Regular.ttf"),
  Inter_500Medium: require("../assets/fonts/Inter_500Medium.ttf"),
  Inter_600SemiBold: require("../assets/fonts/Inter_600SemiBold.ttf"),
  Inter_700Bold: require("../assets/fonts/Inter_700Bold.ttf"),
};

/**
 * The Arabic interface's typeface (Paul 23 Dec: a dedicated Arabic face, not the phone's fallback; IBM Plex Sans Arabic
 * preferred, compared with Noto Sans Arabic; English keeps Inter). The same four weights as Inter, so every role in
 * theme.font has its Arabic counterpart. Files are JavaScript assets loaded at start-up (no config plugin), so adding
 * them changes the update, not the native build.
 */
export const ARABIC_FAMILY = "IBMPlexSansArabic";
const ARABIC = {
  IBMPlexSansArabic_400Regular: require("../assets/fonts/IBMPlexSansArabic_400Regular.ttf"),
  IBMPlexSansArabic_500Medium: require("../assets/fonts/IBMPlexSansArabic_500Medium.ttf"),
  IBMPlexSansArabic_600SemiBold: require("../assets/fonts/IBMPlexSansArabic_600SemiBold.ttf"),
  IBMPlexSansArabic_700Bold: require("../assets/fonts/IBMPlexSansArabic_700Bold.ttf"),
};

/** Inter always (the MatchSlot name and slogan stay Inter in both languages); the Arabic files only in Arabic. */
export const FONTS = isArabic ? { ...INTER, ...ARABIC } : INTER;
