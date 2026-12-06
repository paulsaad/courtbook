/**
 * 0121 chat read state (docs/notifications/CONTRACT.md "Conversations and read state"). The thread comes with sequence
 * numbers (conversation_messages: the newest 200, in order); the reader marks the conversation read up to the highest
 * number it actually SHOWED (mark_conversation_read), never "everything": a message that arrives meanwhile has a higher
 * number and stays unread. Before 0121 (function missing) the thread comes from match_messages_list, without numbers,
 * and nothing is marked here (the legacy chat notice keeps its old behaviour).
 */
export type ThreadRow = { id: string; seq?: number; profile_id: string; name: string | null; body: string; created_at: string; deleted?: boolean; blocked?: boolean };
type Answer = { data: unknown; error: { code?: string; message?: string } | null };
type Client = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<Answer> };
const MISSING = new Set(["PGRST202", "42883"]);
export const THREAD_LIMIT = 200;

/** The server's explicit refusal (0121, review of #288): not, or no longer, allowed to read this conversation (never a
 *  member, left, removed, hid it, or the game was cancelled). Distinct from a failure: nothing to retry. */
export const NO_ACCESS = /\bno_access\b/;

export async function loadThread(client: Client, matchId: string): Promise<{ rows: ThreadRow[] | null; numbered: boolean; noAccess?: boolean }> {
  const r = await client.rpc("conversation_messages", { p_match: matchId, p_after_seq: null, p_before_seq: null, p_limit: THREAD_LIMIT });
  if (!r.error) return { rows: Array.isArray(r.data) ? (r.data as ThreadRow[]) : null, numbered: true };
  if (NO_ACCESS.test(r.error.message ?? "")) return { rows: [], numbered: true, noAccess: true };
  if (!r.error.code || !MISSING.has(r.error.code)) return { rows: null, numbered: false };
  const old = await client.rpc("match_messages_list", { p_match: matchId, p_after: null });
  return { rows: old.error || !Array.isArray(old.data) ? null : (old.data as ThreadRow[]), numbered: false };
}

/** The highest sequence number among rows actually shown; 0 when none carries one. */
export const shownUpTo = (rows: ThreadRow[]) => rows.reduce((m, r) => (typeof r.seq === "number" && r.seq > m ? r.seq : m), 0);

/** Marks the conversation read up to `upto`. ok=false on any failure (nothing changed on the server; retry later). */
export async function markThreadRead(client: Client, matchId: string, upto: number): Promise<{ ok: boolean; unread?: boolean; noAccess?: boolean }> {
  if (!(upto > 0)) return { ok: false };
  try {
    const r = await client.rpc("mark_conversation_read", { p_match: matchId, p_upto_seq: upto });
    // 'busy' (a removal or cancellation is committing right now) and every failure: retry later; no_access: stop
    if (r.error) return { ok: false, noAccess: NO_ACCESS.test(r.error.message ?? "") };
    const row = (Array.isArray(r.data) ? r.data[0] : r.data) as { unread?: unknown } | null;
    return { ok: true, unread: row?.unread === true };
  } catch {
    return { ok: false };
  }
}
