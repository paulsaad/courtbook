/**
 * WS10 (8 Dec): what a signed-in start does, measured. The root's always-mounted parts (app/_layout.tsx: pending
 * reservation recovery, sports catalogue, Activity Realtime, PushRoot with push OFF, the Apple credential watcher, the
 * offline bar, the welcome step and the age gate) plus the Home tab, on the app's own React Query client, as on a
 * phone that opens the app. Measured: requests until the network is idle, exact duplicates, time until Home is usable,
 * what is still running afterwards. ST-2 repeats it with 600 ms added to every request (the fault proxy).
 * Results: out/startup.json. jest renderer on this machine: compares runs, not phones.
 */
import { act, waitFor } from "@testing-library/react-native";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { calls, channels, inFlight, realFetch, signIn } from "./localSupabase";
import { net, show, texts } from "./fixtures";

const A = "a0000000-0000-4000-8000-00000000000a";
const env = (globalThis as unknown as { __journeyEnv: Record<string, string> }).__journeyEnv;
const fault = (f: object) => realFetch(`${env.API_URL}/__fault`, { method: "POST", body: JSON.stringify(f) });
const OUT = join(__dirname, "out", "startup.json");
const seen: Record<string, unknown> = {};

/* eslint-disable @typescript-eslint/no-require-imports */
function App() {
  const { PendingReservationWatcher } = require("../../components/PendingReservation");
  const { SportsCatalogueLoader } = require("../../lib/sports");
  const { ActivityRealtime } = require("../../lib/activityRealtime");
  const { PushRoot } = require("../../lib/push/PushRoot");
  const { AppleCredentialWatcher } = require("../../components/AppleCredentialWatcher");
  const { OfflineBanner } = require("../../components/OfflineBanner");
  const { WelcomeStep } = require("../../components/WelcomeStep");
  const { AgeGate } = require("../../components/AgeGate");
  const Home = require("../../app/(tabs)/index").default;
  return (
    <>
      <PendingReservationWatcher /><SportsCatalogueLoader /><ActivityRealtime /><PushRoot /><AppleCredentialWatcher />
      <OfflineBanner /><Home /><WelcomeStep /><AgeGate />
    </>
  );
}
/* eslint-enable @typescript-eslint/no-require-imports */

async function start(label: string) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const qc = require("../../lib/query").makeQueryClient();
  signIn(A); calls.length = 0;
  const t0 = Date.now();
  const r = await show(<App />, {}, qc);
  await waitFor(() => { const t = texts().join(" "); if (!/Book a court/.test(t) || /Loading|Checking/.test(t)) throw new Error(`not usable: ${t.slice(-200)}`); }, { timeout: 30000, interval: 100 });
  const usable = Date.now() - t0;
  await waitFor(() => { if (inFlight.n > 0 || qc.isFetching() > 0) throw new Error(`${inFlight.n} in flight`); }, { timeout: 60000, interval: 100 });
  const idle = Date.now() - t0;
  await act(async () => { await new Promise((res) => setTimeout(res, 1500)); });
  const list = calls.map((c) => `${c.method} ${c.url.replace(/\?.*$/, "")}`);
  const keys = calls.map((c) => `${c.method} ${c.url} ${c.body}`);
  const dup = Object.entries(keys.reduce((a: Record<string, number>, k) => { a[k] = (a[k] ?? 0) + 1; return a; }, {})).filter(([, n]) => n > 1);
  const result = { usableMs: usable, idleMs: idle, requests: calls.length, duplicates: dup.map(([k, n]) => `${n}x ${k.slice(0, 120)}`), realtimeChannels: channels(), requestsByPath: list.reduce((a: Record<string, number>, k) => { a[k] = (a[k] ?? 0) + 1; return a; }, {}) };
  await r.unmount();
  await act(async () => { await new Promise((res) => setTimeout(res, 100)); });
  seen[label] = { ...result, channelsAfterUnmount: channels() };
  return seen[label] as typeof result & { channelsAfterUnmount: number };
}

beforeEach(() => net.online());
afterEach(async () => { await fault({ clear: true }); signIn(null); });
afterAll(() => { mkdirSync(join(OUT, ".."), { recursive: true }); writeFileSync(OUT, JSON.stringify(seen, null, 2)); console.log(`STARTUP ${JSON.stringify(seen)}`); });

test("ST-1 a signed-in start: Home usable, no duplicate request, nothing left open", async () => {
  const r = await start("ST-1 normal");
  expect(r.duplicates).toEqual([]);
  expect(r.channelsAfterUnmount).toBe(0);
  // push is OFF in every current build: nothing push-related is sent at start
  expect(Object.keys(r.requestsByPath).filter((k) => /push|device_token|installation/i.test(k))).toEqual([]);
}, 120000);

test("ST-2 the same start on a slow network (+600 ms per request): same requests, no duplicates", async () => {
  await fault({ match: "/", mode: "delay", ms: 600, count: 100000 });
  const r = await start("ST-2 slow 600 ms");
  const normal = seen["ST-1 normal"] as { requests: number } | undefined;
  expect(r.duplicates).toEqual([]);
  if (normal) expect(r.requests).toBeLessThanOrEqual(normal.requests + 1);   // a slow network must not add requests
  expect(r.channelsAfterUnmount).toBe(0);
}, 180000);
