import { useEffect, useRef } from "react";
import { useQueries, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { agendaKey, useAgenda, type AgendaRow } from "./bookings";
import { chatGames, useUnreadChatGames, useUnreadCount } from "./activity";
import { fetchGameDetail, GameDetailUnavailable, gameKeys } from "./games";
import type { GameDetail } from "./gameTypes";

/**
 * The game conversations this player can open, and how many have unread messages (Home's Messages icon and the
 * Messages inbox). Review 5 Dec (#281):
 *   - membership is read again when it can have changed: every 60 s and on return while shown (useAgenda live), and at
 *     once whenever the unread notices change (an acceptance, a removal or a cancellation each sends the player a
 *     notice; a new conversation sends a chat notice), so another device's change shows without a restart;
 *   - my_agenda (0042) returns the newest 200 bookings and games together. Below 200 rows its answer is complete: a game
 *     missing from it is not one the player can chat in (removed, declined, hidden). At 200 rows an older game may be
 *     cut off, so an unread conversation missing from it is checked with the game's own read (match_detail: organiser
 *     or accepted, not hidden) instead of being dropped (at most 20);
 *   - unknown is never zero: `count` is null until the unread notices, the agenda and any such check have answered.
 */
export const AGENDA_LIMIT = 200;
export const VERIFY_MAX = 20;

export type UnreadState = "known" | "loading" | "failed" | "stale";
export type ConversationsState = {
  agenda: UseQueryResult<AgendaRow[]>;
  unread: UseQueryResult<string[]>;
  /** unread conversations; null = not known (shown as no number, never as a confirmed zero) */
  count: number | null;
  /** known: the latest read succeeded; stale: the last good state is kept, the latest read failed; failed: none yet */
  unreadState: UnreadState;
  /** unread ids to show as unread (undefined while unknown) */
  unreadIds: string[] | undefined;
  /** conversations beyond my_agenda's 200 rows, confirmed by a read of the game */
  extra: GameDetail[];
};

export function canChat(d: GameDetail | null | undefined): d is GameDetail {
  return !!d && !d.hidden && (d.i_organize || d.my_status === "accepted");
}

export function unreadStateOf(q: { data: unknown; isError: boolean }): UnreadState {
  if (q.data === undefined) return q.isError ? "failed" : "loading";
  return q.isError ? "stale" : "known";
}

export function useConversations(signedIn: boolean): ConversationsState {
  const qc = useQueryClient();
  const agenda = useAgenda(signedIn, { live: true });
  const unread = useUnreadChatGames({ signedIn });
  const bell = useUnreadCount({ signedIn }).data;
  const ids = unread.data;
  const open = chatGames(agenda.data);
  const full = (agenda.data?.length ?? 0) >= AGENDA_LIMIT;
  const missing = full && ids ? ids.filter((m) => !open.has(m)).slice(0, VERIFY_MAX) : [];
  const checks = useQueries({
    queries: missing.map((id) => ({ queryKey: gameKeys.detail(id), enabled: signedIn, staleTime: 30_000, queryFn: () => fetchGameDetail(id) })),
  });

  // someone accepted, removed or cancelled on another device: the notices change first, then the agenda is read again
  const signal = `${ids?.join(",") ?? "?"}|${bell ?? "?"}`;
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!signedIn) { last.current = null; return; }
    if (last.current !== null && last.current !== signal) void qc.invalidateQueries({ queryKey: agendaKey });
    last.current = signal;
  }, [signal, signedIn, qc]);

  const extra = checks.map((c) => c.data).filter(canChat);
  let count: number | null = null;
  if (ids && agenda.data) {
    // pending, or failed without an answer (the game's read not being available at all is an answer: not a chat)
    const unresolved = checks.some((c) => c.data === undefined && !(c.error instanceof GameDetailUnavailable));
    count = unresolved ? null : ids.filter((m) => open.has(m)).length + extra.length;
  }
  return { agenda, unread, count, unreadState: unreadStateOf(unread), unreadIds: ids, extra };
}
