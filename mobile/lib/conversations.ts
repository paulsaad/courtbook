import { useEffect, useRef } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { conversationsKey, useUnreadCounts } from "./activity";

/**
 * The Messages inbox and the Messages count, from the server's authoritative contract (Main, #199; ChatGPT's #281
 * review: no client-side membership reconstruction from my_agenda and its 200-row limit):
 *   - my_conversations(p_cursor, p_limit): every game whose chat the player can open (organiser or accepted, not
 *     hidden; cancelled games included), unread first, then the latest activity; keyset pages of PAGE_SIZE, no total
 *     limit. Each row says whether it has unread messages.
 *   - unread_notice_counts().messages: the Messages number (same membership rule, on the server).
 * Membership and read state change on other devices: the inbox is read again every 60 s and on every return while
 * shown, and at once whenever the counts change (a new message, an acceptance, a removal or a cancellation each changes
 * them). A failed refresh keeps the last good list and says so; nothing unknown is shown as read.
 */
export const PAGE_SIZE = 30;

export type ConversationRow = {
  match_id: string; sport: string; sport_name: string | null; start_at: string; end_at: string | null;
  club_name: string | null; timezone: string | null; status: string; role: string | null;
  last_message_at: string | null; unread: boolean; cursor: unknown;
};

export async function fetchConversations(cursor: unknown, limit = PAGE_SIZE): Promise<ConversationRow[]> {
  const { data, error } = await supabase.rpc("my_conversations", { p_cursor: cursor ?? null, p_limit: limit });
  if (error) throw error;
  return (data ?? []) as ConversationRow[];
}

/** The next page starts after the last row of a full page; a short page is the end. */
export function nextCursor(page: ConversationRow[], limit = PAGE_SIZE): unknown {
  return page.length >= limit ? page[page.length - 1].cursor ?? undefined : undefined;
}

export type RefreshState = "known" | "stale";

export function useConversationList(signedIn: boolean) {
  const qc = useQueryClient();
  const q = useInfiniteQuery({
    queryKey: conversationsKey,
    enabled: signedIn,
    initialPageParam: null as unknown,
    queryFn: ({ pageParam }) => fetchConversations(pageParam),
    getNextPageParam: (last) => nextCursor(last),
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: "always",
  });
  // someone wrote, accepted, removed or cancelled elsewhere: the counts change first, then the list is read again
  const counts = useUnreadCounts({ signedIn }).data;
  const signal = counts ? `${counts.notices}|${counts.messages}` : null;
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!signedIn) { last.current = null; return; }
    if (signal === null) return;
    if (last.current !== null && last.current !== signal) void qc.invalidateQueries({ queryKey: conversationsKey });
    last.current = signal;
  }, [signal, signedIn, qc]);
  // the same game can appear twice only if it moved between pages during a read: keep its first (newest) row
  const rows: ConversationRow[] = [];
  const seen = new Set<string>();
  for (const page of q.data?.pages ?? []) for (const r of page) if (!seen.has(r.match_id)) { seen.add(r.match_id); rows.push(r); }
  const refresh: RefreshState = q.isError && q.data ? "stale" : "known";
  return { q, rows, refresh };
}
