/**
 * Keeping the two indicators and the inbox current while a page stays open (review of #285, finding 3). Before, the
 * website re-read counts only after a navigation, a return to the page or a local mark. Now, in the FOREGROUND:
 *  - Realtime invalidation: a change to one of the signed-in player's own notices (0122 publishes notifications; the
 *    player's row-level security decides what reaches them) fires NOTICES_CHANGED_EVENT, and every listener re-reads
 *    the authoritative numbers (unread_notice_counts, my_conversations). The event carries no data: nothing is
 *    trusted from the push itself.
 *  - Polling fallback, always on while the page is visible: a new chat message in a conversation that is already
 *    unread writes no notice (so no Realtime event), Realtime may be off (before 0122) or disconnected. Hidden pages
 *    do not poll; returning to the page re-reads at once.
 */
export const NOTICES_CHANGED_EVENT = "matchslot:notices-changed";
export const LIVE_POLL_MS = 30_000;

type Channel = { on: (...args: unknown[]) => Channel; subscribe: (cb?: (status: string) => void) => unknown };
type Client = { channel?: (name: string) => Channel; removeChannel?: (c: Channel) => unknown };

/** Subscribes to the player's own notices; returns the unsubscribe. Never throws: no Realtime means polling only.
 *  `onChange` also runs when the channel reports SUBSCRIBED (first join and every re-join after a disconnection): what
 *  changed while it was down is read at once (0.8.0 plan §2.4 item 4). */
export function watchOwnNotices(client: Client, userId: string, onChange: () => void): () => void {
  if (typeof client.channel !== "function") return () => {};
  try {
    const ch = client.channel(`notices:${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `profile_id=eq.${userId}` }, () => onChange());
    ch.subscribe((status: string) => { if (status === "SUBSCRIBED") onChange(); });
    return () => { try { client.removeChannel?.(ch); } catch { /* already gone */ } };
  } catch {
    return () => {};
  }
}

export const pageVisible = () => typeof document === "undefined" || document.visibilityState === "visible";

/** Calls `tick` every LIVE_POLL_MS while the page is visible, and at once when it becomes visible again. */
export function pollWhileVisible(tick: () => void, ms = LIVE_POLL_MS): () => void {
  const id = setInterval(() => { if (pageVisible()) tick(); }, ms);
  const onVisible = () => { if (pageVisible()) tick(); };
  document.addEventListener("visibilitychange", onVisible);
  return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVisible); };
}
