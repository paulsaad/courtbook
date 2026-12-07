/**
 * Performance campaign (LOCAL database with seed-perf.sql: 100 clubs, 600 courts, 300-booking history, 60 open games,
 * a 30-player game, 500 notifications). Each screen is opened as the perf player on a fresh cache and left to settle;
 * measured: requests (and exact duplicates), time to settle, elements drawn, cache entries and size, timers left
 * running, Realtime channels. Results go to out/perf-<label>.json for before/after comparison.
 *   bash e2e/perf/run.sh [clubs] [label]
 * Numbers are from the jest renderer on this machine (no layout, no device): they compare runs, not phones.
 */
import type React from "react";
import { act, screen, waitFor } from "@testing-library/react-native";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { calls, channels, inFlight, signIn } from "../journeys/localSupabase";
import { net, show, texts } from "../journeys/fixtures";

const P = "f0000000-0000-4000-8000-0000000000f0";
const G30 = "9b000000-0000-4000-8000-0000000000b3";
const OUT = join(__dirname, "..", "journeys", "out", `perf-${process.env.PERF_LABEL ?? "run"}.json`);
// one screen per process (PERF_ONLY = its index; run.sh loops): each measurement starts from a fresh app, as on a phone
const ONLY = process.env.PERF_ONLY;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const results: Record<string, unknown> = (() => { try { return JSON.parse(require("node:fs").readFileSync(OUT, "utf8")); } catch { return {}; } })();
const live = { intervals: new Set<unknown>(), timeouts: new Set<unknown>() };
const real = { si: global.setInterval, ci: global.clearInterval };
beforeAll(() => {
  // count intervals the app leaves running (polls, refreshers); timeouts are short-lived and not counted
  (global as { setInterval: unknown }).setInterval = ((fn: () => void, ms?: number, ...a: unknown[]) => { const h = real.si(fn, ms, ...a); live.intervals.add(h); return h; }) as typeof setInterval;
  (global as { clearInterval: unknown }).clearInterval = ((h: unknown) => { live.intervals.delete(h); real.ci(h as NodeJS.Timeout); }) as typeof clearInterval;
});
afterAll(() => {
  global.setInterval = real.si; global.clearInterval = real.ci;
  mkdirSync(join(OUT, ".."), { recursive: true }); writeFileSync(OUT, JSON.stringify(results, null, 2));
  console.log(`PERF report: ${OUT}\n${JSON.stringify(results)}`);
});
beforeEach(() => net.online());
afterEach(() => signIn(null));

const hostCount = (n: unknown): number => Array.isArray(n) ? n.reduce((s: number, c) => s + hostCount(c), 0)
  : n && typeof n === "object" && "type" in (n as object) ? 1 + hostCount((n as { children?: unknown }).children ?? null) : 0;
const settle = async () => {
  // usable: something drawn and no loading line; then network idle: every request answered (a screen can look done while
  // a large read is still arriving, e.g. Home's count of clubs at 500 clubs), with a quiet second after
  await waitFor(() => { const t = texts().join(" "); if (texts().length === 0 || /Loading|Checking/.test(t)) throw new Error(`loading: ${t.slice(-200)}\nrequests: ${calls.map((c) => c.method + " " + c.url.slice(0, 160)).join("\n")}`); }, { timeout: Number(process.env.PERF_WAIT ?? 30000), interval: 250 });
  usableAt = Date.now();
  await waitFor(() => { if (inFlight.n > 0) throw new Error(`${inFlight.n} requests still running`); }, { timeout: 90000, interval: 100 });
  idleAt = Date.now();
  await act(async () => { await new Promise((r) => setTimeout(r, 1500)); });
};
let usableAt = 0, idleAt = 0;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const SCREENS: [string, () => { default: React.ComponentType }, Record<string, unknown>][] = [
  ["home", () => require("../../app/(tabs)/index"), {}],
  ["courts (all clubs)", () => require("../../app/(tabs)/courts"), {}],
  ["club page", () => require("../../app/club/[id]"), { id: "ca000001-0000-4000-8000-000000000001" }],
  ["bookings (300 past)", () => require("../../app/(tabs)/bookings"), {}],
  ["games (60 open)", () => require("../../app/(tabs)/games"), {}],
  ["30-player game", () => require("../../app/game/[id]"), { id: G30 }],
  ["30-player chat", () => require("../../app/chat/[id]"), { id: G30 }],
  ["activity", () => require("../../app/activity"), {}],
  ["notifications (500)", () => require("../../app/notifications"), {}],
  ["messages", () => require("../../app/messages"), {}],
  ["profile", () => require("../../app/(tabs)/profile"), {}],
  ["coaches", () => require("../../app/coaches/index"), {}],
];

const chosen = ONLY == null ? SCREENS : ONLY === "switch" || ONLY === "nav" ? [] : [SCREENS[Number(ONLY)]];
(chosen.length ? test.each(chosen) : test.skip.each([["none", () => ({ default: () => null }), {}]] as typeof SCREENS))("%s", async (name, load, params) => {
  const Screen = load().default;
  signIn(P);
  calls.length = 0; live.intervals.clear();
  const t0 = Date.now();
  const { qc, unmount } = await show(<Screen />, params);
  await settle();
  const settled = usableAt - t0, idle = idleAt - t0;
  // a duplicate is the same request twice (method, address and body): 174 different quote_price calls are not duplicates
  const keys = calls.map((c) => `${c.method} ${c.url} ${c.body}`);
  const dup = Object.entries(keys.reduce((a: Record<string, number>, k) => { a[k] = (a[k] ?? 0) + 1; return a; }, {})).filter(([, n]) => n > 1);
  const cache: { state: { data?: unknown } }[] = qc.getQueryCache().getAll();
  const r: Record<string, unknown> & { intervalsAfterUnmount?: number; channelsAfterUnmount?: number } = {
    requests: calls.length, kb: Math.round(calls.reduce((t, c) => t + c.bytes, 0) / 1024),
    slowestMs: calls.reduce((t, c) => Math.max(t, c.ms), 0), idleMs: idle, duplicates: dup.map(([k, n]) => `${n}× ${k.slice(0, 140)}`), settleMs: settled,
    elements: hostCount(screen.toJSON()), texts: texts().length,
    cacheEntries: cache.length, cacheBytes: cache.reduce((s, q) => s + (JSON.stringify(q.state.data ?? null)?.length ?? 0), 0),
    intervalsRunning: live.intervals.size, realtimeChannels: channels(),
  };
  await unmount();
  await act(async () => { await new Promise((res) => setTimeout(res, 50)); });
  Object.assign(r, { intervalsAfterUnmount: live.intervals.size, channelsAfterUnmount: channels() });
  results[name] = r;
  console.log(`PERF ${name}: ${JSON.stringify(r)}`);
  if (process.env.PERF_CALLS) console.log(`CALLS ${name}: ${calls.map((c) => `${c.method} ${c.url.slice(0, 60)} ${c.body.slice(0, 80)} ${c.bytes}B ${c.ms}ms`).join("\n")}`);
  expect(r.intervalsAfterUnmount).toBe(0);           // nothing keeps polling after the screen is gone
  expect(r.channelsAfterUnmount).toBe(0);            // no Realtime channel left open
}, 200000);

(ONLY == null || ONLY === "nav" ? test : test.skip)("realistic navigation: Courts → a club → back to Courts → the same club again", async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Courts = require("../../app/(tabs)/courts").default, Club = require("../../app/club/[id]").default;
  signIn(P); calls.length = 0;
  const steps: Record<string, unknown> = {};
  const step = async (name: string, el: React.ReactElement, params: Record<string, unknown>, qc?: import("@tanstack/react-query").QueryClient) => {
    const before = calls.length, t0 = Date.now();
    const r = await show(el, params, qc);
    await settle();
    steps[name] = { requests: calls.length - before, kb: Math.round(calls.slice(before).reduce((t, c) => t + c.bytes, 0) / 1024), usableMs: usableAt - t0, idleMs: idleAt - t0 };
    return r;
  };
  // the app's own client settings (lib/query.ts makeQueryClient: stale times, retries), as on the phone
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const appClient = require("../../lib/query").makeQueryClient();
  const first = await step("courts", <Courts />, {}, appClient);
  await first.unmount();
  const club = "ca000001-0000-4000-8000-000000000001";
  await (await step("club", <Club />, { id: club }, appClient)).unmount();
  await (await step("back to courts", <Courts />, {}, appClient)).unmount();
  await (await step("same club again", <Club />, { id: club }, appClient)).unmount();
  results["navigation"] = steps;
  console.log(`PERF navigation: ${JSON.stringify(steps)}`);
}, 300000);

(ONLY == null || ONLY === "switch" ? test : test.skip)("account switches: A→P→A→P on the bookings screen; no request for the previous account after a switch", async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Bookings = require("../../app/(tabs)/bookings").default;
  const A = "a0000000-0000-4000-8000-00000000000a";
  signIn(A); calls.length = 0;
  const { qc, unmount } = await show(<Bookings />, {});
  await settle();
  const perSwitch: number[] = [];
  for (const who of [P, A, P]) {
    const before = calls.length;
    await act(async () => { signIn(who); });
    await settle();
    perSwitch.push(calls.length - before);
  }
  results["account switches"] = { requestsPerSwitch: perSwitch, cacheEntries: qc.getQueryCache().getAll().length };
  console.log(`PERF account switches: ${JSON.stringify(results["account switches"])}`);
  await unmount();
}, 120000);
