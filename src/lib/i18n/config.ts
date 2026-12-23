/**
 * Website languages (H2, Paul 21 Dec: an Arabic interface is required for the public launch).
 * English stays the only language people can choose until Arabic is complete and Paul has approved it: the choice is
 * offered only where NEXT_PUBLIC_LOCALES names "ar" (a staging setting, read at build time). Everything else falls
 * back to English. Arabic is written right to left: the page's dir follows the language, and the layout uses logical
 * properties (ms-/me-/ps-/pe-/start-/end-/text-start/text-end), so the same classes serve both directions.
 */
export const LOCALES = ["en", "ar"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
/** The preference cookie: the chosen language only, no identifier (strictly a setting the person made). */
export const LOCALE_COOKIE = "ms_lang";

export function enabledLocales(raw: string | undefined = process.env.NEXT_PUBLIC_LOCALES): Locale[] {
  const named = (raw ?? "").split(",").map((s) => s.trim()).filter((s): s is Locale => (LOCALES as readonly string[]).includes(s));
  return named.includes(DEFAULT_LOCALE) ? named : [DEFAULT_LOCALE, ...named];
}

/** The language to show: the cookie's, only if it is offered here; otherwise English. */
export function pickLocale(cookie: string | undefined, enabled: Locale[] = enabledLocales()): Locale {
  return enabled.find((l) => l === cookie) ?? DEFAULT_LOCALE;
}

export const dirOf = (l: Locale): "ltr" | "rtl" => (l === "ar" ? "rtl" : "ltr");
