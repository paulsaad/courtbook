/**
 * Regression with the REAL realtime-js (2.119), over a fake server (plan §2.1 "ruled out by test", §2.3 R3): the app goes
 * inactive and active again quickly while the server delays its answer to the leave by 2 s. The new channel must join
 * normally (SUBSCRIBED), exactly one channel stays open, and nothing loops. A library upgrade that brings back a channel
 * re-use race fails here.
 */
jest.mock("../lib/supabase", () => ({ supabase: {} }));
jest.mock("../lib/connectivityLive", () => ({ connectivity: { subscribeShown: () => () => {} } }));
import { RealtimeClient } from "@supabase/realtime-js";
import { QueryClient } from "@tanstack/react-query";
import { watchActivity, type RealtimeDeps } from "../lib/activityRealtime";
import { readLog } from "../lib/readLog";

type Msg = { topic: string; event: string; payload: Record<string, unknown>; ref: string | null; join_ref?: string | null };
const sent: Msg[] = [];
let leaveDelayMs = 2000;

class FakeSocket {
  static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
  readyState = 0;
  binaryType = "arraybuffer";
  onopen: ((e: unknown) => void) | null = null;
  onclose: ((e: unknown) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  constructor(public url: string) { setTimeout(() => { this.readyState = 1; this.onopen?.({}); }, 1); }
  send(raw: string) {
    const m = JSON.parse(raw) as Msg;
    sent.push(m);
    const reply = (response: unknown, after: number) => setTimeout(() => {
      if (this.readyState !== 1) return;
      this.onmessage?.({ data: JSON.stringify({ topic: m.topic, event: "phx_reply", payload: { status: "ok", response }, ref: m.ref, join_ref: m.join_ref ?? null }) });
    }, after);
    if (m.event === "phx_join") {
      const pc = ((m.payload.config as { postgres_changes?: Record<string, unknown>[] })?.postgres_changes ?? []).map((b, i) => ({ ...b, id: i + 1 }));
      reply({ postgres_changes: pc }, 5);
    } else if (m.event === "phx_leave") reply({}, leaveDelayMs);
    else if (m.event === "heartbeat" || m.event === "access_token") reply({}, 1);
  }
  close() { this.readyState = 3; setTimeout(() => this.onclose?.({ code: 1000, reason: "" }), 0); }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// 15 Dec (Jest open-handle finding): this is the one test that builds a REAL realtime client and then tears it down.
// realtime-js keeps two timers past disconnect(): its 10 s disconnect fallback (phoenix/socketAdapter.js), and a deferred
// "disconnect when no channels" timer when a channel removal finishes after the disconnect. In the app the client lives
// for the app's lifetime, so neither matters there; here they kept a Jest worker from exiting. The timers this FILE
// started are recorded and the ones still pending are cleared after it (the test itself also waits for the removal and
// awaits the disconnect first).
const fileTimers = new Set<ReturnType<typeof setTimeout>>();
const realSetTimeout = global.setTimeout, realClearTimeout = global.clearTimeout;
beforeAll(() => {
  global.setTimeout = ((fn: (...a: unknown[]) => void, ms?: number, ...a: unknown[]) => { const t = realSetTimeout(fn, ms, ...a); fileTimers.add(t); return t; }) as typeof setTimeout;
});
afterAll(() => { global.setTimeout = realSetTimeout; for (const t of fileTimers) realClearTimeout(t); fileTimers.clear(); });

it("inactive → active within 300 ms while the leave answer takes 2 s: the new channel joins, one channel open, no loop", async () => {
  readLog.clear();
  const client = new RealtimeClient("ws://fake.local/realtime/v1", {
    transport: FakeSocket as never, params: { apikey: "test" }, vsn: "1.0.0",
    encode: (p: unknown, cb: (s: string) => void) => cb(JSON.stringify(p)),
    decode: (raw: unknown, cb: (m: unknown) => void) => cb(JSON.parse(String(raw))),
    heartbeatIntervalMs: 60_000,
  } as never);
  let appState = "active";
  let listener: (s: string) => void = () => {};
  const d: RealtimeDeps = {
    channel: (name) => client.channel(name) as never,
    remove: (ch) => { void client.removeChannel(ch as never); },
    appState: { current: () => appState, listen: (fn) => { listener = fn; return { remove: () => {} }; } },
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
    onShownOnline: () => () => {},
  };
  const qc = new QueryClient();
  jest.spyOn(qc, "invalidateQueries").mockResolvedValue();
  const w = watchActivity("amira", qc, d);
  for (let i = 0; i < 100 && w.phase() !== "joined"; i++) await wait(10);
  expect(w.phase()).toBe("joined");

  appState = "inactive"; listener("inactive");          // leave sent; its answer comes in 2 s
  await wait(300);
  appState = "active"; listener("active");              // back before the leave was answered
  for (let i = 0; i < 100 && w.phase() !== "joined"; i++) await wait(10);
  expect(w.phase()).toBe("joined");

  await wait(2200);                                     // the late leave answer arrives
  expect(w.phase()).toBe("joined");
  const open = client.getChannels().filter((c) => (c as unknown as { state: string }).state === "joined");
  expect(open).toHaveLength(1);
  expect(sent.filter((m) => m.event === "phx_join")).toHaveLength(2);    // exactly two joins: no re-join loop
  expect(readLog.entries().filter((e) => e.ev === "realtime-retry")).toHaveLength(0);
  w();
  for (let i = 0; i < 100 && client.getChannels().length > 0; i++) await wait(10);   // the removal finishes first
  await client.disconnect();
}, 15_000);
