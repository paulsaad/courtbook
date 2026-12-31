import { useEffect, useRef } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { conversationsKey, COUNTS_POLL_MS, useUnreadCounts } from "./activity";

/**
 * The Messages inbox and the Messages count, from the server's authoritative contract (Main, #199; ChatGPT's #281
 * review: no client-side membership reconstruction from my_agenda and its 200-row limit):
 *   - my_conversations(p_limit, p_before_at, p_before_match) (0121): every game whose chat the player can open
 *     (organiser or accepted, not hidden; a cancelled game's chat is closed, so it is not listed), newest activity
 *     first (the last visible message, else the game's creation); the next page starts after the last row's
 *     (activity_at, match_id). No total limit. Each row says whether it has unread messages. A stable order: reading a
 *     conversation never moves rows between pages.
 *   - unread_notice_counts().messages: the number of unread conversations (same membership rule, on the server).
 * Membership and read state change on other devices: the inbox is read again every 30 s and on every return while
 * shown, and at once whenever the counts change (a new message, an acceptance, a removal or a cancellation each changes
 * them). A failed refresh keeps the last good list and says so; nothing unknown is shown as read.
 */
export const PAGE_SIZE = 30;

export type ConversationRow = {
  match_id: string; sport: string; sport_name: string | null; club_name: string | null; club_slug: string | null;
  timezone: string | null; start_at: string; end_at: string | null; status: string; i_organize: boolean;
  last_message_at: string | null; activity_at: string; unread: boolean;
};
export type PageKey = { at: string; match: string } | null;

export async function fetchConversations(before: PageKey, limit = PAGE_SIZE): Promise<ConversationRow[]> {
  const { data, error } = await supabase.rpc("my_conversations", { p_limit: limit, p_before_at: before?.at ?? null, p_before_match: before?.match ?? null });
  if (error) throw error;
  const rows = (data ?? []) as ConversationRow[];
  for (const r of rows) if (typeof r?.match_id !== "string" || typeof r?.activity_at !== "string" || typeof r?.unread !== "boolean") throw new Error("my_conversations: unexpected answer");
  return rows;
}

/** The next page starts after the last row of a full page (its activity time and game); a short page is the end. */
export function nextPage(page: ConversationRow[], limit = PAGE_SIZE): PageKey | undefined {
  const last = page.at(-1);
  return page.length >= limit && last ? { at: last.activity_at, match: last.match_id } : undefined;
}

export type RefreshState = "known" | "stale";

export function useConversationList(signedIn: boolean) {
  const qc = useQueryClient();
  const q = useInfiniteQuery({
    queryKey: conversationsKey,
    enabled: signedIn,
    initialPageParam: null as PageKey,
    queryFn: ({ pageParam }) => fetchConversations(pageParam),
    getNextPageParam: (last) => nextPage(last),
    staleTime: 15_000,
    refetchInterval: COUNTS_POLL_MS,   // as the counts (Main's contract): 30 s while shown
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
