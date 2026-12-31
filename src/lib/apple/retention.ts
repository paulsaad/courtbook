import { isMissingFunction } from "@/lib/missingFunction";

/**
 * 0112 retention, independent of Apple and of the token key (review of 5779e43). Deliberately apart from the
 * revocation code (storedTokens.ts, tokenVault.ts): it loads no credential, no key and no Apple configuration, so the
 * deletion retry run can always import and run it. It runs with the service key (the retry run's serviceDeps).
 */
export type ExpireRpc = (fn: string, args: Record<string, unknown>, signal?: AbortSignal) => PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;
/**
 * Retention, independent of Apple and of the key (review of 5779e43): deletes every token whose 72 hours have passed.
 * Needs only the database (the service key). Before 0112 is applied the function does not exist: nothing to do.
 */
export async function expireTokens(db: { rpc: ExpireRpc }, alert: (event: "appleRevocationExpired", code: string) => Promise<void>, signal?: AbortSignal):
  Promise<{ ok: boolean; swept: number; present: boolean }> {
  const e = await db.rpc("apple_token_expire", {}, signal);
  if (e.error) return isMissingFunction(e.error) ? { ok: true, swept: 0, present: false } : { ok: false, swept: 0, present: true };
  const swept = typeof e.data === "number" ? e.data : 0;
  if (swept > 0) await alert("appleRevocationExpired", "sweep").catch(() => undefined);
  return { ok: true, swept, present: true };
}
