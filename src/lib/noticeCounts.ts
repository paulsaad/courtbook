/**
 * The two unread indicators (Paul, 5 Dec; the same design in the app): the Bell counts every notice except chat
 * messages, Messages counts chat message notices (one per game while unread). No count anywhere else (no Profile badge).
 *
 * Source: `unread_notice_counts()` (0119), which also delivers the reader's queued notices first. Before 0119 (the
 * function is missing) the same two numbers come from count-only reads of the player's own rows (RLS). A failed read
 * answers null: the caller keeps what it shows (a failure never looks like zero).
 */
export type NoticeCounts = { notices: number; messages: number };
type Head = { count?: number | null; error?: unknown };
type Client = {
  rpc: (fn: "unread_notice_counts") => PromiseLike<{ data: unknown; error: { code?: string } | null }>;
  from: (t: "notifications") => {
    select: (c: "*", o: { count: "exact"; head: true }) => { eq: (k: "profile_id", v: string) => { is: (k: "read_at", v: null) => { neq: (k: "kind", v: string) => PromiseLike<Head>; eq: (k: "kind", v: string) => PromiseLike<Head> } } };
  };
};
const MISSING = new Set(["PGRST202", "42883"]);
const whole = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

export async function readNoticeCounts(supabase: Client, userId: string): Promise<NoticeCounts | null> {
  try {
    const r = await supabase.rpc("unread_notice_counts");
    if (!r.error) {
      const row = (Array.isArray(r.data) ? r.data[0] : r.data) as Record<string, unknown> | null | undefined;
      return row && whole(row.notices) && whole(row.messages) ? { notices: row.notices, messages: row.messages } : null;
    }
    if (!r.error.code || !MISSING.has(r.error.code)) return null;
    const unread = () => supabase.from("notifications").select("*", { count: "exact", head: true }).eq("profile_id", userId).is("read_at", null);
    const [n, m] = await Promise.all([unread().neq("kind", "match_message"), unread().eq("kind", "match_message")]);
    return whole(n?.count) && whole(m?.count) && !n.error && !m.error ? { notices: n.count, messages: m.count } : null;
  } catch {
    return null;
  }
}

export const countLabel = (n: number) => (n > 99 ? "99+" : String(n));
