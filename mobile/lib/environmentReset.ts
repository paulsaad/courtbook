import * as SecureStore from "expo-secure-store";
import { ChunkedSecureStore } from "./secureStorage";
import { PROJECT_REF, refFromUrl } from "./variant";
import { forgetDatabase } from "./accountRecords";

/**
 * WS11 (16 Dec): the same Google Play package (app.matchslot.mobile) is first a closed-test app on the STAGING database
 * and later the production app on the LIVE one. Nothing of the staging time may reach a live session.
 *
 * What already keeps the two apart, by construction:
 *  - the session: supabase-js keeps it under `sb-<project ref>-auth-token`, so the live client never reads the
 *    staging token (and the closed-test binary refuses the live database, lib/variant.ts);
 *  - per-account records (pending reservation, payments, unverified marks, welcome flag) are keyed by the account id,
 *    and staging and live accounts are different ids (two separate auth databases);
 *  - the query cache is in memory only (nothing persisted).
 *
 * What this adds (and, since the closed-test review, per-account records are ALSO keyed by database, lib/backendIdentity.ts):
 * the phone remembers which database it last used. When that changes, the previous database's session
 * token is deleted at start, before anything signs in, and the phone-level choices that belong to the previous
 * environment (the intro and Near-me answers are harmless and stay). A binary that never remembered anything (built before
 * this check) is treated the same way: every token but the current database's is removed. Best effort and idempotent: a failed deletion is
 * retried at the next start because the remembered database is only updated once the old token is gone.
 */
export const BACKEND_KEY = "matchslot.backend.v1";
export type Store = { get: (k: string) => Promise<string | null>; set: (k: string, v: string) => Promise<void>; removeChunked: (k: string) => Promise<void>; forgetDatabase: (ref: string) => Promise<boolean> };
const real: Store = { get: (k) => SecureStore.getItemAsync(k), set: (k, v) => SecureStore.setItemAsync(k, v), removeChunked: (k) => ChunkedSecureStore.removeItem(k), forgetDatabase: (ref) => forgetDatabase(ref) };

export const authKey = (ref: string) => `sb-${ref}-auth-token`;
const KNOWN = new Set<string>(Object.values(PROJECT_REF));

/** Returns what was done: "first" (nothing remembered yet), "same", "reset" (the old token removed), "failed". */
export async function settleEnvironment(url: string, s: Store = real): Promise<"first" | "same" | "reset" | "failed"> {
  const now = refFromUrl(url);
  if (!now) return "same";                              // no usable database: the connection check already blocks it
  let before: string | null = null;
  try { before = await s.get(BACKEND_KEY); } catch { return "failed"; }
  if (before === now) return "same";
  // every OTHER known database's token goes, also when nothing was remembered (a binary from before this check)
  for (const ref of KNOWN) {
    if (ref === now) continue;
    for (const k of [authKey(ref), `${authKey(ref)}-code-verifier`, `${authKey(ref)}-user`]) {   // supabase-js's three keys
      try { await s.removeChunked(k); } catch { return "failed"; }   // keep the old value: retried next start
    }
  }
  // every OTHER known database's account records (pending reservation, payment marks, unverified marks, welcome flag,
  // closing markers, unconfirmed walk-ins), found through that database's own account list
  for (const ref of KNOWN) {
    if (ref === now) continue;
    let ok = false;
    try { ok = await s.forgetDatabase(ref); } catch { ok = false; }
    if (!ok) return "failed";                                                   // retried next start
  }
  try { await s.set(BACKEND_KEY, now); } catch { return "failed"; }
  return before ? "reset" : "first";
}
