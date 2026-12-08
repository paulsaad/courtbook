/**
 * Prolonged failure soak (overnight review §8): 10, 30 and 60 simulated minutes, fake clock, deterministic network.
 * Measured: channels created, channels open at once (max), count reads asked by the watcher, timers left, the poll's
 * count reads. No real network, no notifications. Set SOAK_REPORT=1 to print the table.
 */
jest.mock("../lib/supabase", () => ({ supabase: {} }));
jest.mock("../lib/connectivityLive", () => ({ connectivity: { subscribeShown: () => () => {} } }));
import { QueryClient } from "@tanstack/react-query";
import { AUTO_RESTARTS_PER_FOREGROUND, COUNT_RESTARTS_PER_FOREGROUND, REJOIN_DELAYS_MS, watchActivity, type RealtimeDeps } from "../lib/activityRealtime";
import { reportCountRead } from "../lib/realtimeSignals";

type Ch = { status?: (s: string) => void; removed: boolean; api: unknown };
type Scenario = {
  /** what the server does when a channel joins: "fail" at once, "flap" (joins, then drops 500 ms later), "ok" */
  join: (minute: number) => "fail" | "flap" | "ok";
  /** whether the 30 s count poll succeeds at this time */
  poll: (sec: number) => boolean;
  /** foreground toggles (background for 10 s) at these minutes */
  toggles?: number[];
  /** the connectivity display returns online at these seconds */
  online?: number[];
};

function run(minutes: number, sc: Scenario) {
  const chans: Ch[] = [];
  let t = 0, maxOpen = 0, timerSeq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  let listener: (s: string) => void = () => {};
  let online: () => void = () => {};
  const d: RealtimeDeps = {
    channel: () => {
      const c: Ch = { removed: false, api: null };
      const api = { on: () => api, subscribe: (st?: (s: string) => void) => { c.status = st; return api; } };
      c.api = api; chans.push(c);
      const mode = sc.join(Math.floor(t / 60_000));
      // the server answers the join a moment later
      schedule(200, () => { if (c.removed) return; if (mode === "fail") c.status?.("CHANNEL_ERROR"); else { c.status?.("SUBSCRIBED"); if (mode === "flap") schedule(500, () => { if (!c.removed) c.status?.("CHANNEL_ERROR"); }); } });
      maxOpen = Math.max(maxOpen, chans.filter((x) => !x.removed).length);
      return api as never;
    },
    remove: (ch) => { const c = chans.find((x) => x.api === ch); if (c) c.removed = true; },
    appState: { current: () => "active", listen: (fn) => { listener = fn; return { remove: () => {} }; } },
    setTimer: (fn, ms) => schedule(ms, fn),
    clearTimer: (id) => { timers.delete(id as number); },
    onShownOnline: (fn) => { online = fn; return () => {}; },
    now: () => t,
  };
  function schedule(ms: number, fn: () => void) { const id = ++timerSeq; timers.set(id, { at: t + ms, fn }); return id; }
  const qc = new QueryClient();
  let watcherCountReads = 0;
  jest.spyOn(qc, "invalidateQueries").mockImplementation(async (f?: { queryKey?: readonly unknown[] }) => { if (JSON.stringify(f?.queryKey) === '["activity","unread"]') watcherCountReads++; });
  const stop = watchActivity("u", qc, d);
  let polls = 0;
  const end = minutes * 60_000;
  for (let sec = 30; sec * 1000 <= end; sec += 30) schedule(sec * 1000 - t, () => { polls++; reportCountRead(sc.poll(sec)); });
  for (const m of sc.toggles ?? []) { schedule(m * 60_000, () => listener("background")); schedule(m * 60_000 + 10_000, () => listener("active")); }
  for (const s of sc.online ?? []) schedule(s * 1000, () => online());
  for (;;) {
    const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (!next || next[1].at > end) break;
    timers.delete(next[0]); t = next[1].at; next[1].fn();
  }
  const result = { minutes, channelsCreated: chans.length, maxOpenAtOnce: maxOpen, openAtEnd: chans.filter((c) => !c.removed).length,
    watcherCountReads, polls, watcherTimersLeft: [...timers.values()].filter((x) => x.at <= end + 60_000 && x.at > end).length };
  stop();
  const afterStop = { openAfterStop: chans.filter((c) => !c.removed).length };
  return { ...result, ...afterStop };
}

const report: Record<string, unknown>[] = [];
afterAll(() => { if (process.env.SOAK_REPORT) process.stdout.write(`\n${JSON.stringify(report, null, 1)}\n`); });
const SEQ = REJOIN_DELAYS_MS.length + 1;   // one sequence: the join plus five re-joins

describe.each([10, 30, 60])("%i simulated minutes", (minutes) => {
  it("Realtime always failing, every poll succeeding: exactly one sequence", () => {
    const r = run(minutes, { join: () => "fail", poll: () => true });
    report.push({ scenario: "rt-fail-http-ok", ...r });
    expect(r.channelsCreated).toBe(SEQ);
    expect(r.maxOpenAtOnce).toBe(1);
    expect(r.openAfterStop).toBe(0);
  });
  it("join-then-drop flapping (SUBSCRIBED then CHANNEL_ERROR): one sequence (before the fix: one join every ~2 s)", () => {
    const r = run(minutes, { join: () => "flap", poll: () => true });
    report.push({ scenario: "rt-flap", ...r });
    expect(r.channelsCreated).toBe(SEQ);
    expect(r.maxOpenAtOnce).toBe(1);
  });
  it("reachability flapping every 30 s (poll fails, then succeeds) with Realtime failing: capped count-recovered restarts", () => {
    const r = run(minutes, { join: () => "fail", poll: (sec) => (sec / 30) % 2 === 0 });
    report.push({ scenario: "net-flap-rt-fail", ...r });
    expect(r.channelsCreated).toBeLessThanOrEqual(SEQ * (1 + COUNT_RESTARTS_PER_FOREGROUND));
    expect(r.maxOpenAtOnce).toBe(1);
  });
  it("display returning online every minute with Realtime failing: at most one sequence per trigger, never parallel", () => {
    const online = Array.from({ length: minutes }, (_, i) => (i + 1) * 60);
    const r = run(minutes, { join: () => "fail", poll: () => true, online });
    report.push({ scenario: "online-each-minute-rt-fail", ...r });
    expect(r.channelsCreated).toBe(SEQ * (1 + AUTO_RESTARTS_PER_FOREGROUND));   // before the fix: SEQ × (1 + minutes)
    expect(r.maxOpenAtOnce).toBe(1);
  });
  it("healthy Realtime with a foreground return every 5 minutes: one channel per foreground period, one catch-up read each", () => {
    const toggles = Array.from({ length: Math.floor(minutes / 5) }, (_, i) => (i + 1) * 5 - 1);
    const r = run(minutes, { join: () => "ok", poll: () => true, toggles });
    report.push({ scenario: "healthy-with-foregrounds", ...r });
    expect(r.channelsCreated).toBe(1 + toggles.length);
    expect(r.watcherCountReads).toBe(1 + toggles.length);
    expect(r.maxOpenAtOnce).toBe(1);
  });
});
