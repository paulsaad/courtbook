import { Linking } from "react-native";
import * as WebBrowser from "expo-web-browser";

/**
 * M5: the legal pages live on the public website, so the app, the website and both store listings show the same text.
 * WEBSITE_URL is the live website, https://matchslot.app (lib/brand.ts). It serves from the production cutover (R5);
 * check-legal-pages --gate refuses a live build while it does not.
 * Both apps (live and staging) link to the live pages: the staging website preview is behind a Vercel login.
 * Release order (docs/m5/store-package.md §1a): the sign-in screen links here (Terms of use, Privacy policy; Paul's
 * request, #234), so scripts/check-legal-pages.mjs --gate is active: it refuses live builds and updates until every
 * linked page is legally approved, published and public, and only warns on staging. Until the live website is
 * published, these links open a page that cannot be reached; that is expected on staging.
 */
export const WEBSITE_URL = "https://matchslot.app";

export const LEGAL_PAGES = [
  { key: "privacy", label: "Privacy policy", url: `${WEBSITE_URL}/privacy` },
  { key: "terms", label: "Terms of use", url: `${WEBSITE_URL}/terms` },
  { key: "delete-account", label: "Deleting your account", url: `${WEBSITE_URL}/delete-account` },
] as const;

/** Opens a legal page in the in-app browser (Safari / Chrome custom tab), or the phone's browser if that fails. */
export async function openLegalPage(url: string): Promise<void> {
  try {
    await WebBrowser.openBrowserAsync(url);
  } catch {
    await Linking.openURL(url).catch(() => undefined);
  }
}
