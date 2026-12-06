/**
 * Timely Activity (5 Dec): a Realtime subscription to the player's own notification rows only tells the app when to
 * read Activity again. Foreground only, one channel per account, bursts folded into one read, nothing after a stop.
 */
jest.mock("../lib/supabase", () => ({ supabase: {} }));
import { QueryClient } from "@tanstack/react-query";
import { DEBOUNCE_MS, watchActivity, type RealtimeDeps } from "../lib/activityRealtime";

function harness(state = "active") {
  const channels: { name: string; filter?: unknown; filters: unknown[]; cb?: (p: unknown) => void; removed: boolean }[] = [];
  const timers: { fn: () => void; id: number }[] = [];
  let id = 0;
  let listener: (s: string) => void = () => {};
  const d: RealtimeDeps = {
    channel: (name) => {
      const c = { name, removed: false, filters: [] } as unknown as (typeof channels)[number];
      channels.push(c);
      const api = { on: (_t: unknown, f: unknown, cb: (p: unknown) => void) => { c.filter ??= f; c.filters.push(f); c.cb = cb; return api; }, subscribe: () => api };
      return api as never;
    },
    remove: () => { const open = channels.filter((c) => !c.removed); open[open.length - 1].removed = true; },
    appState: { current: () => state, listen: (fn) => { listener = fn; return { remove: () => { listener = () => {}; } }; } },
    setTimer: (fn) => { const t = { fn, id: ++id }; timers.push(t); return t.id; },
    clearTimer: (t) => { const i = timers.findIndex((x) => x.id === t); if (i >= 0) timers.splice(i, 1); },
  };
  const fire = () => { const due = timers.splice(0); due.forEach((t) => t.fn()); };
  const qc = new QueryClient();
  const inv = jest.spyOn(qc, "invalidateQueries").mockResolvedValue();
  return { d, channels, fire, qc, inv, setState: (s: string) => listener(s), timers };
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
  expect(keys).toEqual(['["activity"]', '["conversations"]']);   // Main's contract: re-read counts and the inbox
  h.inv.mockClear();
  h.channels[0].cb!({ eventType: "UPDATE", new: { match_id: "m2", kind: "booking_moved", read_at: null } });
  h.fire();
  keys = h.inv.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey));
  expect(keys).toEqual(['["activity"]', '["conversations"]', '["game","m2"]']);
});
