import { useEffect } from "react";
import { AppState } from "react-native";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { useSession } from "./session";
import { activityKey, conversationsKey, refreshCounts } from "./activity";
import { chatKey } from "./chat";
import { gameKeys } from "./games";
import { connectivity } from "./connectivityLive";
import { readLog } from "./readLog";
import { setCountReadListener } from "./realtimeSignals";

/**
 * Timely Activity (5 Dec review: a 60 s poll is slow for new messages and join requests).
 *
 * Not a second notification system: the `notifications` table stays the one source, read as before (lib/activity.ts).
 * This only tells the app WHEN to read it again: a Supabase Realtime subscription to the signed-in player's own rows
 * (RLS, "notifications: own read", decides what each subscriber may receive). On a new or refreshed notice, Activity,
 * both counts and the game and chat it names are read again through the usual queries; a notice marked read on any
 * device refreshes Activity and the counts.
 *
 * 0.8.0 (plan §2.1 T3, §2.3 R3; Bell reliability):
 *  - **At most one channel per signed-in account**, only in the foreground. Each start has its own topic suffix, and an
 *    old channel is removed (and its late status callbacks ignored) before a new one is created.
 *  - **Catch-up on SUBSCRIBED:** Postgres changes are not replayed, so a notice written between the last count read and
 *    the join would be missed. Every SUBSCRIBED reads both counts (folded), Activity and the inbox once.
 *  - **Bounded re-join:** on CHANNEL_ERROR, TIMED_OUT or CLOSED while in the foreground, ONE sequence of re-joins after
 *    1, 2, 5, 10 and 30 s (five attempts, about 48 s), then it STOPS. No indefinite loop.
 *  - **Restart triggers** start a fresh sequence only when none is running: the app returning to the front; the
 *    connectivity display returning online; a sign-in or account switch (a new watcher); and a count read that
 *    SUCCEEDS AFTER A FAILED ONE (the server became reachable again) while the channel has given up.
 *  - **Paul, 6 Dec: routine successful count reads must never recreate an endless reconnect cycle.** So a successful
 *    poll restarts nothing by itself: only the failed → succeeded transition counts, at most once per given-up period
 *    and at most COUNT_RESTARTS_PER_FOREGROUND times per foreground period. A channel that keeps failing while every
 *    poll succeeds gets exactly one sequence per real trigger, and the 30 s count poll keeps the Bell and Messages right.
 *  - Nothing runs in the background, after sign-out or for another account.
 */
export const DEBOUNCE_MS = 400;
export const REJOIN_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 30_000] as const;
export const COUNT_RESTARTS_PER_FOREGROUND = 3;
/**
 * Overnight review §8 (soak: the display returning online every minute restarted a full sequence each time, 361
 * channels in an hour). Restarts that the person did not cause (the display back online, a count read recovering)
 * share one budget per foreground period, AUTO_RESTARTS_PER_FOREGROUND, and the counts keep refreshing every 30 s
 * meanwhile. Returning to the app (or signing in) is the person's own action and always starts a fresh period.
 */
export const AUTO_RESTARTS_PER_FOREGROUND = 3;
/**
 * Overnight review §8 (reproduced: 1,801 channels in a simulated hour). A SUBSCRIBED that fails again at once used to
 * reset the retry budget, so a channel that kept joining and dropping retried every ~2 s forever. The budget is now
 * reset only after the channel has stayed joined for STABLE_MS; a shorter join counts as an attempt of the same
 * sequence, which still ends after five.
 */
export const STABLE_MS = 60_000;

type Change = { eventType?: string; new?: { match_id?: string | null; kind?: string; read_at?: string | null } | null };
type Channel = { on: (...a: unknown[]) => Channel; subscribe: (cb?: (status: string) => void) => Channel };
export type RealtimeDeps = {
  channel: (name: string) => Channel;
  remove: (ch: Channel) => void;
  appState: { current: () => string; listen: (fn: (s: string) => void) => { remove: () => void } };
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (t: unknown) => void;
  /** the connectivity DISPLAY (not the strict signal): true when it returns online */
  onShownOnline?: (fn: () => void) => () => void;
  now?: () => number;
};

const liveDeps = (): RealtimeDeps => ({
  channel: (name) => supabase.channel(name) as unknown as Channel,
  remove: (ch) => { void supabase.removeChannel(ch as never); },
  appState: { current: () => AppState.currentState ?? "unknown", listen: (fn) => AppState.addEventListener("change", fn) },
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
  onShownOnline: (fn) => connectivity.subscribeShown((online) => { if (online) fn(); }),
});

/** Where the channel is: joining or joined (a sequence is running), waiting for a re-join, gave up, or idle (background). */
export type LinkPhase = "idle" | "joining" | "joined" | "waiting" | "gave-up";
const FAILED = new Set(["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"]);

export type ActivityWatch = (() => void) & { phase: () => LinkPhase };

/** Starts the subscription for one account; returns the stop function (with `phase` for tests). */
export function watchActivity(userId: string, qc: QueryClient, d: RealtimeDeps = liveDeps()): ActivityWatch {
  let ch: Channel | null = null;
  let debounce: unknown = null;
  let rejoin: unknown = null;
  let alive = true;
  let active = false;
  let phase: LinkPhase = "idle";
  let attempt = 0;               // re-joins used in the current sequence
  let topic = 0;                 // unique suffix per channel
  let lastCountFailed = false;   // the last count read failed (the server may have been unreachable)
  let countRestartUsed = false;  // a count-recovered restart was already used in this given-up period
  let countRestarts = 0;         // count-recovered restarts in this foreground period
  let autoRestarts = 0;          // restarts not caused by the person (online, count-recovered) in this foreground period
  let joinedAt: number | null = null;   // when the current channel reported SUBSCRIBED
  const now = d.now ?? (() => Date.now());
  const games = new Set<string>();
  const chats = new Set<string>();

  const flush = () => {
    debounce = null;
    if (!alive) return;                                   // stopped (background, sign-out, another account): nothing
    refreshCounts(qc);                                    // both counts, folded (one read in flight, one follow-up)
    void qc.invalidateQueries({ queryKey: activityKey }, { cancelRefetch: false });
    void qc.invalidateQueries({ queryKey: conversationsKey }, { cancelRefetch: false });
    for (const g of games) { void qc.invalidateQueries({ queryKey: gameKeys.detail(g) }); }
    for (const c of chats) { void qc.invalidateQueries({ queryKey: chatKey(c) }); }
    games.clear(); chats.clear();
  };
  const changed = (p: Change) => {
    if (!alive) return;
    // A new notice, or one the server refreshed (still unread: e.g. a booking changed again), may change the game and
    // chat it names. A notice marked read (here or on another device) changes only Activity and the counts.
    const m = p?.new?.match_id;
    const fresh = p?.eventType !== "UPDATE" || p?.new?.read_at == null;
    if (m && fresh) { games.add(m); if (p.new?.kind === "match_message") chats.add(m); }
    if (debounce === null) debounce = d.setTimer(flush, DEBOUNCE_MS);
  };

  const close = () => {
    if (rejoin !== null) { d.clearTimer(rejoin); rejoin = null; }
    if (ch) { const old = ch; ch = null; d.remove(old); }   // ch cleared first: the old channel's late statuses are ignored
  };

  const join = () => {
    rejoin = null;
    if (!alive || !active || ch) return;
    phase = "joining";
    readLog.add({ ev: "realtime", status: "joining" });
    const mine = d.channel(`activity:${userId}:${++topic}`)
      // INSERT: a new notice. UPDATE: read on any device (read_at), or refreshed by the server.
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `profile_id=eq.${userId}` }, changed)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications", filter: `profile_id=eq.${userId}` }, changed);
    ch = mine;
    mine.subscribe((status: string) => status && onStatus(mine, status));
  };

  const onStatus = (from: Channel, status: string) => {
    if (!alive || !active || from !== ch) return;          // a removed or replaced channel: ignored
    if (status === "SUBSCRIBED") {
      phase = "joined";
      joinedAt = now();                                    // the budget resets only once this join proves stable
      readLog.add({ ev: "realtime", status: "SUBSCRIBED" });
      // catch-up: nothing written before the join is replayed, so read once now (folded with any other trigger)
      if (debounce === null) debounce = d.setTimer(flush, 0);
      return;
    }
    if (!FAILED.has(status)) return;
    readLog.add({ ev: "realtime", status: status as "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED" });
    if (joinedAt !== null && now() - joinedAt >= STABLE_MS) attempt = 0;   // a stable join: a fresh sequence
    joinedAt = null;
    close();
    if (attempt >= REJOIN_DELAYS_MS.length) {
      phase = "gave-up";
      countRestartUsed = false;                            // one count-recovered restart allowed per given-up period
      readLog.add({ ev: "realtime-gave-up" });
      return;
    }
    const delay = REJOIN_DELAYS_MS[attempt++];
    phase = "waiting";
    readLog.add({ ev: "realtime-retry", attempt, delayS: delay / 1000 });
    rejoin = d.setTimer(join, delay);
  };

  /** A fresh sequence, unless one is running (joining, joined or waiting for a re-join). */
  const restart = (reason: "foreground" | "online" | "sign-in" | "count-recovered") => {
    if (!alive || !active) return false;
    if (phase === "joining" || phase === "joined" || phase === "waiting") return false;
    attempt = 0;
    joinedAt = null;
    readLog.add({ ev: "realtime-restart", reason });
    join();
    return true;
  };

  const foreground = () => {
    if (active) return;
    active = true;
    countRestarts = 0;
    autoRestarts = 0;
    phase = "idle";
    restart("foreground");
  };
  const background = () => {
    active = false;
    if (debounce !== null) { d.clearTimer(debounce); debounce = null; }
    games.clear(); chats.clear();
    close();
    phase = "idle";
  };

  // count reads (lib/activity.ts) report here; only a failed → succeeded transition can restart, and only when given up
  const countRead = (ok: boolean) => {
    if (!alive) return;
    if (!ok) { lastCountFailed = true; return; }
    const recovered = lastCountFailed;
    lastCountFailed = false;
    if (!recovered || phase !== "gave-up" || countRestartUsed || countRestarts >= COUNT_RESTARTS_PER_FOREGROUND) return;
    if (autoRestarts >= AUTO_RESTARTS_PER_FOREGROUND) return;
    countRestartUsed = true;
    countRestarts++;
    if (restart("count-recovered")) autoRestarts++;
  };

  const unlistenCounts = setCountReadListener(countRead);
  const unlistenOnline = d.onShownOnline?.(() => {
    if (autoRestarts >= AUTO_RESTARTS_PER_FOREGROUND) return;
    if (restart("online")) autoRestarts++;
  }) ?? (() => {});
  const sub = d.appState.listen((s) => (s === "active" ? foreground() : background()));
  if (d.appState.current() === "active") {
    active = true;
    attempt = 0;
    readLog.add({ ev: "realtime-restart", reason: "sign-in" });
    join();
  }

  const stop = (() => {
    alive = false;
    sub.remove();
    unlistenOnline();
    unlistenCounts();
    background();
  }) as ActivityWatch;
  stop.phase = () => phase;
  return stop;
}

/** Mounted once at the root (app/_layout.tsx). A sign-in or account switch stops the old watcher before the new one starts. */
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
