import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";   // this spelling: the API test harness swaps it for its local service client

/**
 * 28 Dec (Paul: deleted accounts read nothing; "do not assume that checking Supabase Auth alone proves the account is
 * still active"). A route that acts for a signed-in person with the server key checks the DATABASE as well as Auth:
 * an account with a deletion record in any open state — the reversible 24 hours included (D1) — or a finished
 * deletion is not served. The same states as the database's gate (0175, not yet applied: private.blocked_status).
 *
 * "open" only when the read succeeded and found no such record; a failed read is "unknown", which callers treat as
 * not open (fail closed). Read with the server key (account_deletions is not readable by the person once blocked).
 */
export const BLOCKED_STATES = ["requested", "closing", "closed", "held", "data_removed", "done"] as const;

/** What a route answers when the account is not "open" (Aux W1, 29 Dec): a failed read is not a closed account and not an
 *  expired sign-in. account_check_failed is worth another try; nothing was done. */
export const accountRefusal = (state: "blocked" | "unknown") =>
  state === "blocked" ? { error: "account_closed", status: 403 } as const : { error: "account_check_failed", status: 503 } as const;

type Reader = { from: (t: string) => { select: (c: string) => { eq: (k: string, v: string) => { in: (k: string, v: readonly string[]) => { limit: (n: number) => PromiseLike<{ data: unknown; error: unknown }> } } } } };

export async function accountOpen(userId: string, db: Reader = createAdminClient() as unknown as Reader): Promise<"open" | "blocked" | "unknown"> {
  if (!userId) return "unknown";
  try {
    const { data, error } = await db.from("account_deletions").select("status").eq("subject_id", userId).in("status", BLOCKED_STATES).limit(1);
    if (error || !Array.isArray(data)) return "unknown";
    return data.length === 0 ? "open" : "blocked";
  } catch { return "unknown"; }
}
