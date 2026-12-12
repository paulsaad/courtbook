import { PRODUCTION_ORIGIN } from "@/lib/seo";
import { STAGING_SUPABASE_HOST } from "@/lib/monitoringTest";

/** Staging only (WS3, 12 Dec): the synthetic device-test accounts (…@courtbook.test) have no inbox, so the website's
 *  e-mail code cannot reach them. On the STAGING website only, they may sign in with the password their account
 *  already has (the phones use the same), through Supabase Auth's normal password sign-in: the same session, the same
 *  row-level security and the same database rules as any other sign-in. No bypass, nothing stored or embedded here.
 *  Allowed only when ALL hold — anything else answers "not found":
 *   - the website is connected to the staging database (production never is);
 *   - its own address is not the production address;
 *   - STAGING_TEST_ACCOUNT_LOGIN is exactly "on" (set only on the staging website's environment, by Paul);
 *   - the address is a synthetic @courtbook.test address. */
export function testAccountLoginAllowed(env: { supabaseUrl?: string; siteUrl?: string; flag?: string } = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, siteUrl: process.env.SITE_URL, flag: process.env.STAGING_TEST_ACCOUNT_LOGIN,
}): boolean {
  if (env.flag !== "on") return false;
  if ((env.siteUrl ?? "").replace(/\/+$/, "") === PRODUCTION_ORIGIN) return false;
  try {
    const u = new URL(env.supabaseUrl ?? "");
    return u.protocol === "https:" && u.host === STAGING_SUPABASE_HOST;
  } catch {
    return false;
  }
}

export function isTestAccountEmail(email: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{0,62}@courtbook\.test$/.test(email.trim().toLowerCase());
}
