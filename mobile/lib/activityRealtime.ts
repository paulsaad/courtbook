import { useEffect } from "react";
import { AppState } from "react-native";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { useSession } from "./session";
import { activityKey, conversationsKey } from "./activity";
import { chatKey } from "./chat";
import { gameKeys } from "./games";

/**
 * Timely Activity (5 Dec review: a 60 s poll is slow for new messages and join requests).
 *
 * Not a second notification system: the `notifications` table stays the one source, read as before (lib/activity.ts).
 * This only tells the app WHEN to read it again: a Supabase Realtime subscription to the signed-in player's own rows
 * (the table's RLS, "notifications: own read", decides what each subscriber may receive). On a new or refreshed notice,
 * Activity, the bell's count and the game and chat it names are marked stale and read again through the usual queries;
 * a notice marked read on any device refreshes Activity and the count (read state is the server's, the same everywhere).
 *
 * - One channel, only while the app is in the foreground and someone is signed in; closed in the background and on
 *   sign-out or an account switch (no battery use in the background).
 * - Bursts are folded into one read (DEBOUNCE_MS); a change for an account that is no longer signed in does nothing.
 * - The 60 s poll, screen focus and foreground reads stay as the fallback: if Realtime is unavailable, nothing changes.
 * - Inert until the database publishes the table for Realtime (`alter publication supabase_realtime add table
 *   notifications`, Main's migration, separately approved): until then the channel receives nothing.
 */
export const DEBOUNCE_MS = 400;

type Change = { eventType?: string; new?: { match_id?: string | null; kind?: string; read_at?: string | null } | null };
type Channel = { on: (...a: unknown[]) => Channel; subscribe: (cb?: (status: string) => void) => Channel };
export type RealtimeDeps = {
  channel: (name: string) => Channel;
  remove: (ch: Channel) => void;
  appState: { current: () => string; listen: (fn: (s: string) => void) => { remove: () => void } };
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (t: unknown) => void;
};

const liveDeps = (): RealtimeDeps => ({
  channel: (name) => supabase.channel(name) as unknown as Channel,
  remove: (ch) => { void supabase.removeChannel(ch as never); },
  appState: { current: () => AppState.currentState ?? "unknown", listen: (fn) => AppState.addEventListener("change", fn) },
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
});

/** Starts the subscription for one account; returns the stop function. Exported for tests. */
export function watchActivity(userId: string, qc: QueryClient, d: RealtimeDeps = liveDeps()): () => void {
  let ch: Channel | null = null;
  let timer: unknown = null;
  let alive = true;
  const games = new Set<string>();
  const chats = new Set<string>();
  const flush = () => {
    timer = null;
    if (!alive) return;                                   // stopped (background, sign-out, another account): nothing
    void qc.invalidateQueries({ queryKey: activityKey });        // the list and both counts (same prefix)
    void qc.invalidateQueries({ queryKey: conversationsKey });   // the inbox (Main's contract: re-read on a change)
    for (const g of games) { void qc.invalidateQueries({ queryKey: gameKeys.detail(g) }); }
    for (const c of chats) { void qc.invalidateQueries({ queryKey: chatKey(c) }); }
    games.clear(); chats.clear();
  };
  const changed = (p: Change) => {
    if (!alive) return;
    // A new notice, or one the server refreshed (still unread: e.g. a booking changed again), may change the game and
    // chat it names. A notice marked read (here or on another device) changes only Activity and the bell's count.
    const m = p?.new?.match_id;
    const fresh = p?.eventType !== "UPDATE" || p?.new?.read_at == null;
    if (m && fresh) { games.add(m); if (p.new?.kind === "match_message") chats.add(m); }
    if (timer === null) timer = d.setTimer(flush, DEBOUNCE_MS);
  };
  const start = () => {
    if (ch || !alive) return;
    ch = d.channel(`activity:${userId}`)
      // INSERT: a new notice. UPDATE: read on any device (read_at), or refreshed by the server. Players cannot delete.
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `profile_id=eq.${userId}` }, changed)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications", filter: `profile_id=eq.${userId}` }, changed)
      .subscribe();
  };
  const pause = () => {
    if (timer !== null) { d.clearTimer(timer); timer = null; }
    games.clear(); chats.clear();
    if (ch) { d.remove(ch); ch = null; }
  };
  if (d.appState.current() === "active") start();
  const sub = d.appState.listen((s) => (s === "active" ? start() : pause()));
  return () => { alive = false; sub.remove(); pause(); };
}

/** Mounted once at the root (app/_layout.tsx). */
export function ActivityRealtime(): null {
  const session = useSession();
  const userId = session.status === "signed-in" ? session.session.user.id : null;
  const qc = useQueryClient();
  useEffect(() => {
    if (!userId || typeof (supabase as { channel?: unknown }).channel !== "function") return;
    return watchActivity(userId, qc);
  }, [userId, qc]);
  return null;
}
