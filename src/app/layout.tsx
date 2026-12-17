import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import TabBar from "@/components/TabBar";
import FreshOnReturn from "@/components/FreshOnReturn";
import { indexable } from "@/lib/seo";
import { isLegalSurface } from "@/lib/siteSurface";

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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        {/* Desktop (≥ 1024 px): the top bar goes here, before the content (keyboard order, H7); see TabBar. */}
        <div id="top-nav" />
        {/* Desktop (≥ 1024 px): room for the fixed top bar instead of the bottom tab bar. */}
        <div id="main" tabIndex={-1} className="pb-[calc(3.5rem+env(safe-area-inset-bottom))] outline-none lg:pb-0 lg:pt-16">{children}</div>
        {!isLegalSurface() && <TabBar />}{/* WS8: no navigation (and no sign-in state) on the legal-only surface */}
        <FreshOnReturn />
      </body>
    </html>
  );
}
