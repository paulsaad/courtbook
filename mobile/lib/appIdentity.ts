import * as Application from "expo-application";
import * as Updates from "expo-updates";
import { checkConnection, variantFromAppId, type Variant } from "./variant";

/** Which installed app this is, from its native bundle ID (null outside a native build). Identity only: name, branding,
 * sign-in mode, crash environment. */
export const installedVariant: Variant | null = variantFromAppId(Application.applicationId);

/**
 * Whose website API this app may call: the environment of the database it is actually connected to
 * (lib/variant.ts checkConnection, the same rule lib/supabase.ts connects with), never the bundle ID alone.
 * - staging app on the staging database → staging; live app on the live database → production (unchanged);
 * - closed-test binary (the live bundle on the closedtest channel, staging database) → staging (Aux 19 Dec, F1: it used
 *   to call https://matchslot.app, which serves only the legal pages during the closed test);
 * - a blocked connection (wrong database) → null: the API clients are off, so a session token is never sent anywhere.
 * The access token comes from that same database, so it only ever goes to that environment's website.
 * Public legal URLs (privacy, terms, support, account deletion) are not API calls: lib/legal.ts WEBSITE_URL, unchanged.
 */
export function serverVariantFor(appId: string | null | undefined, supabaseUrl: string | null | undefined, channel: string | null): Variant | null {
  if (!appId) return null;
  let origin = (supabaseUrl ?? "").trim();
  try { origin = new URL(origin).origin; } catch { return null; }
  const c = checkConnection(appId, origin, channel);
  return c.ok ? c.variant : null;
}

function installedChannel(): string | null {
  try { return Updates.channel ?? null; } catch { return null; }
}

export const serverVariant: Variant | null =
  serverVariantFor(Application.applicationId, process.env.EXPO_PUBLIC_SUPABASE_URL, installedChannel());
