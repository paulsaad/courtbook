"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { enabledLocales, dirOf, LOCALE_COOKIE, type Locale } from "./config";
import { useLocale, useT } from "./I18nProvider";

/** Stores the choice (one-year preference cookie, the language code only) and sets the page's language and direction
 *  at once, before the server parts arrive in the new language. */
function applyLocale(l: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`;
  document.documentElement.lang = l;
  document.documentElement.dir = dirOf(l);
}

/** Language choice (H2). Shown only where more than one language is offered (config.ts). Stores the choice in a
 *  one-year preference cookie (no identifier) and reloads the page's server parts in the new language. */
export default function LanguageSwitch({ offered = enabledLocales(), className = "" }: { offered?: Locale[]; className?: string }) {
  const current = useLocale();
  const t = useT();
  const router = useRouter();
  const [saved, setSaved] = useState(false);
  if (offered.length < 2) return null;
  function choose(l: Locale) {
    if (l === current) return;
    applyLocale(l);
    setSaved(true);
    router.refresh();
  }
  return (
    <div className={className}><fieldset className="flex flex-wrap items-center gap-2">
      <legend className="sr-only">{t("lang.label")}</legend>
      <span aria-hidden="true" className="text-sm font-semibold text-muted">{t("lang.label")}</span>
      {offered.map((l) => (
        <button key={l} type="button" lang={l} dir={dirOf(l)} aria-pressed={l === current} onClick={() => choose(l)}
          className={`min-h-11 rounded-xl border px-4 text-sm font-semibold ${l === current ? "border-turf bg-turf-soft text-turf" : "border-grid bg-white text-ink"}`}>
          {t(`lang.${l}` as "lang.en")}
        </button>
      ))}
      {saved && <span role="status" className="text-sm text-muted">{t("lang.saved")}</span>}
    </fieldset></div>
  );
}
