/**
 * H11 (Paul, 26 Nov): opening game A marks only game A's notices read; game B's unread notices stay unread.
 * 0121 (Paul, 6 Dec): opening a game marks its NON-chat notices only (its chat has its own read state, the conversation
 * cursor, cleared only when the chat is actually read), and marks them version-aware: the (id, rev) pairs this page
 * loaded, so a notice refreshed in place since then stays unread (mark_notices_read_v). With none, it calls nothing.
 */
export const NOTICES_READ_EVENT = "courtbook:notices-read";

type Rows = { data: { id: string; rev: number }[] | null; error: unknown };
type Client = {
  from: (t: "notifications") => { select: (c: "id, rev") => { eq: (c: string, v: string) => { eq: (c: string, v: string) => { neq: (c: "kind", v: "match_message") => { is: (c: "read_at", v: null) => PromiseLike<Rows> } } } } };
  rpc: (fn: "mark_notices_read_v", args: { p_items: { id: string; rev: number }[] }) => PromiseLike<{ data: unknown; error: unknown }>;
};

/** Marks this game's own unread non-chat notices read (as loaded); returns the ids it marked (empty on any failure). */
export async function markGameNoticesRead(supabase: Client, userId: string, matchId: string): Promise<string[]> {
  try {
    const { data, error } = await supabase.from("notifications").select("id, rev").eq("profile_id", userId).eq("match_id", matchId).neq("kind", "match_message").is("read_at", null);
    const items = error ? [] : (data ?? []).filter((r) => typeof r.id === "string" && Number.isInteger(r.rev));
    if (items.length === 0) return [];
    const res = await supabase.rpc("mark_notices_read_v", { p_items: items.map(({ id, rev }) => ({ id, rev })) });
    if (res.error) return [];
    const stale = new Set(((res.data as { stale?: string[] } | null)?.stale ?? []));
    return items.map((r) => r.id).filter((id) => !stale.has(id));
  } catch {
    return [];   // best effort, as before: a failed mark never breaks the game page; it is retried on the next visit
  }
}
