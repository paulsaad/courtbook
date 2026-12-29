import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
// Arabic pages only (globals.css html[lang="ar"]): IBM Plex Sans Arabic, Paul's choice (23 Dec) for the website and the
// app, in the four weights the interface uses. Self-hosted, like Inter: no font service is contacted. A browser downloads
// a face only when a page uses it, so English pages are unchanged.
import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/500.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import "@fontsource/ibm-plex-sans-arabic/700.css";
import "./globals.css";
import TabBar from "@/components/TabBar";
import FreshOnReturn from "@/components/FreshOnReturn";
import { indexable } from "@/lib/seo";
import { isLegalSurface } from "@/lib/siteSurface";
import { DEFAULT_LOCALE, dirOf, enabledLocales, type Locale } from "@/lib/i18n/config";
import { getLocale } from "@/lib/i18n/server";
import { LocaleProvider } from "@/lib/i18n/I18nProvider";
import DomTranslator from "@/lib/i18n/DomTranslator";

const SITE = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
const DESCRIPTION = "Find a game, book a court and play: sports courts, players and coaches in Lebanon.";

export const metadata: Metadata = {
  title: "MatchSlot · FIND • BOOK • PLAY",   // pages set their own full titles ("Privacy policy · MatchSlot")
  description: DESCRIPTION,
  ...(/^https:\/\//.test(SITE) ? { metadataBase: new URL(SITE) } : {}),
  openGraph: { type: "website", siteName: "MatchSlot", title: "MatchSlot · FIND • BOOK • PLAY", description: DESCRIPTION, locale: "en_GB",
    images: [{ url: "/brand/matchslot-profile-square.png", width: 1024, height: 1024, alt: "MatchSlot" }] },   // approved social square
  twitter: { card: "summary", title: "MatchSlot · FIND • BOOK • PLAY", description: DESCRIPTION },
  // only the production website may be indexed (lib/seo.ts); staging and previews never
  robots: indexable({ VERCEL_ENV: process.env.VERCEL_ENV, SITE_URL: process.env.SITE_URL }) ? undefined : { index: false, follow: false },
  applicationName: "MatchSlot",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "MatchSlot" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#063d30",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // H2: the cookie is read only where a second language is offered (staging while Arabic is built); elsewhere, and
  // always on the legal-only surface, the page is English and nothing about rendering changes.
  const locale: Locale = !isLegalSurface() && enabledLocales().length > 1 ? await getLocale() : DEFAULT_LOCALE;
  return (
    <html lang={locale} dir={dirOf(locale)} className={locale === "ar" ? "i18n-pending" : undefined}>
      <body className="min-h-screen antialiased">
        <LocaleProvider locale={locale}>
        {/* Desktop (≥ 1024 px): the top bar goes here, before the content (keyboard order, H7); see TabBar. */}
        <div id="top-nav" />
        {/* Desktop (≥ 1024 px): room for the fixed top bar instead of the bottom tab bar. */}
        <div id="main" tabIndex={-1} className="pb-[calc(3.5rem+env(safe-area-inset-bottom))] outline-none lg:pb-0 lg:pt-16">{children}</div>
        {!isLegalSurface() && <TabBar />}{/* WS8: no navigation (and no sign-in state) on the legal-only surface */}
        <FreshOnReturn />
        <DomTranslator />
        </LocaleProvider>
      </body>
    </html>
  );
}
