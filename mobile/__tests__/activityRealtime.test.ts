/**
 * Timely Activity (5 Dec): a Realtime subscription to the player's own notification rows only tells the app when to
 * read Activity again. Foreground only, one channel per account, bursts folded into one read, nothing after a stop.
 */
jest.mock("../lib/supabase", () => ({ supabase: {} }));
jest.mock("../lib/connectivityLive", () => ({ connectivity: { subscribeShown: () => () => {} } }));
import { QueryClient } from "@tanstack/react-query";
import { COUNT_RESTARTS_PER_FOREGROUND, DEBOUNCE_MS, REJOIN_DELAYS_MS, STABLE_MS, watchActivity, type RealtimeDeps } from "../lib/activityRealtime";
import { reportCountRead } from "../lib/realtimeSignals";
import { readLog } from "../lib/readLog";

function harness(state = "active") {
  type Ch = { name: string; filter?: unknown; filters: unknown[]; cb?: (p: unknown) => void; status?: (s: string) => void; removed: boolean; api: unknown };
  const channels: Ch[] = [];
  const timers: { fn: () => void; id: number; ms: number }[] = [];
  let id = 0;
  let listener: (s: string) => void = () => {};
  let online: () => void = () => {};
  const clock = { t: 0 };
  const d: RealtimeDeps = {
    channel: (name) => {
      const c = { name, removed: false, filters: [] } as unknown as Ch;
      channels.push(c);
      const api = { on: (_t: unknown, f: unknown, cb: (p: unknown) => void) => { c.filter ??= f; c.filters.push(f); c.cb = cb; return api; }, subscribe: (st?: (s: string) => void) => { c.status = st; return api; } };
      c.api = api;
      return api as never;
    },
    remove: (ch) => { const c = channels.find((x) => x.api === ch); if (c) c.removed = true; },
    appState: { current: () => state, listen: (fn) => { listener = fn; return { remove: () => { listener = () => {}; } }; } },
    setTimer: (fn, ms) => { const t = { fn, id: ++id, ms }; timers.push(t); return t.id; },
    clearTimer: (t) => { const i = timers.findIndex((x) => x.id === t); if (i >= 0) timers.splice(i, 1); },
    onShownOnline: (fn) => { online = fn; return () => { online = () => {}; }; },
    now: () => clock.t,
  };
  const fire = () => { const due = timers.splice(0); due.forEach((t) => t.fn()); };
  const qc = new QueryClient();
  const inv = jest.spyOn(qc, "invalidateQueries").mockResolvedValue();
  const open = () => channels.filter((c) => !c.removed);
  /** the newest open channel reports a status */
  const status = (st: string) => { const o = open(); o[o.length - 1].status!(st); };
  return { d, channels, fire, qc, inv, setState: (s: string) => listener(s), timers, open, status, goOnline: () => online(), clock };
}

it("subscribes to the player's own rows only, in the foreground", () => {
  const h = harness();
  watchActivity("amira", h.qc, h.d);
  expect(h.channels).toHaveLength(1);
  expect(h.channels[0].filters).toEqual([
    { event: "INSERT", schema: "public", table: "notifications", filter: "profile_id=eq.amira" },
    { event: "UPDATE", schema: "public", table: "notifications", filter: "profile_id=eq.amira" },
  ]);
});

it("a burst of new notices is one read of Activity, plus the games and chats they name", () => {
  const h = harness();
  watchActivity("amira", h.qc, h.d);
  h.channels[0].cb!({ new: { match_id: "m1", kind: "match_message" } });
  h.channels[0].cb!({ new: { match_id: "m1", kind: "match_message" } });
  h.channels[0].cb!({ new: { match_id: "m2", kind: "join_request" } });
  expect(h.inv).not.toHaveBeenCalled();
  expect(h.timers).toHaveLength(1);                         // one pending read, whatever the burst
  h.fire();
  const keys = h.inv.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey));
  expect(keys.filter((k) => k === '["activity"]')).toHaveLength(1);
  expect(keys.filter((k) => k === '["activity","unread"]')).toHaveLength(1);
  expect(keys).toEqual(expect.arrayContaining(['["game","m1"]', '["game","m2"]', '["chat","m1"]']));
  expect(keys).not.toContain('["chat","m2"]');
  expect(DEBOUNCE_MS).toBeLessThanOrEqual(1000);
});

it("background closes the channel and drops a pending read; foreground opens one again", () => {
  const h = harness();
  watchActivity("amira", h.qc, h.d);
  h.channels[0].cb!({ new: { match_id: "m1", kind: "join_request" } });
  h.setState("background");
  expect(h.channels[0].removed).toBe(true);
  expect(h.timers).toHaveLength(0);
  h.setState("active");
  expect(h.channels).toHaveLength(2);
  expect(h.channels[1].removed).toBe(false);
});

it("started in the background: no channel until the app is active", () => {
  const h = harness("background");
  watchActivity("amira", h.qc, h.d);
  expect(h.channels).toHaveLength(0);
});

it("stopped (sign-out or another account): the channel closes, and a late event or timer does nothing", () => {
  const h = harness();
  const stop = watchActivity("amira", h.qc, h.d);
  const cb = h.channels[0].cb!;
  cb({ new: { match_id: "m1", kind: "join_request" } });
  const pending = [...h.timers];
  stop();
  expect(h.channels[0].removed).toBe(true);
  cb({ new: { match_id: "m9", kind: "join_request" } });   // an event already on its way
  pending.forEach((t) => t.fn());                            // a timer that fired anyway
  expect(h.inv).not.toHaveBeenCalled();
  h.setState("active");
  expect(h.channels).toHaveLength(1);                        // the stopped watcher never opens another
});

// 5 Dec review: read state is the server's: a notice read on another device (UPDATE, read_at set) refreshes Activity and
// the bell's count only; a refreshed unread notice (UPDATE, read_at null) also refreshes the game it names.
it("UPDATE marked read elsewhere: Activity, counts and the inbox only; UPDATE refreshed unread: also the game", () => {
  const h = harness();
  watchActivity("amira", h.qc, h.d);
  h.channels[0].cb!({ eventType: "UPDATE", new: { match_id: "m1", kind: "match_message", read_at: "2026-12-05T10:00:00Z" } });
  h.fire();
  let keys = h.inv.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey));
  expect(keys).toEqual(['["activity","unread"]', '["activity"]', '["conversations"]']);   // Main's contract: re-read counts and the inbox
  h.inv.mockClear();
  h.channels[0].cb!({ eventType: "UPDATE", new: { match_id: "m2", kind: "booking_moved", read_at: null } });
  h.fire();
  keys = h.inv.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey));
  expect(keys).toEqual(['["activity","unread"]', '["activity"]', '["conversations"]', '["game","m2"]']);
});

// ---------------------------------------------------------------------------------------------------------------------
// 0.8.0 (plan §2.1 T3, §2.3 R3): catch-up on SUBSCRIBED, one bounded re-join sequence, restart triggers, and Paul's rule
// of 6 Dec: routine successful count reads never recreate an endless reconnect cycle.

/** Runs pending re-join timers (not the read debounce), returning their delays. */
const runRejoins = (h: ReturnType<typeof harness>) => {
  const due = h.timers.filter((t) => t.ms >= 1000);
  due.forEach((t) => { h.timers.splice(h.timers.indexOf(t), 1); t.fn(); });
  return due.map((t) => t.ms);
};
/** A channel that fails every join: returns the delays used until it gives up. */
const failUntilGivenUp = (h: ReturnType<typeof harness>) => {
  const delays: number[] = [];
  for (let i = 0; i < 20; i++) {
    if (!h.open().length) break;
    h.status("CHANNEL_ERROR");
    const ran = runRejoins(h);
    if (!ran.length) break;
    delays.push(...ran);
  }
  return delays;
};

beforeEach(() => readLog.clear());

it("SUBSCRIBED reads both counts, Activity and the inbox once (nothing written before the join is replayed)", () => {
  const h = harness();
  watchActivity("amira", h.qc, h.d);
  h.status("SUBSCRIBED");
  h.fire();
  const keys = h.inv.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey));
  expect(keys).toEqual(['["activity","unread"]', '["activity"]', '["conversations"]']);
});

it("a failing channel: ONE sequence of re-joins after 1, 2, 5, 10, 30 s, then it stops (no indefinite loop)", () => {
  const h = harness();
  const w = watchActivity("amira", h.qc, h.d);
  expect(failUntilGivenUp(h)).toEqual([...REJOIN_DELAYS_MS]);
  expect(REJOIN_DELAYS_MS).toEqual([1000, 2000, 5000, 10000, 30000]);
  expect(w.phase()).toBe("gave-up");
  expect(h.channels).toHaveLength(6);                 // the first join plus five re-joins
  expect(h.open()).toHaveLength(0);
  expect(h.timers).toHaveLength(0);                   // nothing left scheduled
  expect(readLog.entries().filter((e) => e.ev === "realtime-gave-up")).toHaveLength(1);
});

it("never more than one channel: a re-join removes the failed one first, and its late statuses are ignored", () => {
  const h = harness();
  watchActivity("amira", h.qc, h.d);
  const first = h.channels[0];
  h.status("TIMED_OUT");
  runRejoins(h);
  expect(first.removed).toBe(true);
  expect(h.open()).toHaveLength(1);
  first.status!("CHANNEL_ERROR");                    // a late status from the removed channel
  expect(h.open()).toHaveLength(1);
  expect(h.timers).toHaveLength(0);
  expect(new Set(h.channels.map((c) => c.name)).size).toBe(h.channels.length);   // unique topic per start
});

it("a STABLE join (≥ 60 s) resets the sequence: the next failure starts again at 1 s", () => {
  const h = harness();
  watchActivity("amira", h.qc, h.d);
  h.status("CHANNEL_ERROR"); runRejoins(h);
  h.status("CHANNEL_ERROR"); runRejoins(h);
  h.status("SUBSCRIBED"); h.fire();
  h.clock.t += STABLE_MS;
  h.status("CLOSED");
  expect(h.timers.map((t) => t.ms)).toEqual([1000]);
});

it("overnight review §8: a join that fails again at once does NOT reset the budget (before: retried every ~2 s forever)", () => {
  const h = harness();
  const w = watchActivity("amira", h.qc, h.d);
  for (let i = 0; i < 50; i++) {
    if (!h.open().length) break;
    h.status("SUBSCRIBED"); h.fire(); h.clock.t += 500;
    h.status("CHANNEL_ERROR");
    const r = h.timers.filter((t) => t.ms >= 1000); h.timers.splice(0); h.clock.t += r[0]?.ms ?? 0; r.forEach((t) => t.fn());
  }
  expect(h.channels).toHaveLength(6);                  // the first join and five re-joins, then it stops
  expect(w.phase()).toBe("gave-up");
});

it("Paul's rule: a channel that keeps failing for 10 minutes while every 30 s poll SUCCEEDS gets exactly one sequence", () => {
  const h = harness();
  const w = watchActivity("amira", h.qc, h.d);
  failUntilGivenUp(h);
  const made = h.channels.length;
  for (let i = 0; i < 20; i++) reportCountRead(true);   // 20 polls × 30 s, all successful
  expect(h.channels).toHaveLength(made);                // not one new join
  expect(w.phase()).toBe("gave-up");
  expect(readLog.entries().filter((e) => e.ev === "realtime-restart" && e.reason === "count-recovered")).toHaveLength(0);
});

it("a count read that succeeds AFTER a failed one (the server came back) restarts once per given-up period", () => {
  const h = harness();
  const w = watchActivity("amira", h.qc, h.d);
  failUntilGivenUp(h);
  reportCountRead(false);
  reportCountRead(true);                                // recovered → one fresh sequence
  expect(w.phase()).toBe("joining");
  const after = h.channels.length;
  reportCountRead(false); reportCountRead(true);        // while the sequence runs: nothing more
  expect(h.channels).toHaveLength(after);
  failUntilGivenUp(h);
  reportCountRead(true); reportCountRead(true);         // given up again: successes alone still restart nothing
  expect(w.phase()).toBe("gave-up");
});

it("flapping reachability for 30 minutes: count-recovered restarts are capped per foreground period", () => {
  const h = harness();
  const w = watchActivity("amira", h.qc, h.d);
  failUntilGivenUp(h);
  let restarts = 0;
  for (let i = 0; i < 60; i++) {                        // fail, succeed, fail, succeed … every 30 s
    reportCountRead(false);
    const before = h.channels.length;
    reportCountRead(true);
    if (h.channels.length > before) { restarts++; failUntilGivenUp(h); }
  }
  expect(restarts).toBe(COUNT_RESTARTS_PER_FOREGROUND);
  expect(w.phase()).toBe("gave-up");
  h.setState("background"); h.setState("active");     // a new foreground period: a fresh sequence, and a fresh cap
  expect(w.phase()).toBe("joining");
});

it("each restart trigger starts exactly one new sequence, never while one is running", () => {
  const h = harness();
  const w = watchActivity("amira", h.qc, h.d);
  h.goOnline(); h.goOnline();                         // a sequence is running (joining): ignored
  expect(h.channels).toHaveLength(1);
  failUntilGivenUp(h);
  const n = h.channels.length;
  h.goOnline();                                       // the display returns online: one fresh sequence
  expect(h.channels).toHaveLength(n + 1);
  h.goOnline();
  expect(h.channels).toHaveLength(n + 1);
  expect(w.phase()).toBe("joining");
});

it("nothing in the background: no re-join, no restart from counts or connectivity", () => {
  const h = harness();
  watchActivity("amira", h.qc, h.d);
  h.status("CHANNEL_ERROR");
  h.setState("background");
  expect(h.timers).toHaveLength(0);                   // the pending re-join is cancelled
  reportCountRead(false); reportCountRead(true); h.goOnline();
  expect(h.open()).toHaveLength(0);
});

it("after sign-out or an account switch: the old watcher re-joins nothing and ignores counts; the new one owns the signals", () => {
  const h = harness();
  const stopA = watchActivity("amira", h.qc, h.d);
  h.status("CHANNEL_ERROR");
  stopA();
  expect(h.timers).toHaveLength(0);
  expect(h.open()).toHaveLength(0);
  const b = watchActivity("bilal", h.qc, h.d);
  expect(h.open()).toHaveLength(1);
  expect(h.open()[0].name).toMatch(/^activity:bilal:/);
  failUntilGivenUp(h);
  reportCountRead(false); reportCountRead(true);
  expect(b.phase()).toBe("joining");
  expect(h.channels.every((c) => c.name.startsWith("activity:amira") ? c.removed : true)).toBe(true);
});

it("20 quick active/inactive switches: exactly one channel open at the end", () => {
  const h = harness();
  watchActivity("amira", h.qc, h.d);
  for (let i = 0; i < 20; i++) { h.setState("inactive"); h.setState("active"); }
  expect(h.open()).toHaveLength(1);
});
