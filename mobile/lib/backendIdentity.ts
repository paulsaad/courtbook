import { PROJECT_REF, refFromUrl, variantFromAppId, type Variant } from "./variant";

/**
 * Paul (16 Dec, closed test): every record this phone keeps for an ACCOUNT is qualified by the database it belongs to,
 * not only by the account id. Account ids are not assumed to differ between staging and live: the same id on both
 * databases still gets two separate records, and a closed-test (staging) record can never be read by the production
 * (live) app that later replaces it on the same package.
 *
 * The database is fixed in the bundle (EXPO_PUBLIC_SUPABASE_URL); lib/variant.ts already refuses a bundle whose database
 * does not fit the installed app, so the reference here is the database the app actually uses.
 */
const ENV_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? "").trim();
export function backendRefOf(url: string): string { return refFromUrl(url) ?? "none"; }
export const BACKEND_REF: string = backendRefOf(ENV_URL);

const safe = (id: string) => id.replace(/[^A-Za-z0-9._-]/g, "");
/** `<database ref>.<account id>`: the account part of every per-account storage key. */
export function scopedAccount(userId: string, ref: string = BACKEND_REF): string { return `${ref}.${safe(userId)}`; }

/**
 * Records written before this qualification (no database in the key) belong to the database the installed package has
 * always used: the staging app to staging, the live app to live. Only then may they be read (and moved under the
 * qualified key). The closed-test app (the live package on staging) never reads them: they would be live's.
 */
export function legacyRecordsAreOurs(appId: string | null | undefined, ref: string = BACKEND_REF): boolean {
  const installed: Variant | null = variantFromAppId(appId);
  if (!installed) return false;
  return PROJECT_REF[installed] === ref;
}
