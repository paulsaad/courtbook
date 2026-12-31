/**
 * Adversarial lifecycle sequences for the push infrastructure (overnight campaign §20). Fixed seeds generate sequences
 * of: sign-in, sign-out, account switch, permission change, token change, delayed register answers, badge syncs
 * (current and foreign accounts, in and out of order), taps, foreground. The REAL PushRoot functions run (registerNow,
 * onSync, badgeTask, device.beforeSignOut via the session path, resetTray, handleTap); only the native layer and the
 * server are simulated. After every event the invariants are asserted; a failure prints the seed and the event list.
 */
jest.mock("../lib/push/native", () => ({ notifications: () => null, nativePush: {
  permission: jest.fn(), token: jest.fn(), available: () => true, platform: () => "android",
  presented: async () => [], dismiss: async () => {}, dismissAll: async () => {}, setBadge: async () => true } }));
const mockRpc = jest.fn();
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (fn: string, a: unknown) => mockRpc(fn, a), auth: { getSession: jest.fn() } } }));
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { extra: { eas: { projectId: "p" } } } } }));
jest.mock("expo-application", () => ({ nativeApplicationVersion: "0.8.0", nativeBuildVersion: "19" }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "inst-1" }));
const mockKv = new Map<string, string>();
jest.mock("expo-secure-store", () => ({ getItemAsync: async (k: string) => mockKv.get(k) ?? null, setItemAsync: async (k: string, v: string) => { mockKv.set(k, v); }, deleteItemAsync: async (k: string) => { mockKv.delete(k); } }));
jest.mock("../lib/connectivityLive", () => ({ connectivity: { subscribeReachable: () => () => {} } }));
import { nextCacheGeneration } from "../lib/cacheGeneration";
import { badgeTask, device, onSync, registerNow, setSignedIn } from "../lib/push/PushRoot";
import { __setTrayDeps, resetTray, setAccount, trayAccount } from "../lib/push/tray";
import { __resetTaps, handleTap } from "../lib/push/taps";

const mockNative = (jest.requireMock("../lib/push/native") as { nativePush: { permission: jest.Mock; token: jest.Mock } }).nativePush;
const flush = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

type Ev = string;
const ACCOUNTS = ["A", "B"] as const;

async function runSequence(seed: number, length: number) {
  const r = rng(seed); const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
  const events: Ev[] = [];
  let signedIn: string | null = null;
  let permission: "granted" | "denied" = "granted";
  let tokenN = 0;
  const badgeLog: { account: string | null; n: number; g: number; at: string | null }[] = [];
  const lastG = new Map<string, number>();
  const navs: unknown[] = [];
  const pending: (() => void)[] = [];      // delayed server answers, released later in the sequence
  let gen = 0; const secretOf = new Map<string, string>();

  mockKv.clear(); mockRpc.mockReset(); __resetTaps();
  __setTrayDeps({ presented: async () => [], dismiss: async () => {}, dismissAll: async () => {}, setBadge: async (n) => { badgeLog.push({ account: trayAccount(), n, g: -1, at: signedIn }); return true; } });
  setSignedIn(null); setAccount(null);
  mockNative.permission.mockImplementation(async () => permission);
  mockNative.token.mockImplementation(async () => `ExponentPushToken[t${tokenN}]`);
  mockRpc.mockImplementation((fn: string, a: { p_device_secret?: string }) => {
    if (fn === "register_push_device") {
      const secret = (++gen).toString(16).padStart(64, "0");
      const answer = { data: [{ device_secret: secret, badge: Math.floor(r() * 5), g: gen }], error: null };
      if (r() < 0.4) return new Promise((res) => pending.push(() => res(answer)));     // a delayed answer
      return Promise.resolve(answer);
    }
    if (fn === "forget_push_device") return Promise.resolve({ data: "forgotten", error: null });
    return Promise.resolve({ data: null, error: null });
  });

  const fail = (msg: string) => { throw new Error(`seed ${seed}: ${msg}\nevents: ${events.join(" → ")}`); };
  const check = () => {
    if (trayAccount() !== null && trayAccount() !== signedIn) fail(`tray belongs to ${trayAccount()} while ${signedIn} is signed in`);
    for (const b of badgeLog) if (b.account !== null && b.account !== b.at) fail(`badge ${b.n} written for ${b.account} while ${b.at} was signed in`);
    if (pending.length > 50) fail("unbounded pending answers");
  };
  const switchTo = async (next: string | null) => {
    const before = signedIn;
    if (before === next) return;
    // the SessionProvider + PushRoot path: cache cleared and generation bumped, then forget, tray reset, register
    // as PushRoot's session effect: synchronous owner change, then the async chain runs in the background (void)
    signedIn = next; setSignedIn(next); nextCacheGeneration();
    void (async () => {
      if (before && !next) await device.beforeSignOut();
      await resetTray(next);
      if (next) await registerNow();
    })();
  };

  for (let i = 0; i < length; i++) {
    const kind = pick(["signin", "signout", "switch", "perm", "token", "release", "sync", "foreignSync", "oldSync", "tap", "foreground", "bgTask"] as const);
    events.push(kind);
    switch (kind) {
      case "signin": if (!signedIn) await switchTo(pick(ACCOUNTS)); break;
      case "signout": await switchTo(null); break;
      case "switch": await switchTo(signedIn === "A" ? "B" : "A"); break;
      case "perm": permission = permission === "granted" ? "denied" : "granted"; events[events.length - 1] += `:${permission}`; if (signedIn) void registerNow(); break;
      case "token": tokenN++; if (signedIn) void registerNow(); break;
      case "release": pending.shift()?.(); break;
      case "sync": if (signedIn) { const g = (lastG.get(signedIn) ?? 0) + 1 + Math.floor(r() * 3); lastG.set(signedIn, g); await onSync({ v: "1", t: "r", p: signedIn, g: String(g), badge: String(g % 7), clear: "[]" }, signedIn); } break;
      case "oldSync": if (signedIn) await onSync({ v: "1", t: "r", p: signedIn, g: "0", badge: "99", clear: "[]" }, signedIn); break;
      case "foreignSync": { const other = signedIn === "A" ? "B" : "A"; await onSync({ v: "1", t: "r", p: other, g: "999", badge: "42", clear: "[]" }, signedIn); break; }
      case "tap": { const owner = pick(ACCOUNTS); handleTap({ notification: { request: { identifier: `n${i}`, content: { data: { v: "1", t: "n", id: `x${i}`, r: "1", k: "booking_confirmed", b: `booking-of-${owner}`, m: null, p: owner, g: "1" } } }, date: i } }, signedIn, (t) => navs.push({ t, owner, signedIn }), () => {}); break; }
      case "foreground": if (signedIn) void registerNow(); break;
      case "bgTask": await badgeTask({ data: { v: "1", t: "r", p: pick(ACCOUNTS), g: "500", badge: "77", clear: "[]" } }, async () => signedIn); break;
    }
    await flush();
    check();
  }
  // drain: every delayed answer arrives at the end; invariants still hold
  while (pending.length) { pending.shift()!(); await flush(); check(); }
  // no foreign badge ever written
  if (badgeLog.some((b) => b.n === 42)) fail("a foreign account's badge was written");
  // a tap on another account's notification never opens its content
  for (const n of navs as { t: { pathname: string; params?: { id?: string } }; owner: string; signedIn: string | null }[]) {
    if (n.owner !== n.signedIn && n.t.pathname !== "/") fail(`tap for ${n.owner} opened ${n.t.pathname} while ${n.signedIn} was signed in`);
  }
  void secretOf;
  return events.length;
}

jest.setTimeout(30_000);
test.each(Array.from({ length: 40 }, (_, i) => 1000 + i))("seed %i: 60 events, invariants hold after every event", async (seed) => {
  expect(await runSequence(seed, 60)).toBe(60);
});
