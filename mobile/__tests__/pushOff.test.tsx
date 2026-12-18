/**
 * Push OFF (0.8.0 core qualification; lib/push/switch). With EXPO_PUBLIC_PUSH unset the app never asks for the OS
 * permission, never fetches a token, never registers, never answers a challenge, never listens for or handles a push
 * (received, tapped, cold start, background task) and never applies a badge from one, whatever was left on the phone:
 * a stored binding secret from an earlier build, a granted OS permission, a cached token, a registered background task,
 * a signed-in account that switches. What it does: forget an earlier binding on the server with its own secret, and
 * unregister an earlier background task, once per launch.
 */
const mockN = {
  setNotificationHandler: jest.fn(), addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })), addPushTokenListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponseAsync: jest.fn(async () => null), registerTaskAsync: jest.fn(async () => {}), setNotificationChannelAsync: jest.fn(async () => {}),
  AndroidImportance: { HIGH: 4 },
};
jest.mock("../lib/push/native", () => ({ notifications: () => mockN, nativePush: {
  permission: jest.fn(async () => "granted"), ask: jest.fn(async () => "granted"), token: jest.fn(async () => "ExponentPushToken[cached]"),
  available: () => true, platform: () => "android", presented: async () => [], dismiss: async () => {}, dismissAll: async () => {}, setBadge: jest.fn(async () => true),
} }));
const mockRpc = jest.fn(async (fn: string, _a?: unknown) => ({ data: fn === "forget_push_device" ? "forgotten" : null, error: null }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (fn: string, a: unknown) => mockRpc(fn, a), auth: { getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { extra: { eas: { projectId: "p" } } } } }));
jest.mock("expo-application", () => ({ nativeApplicationVersion: "0.8.0", nativeBuildVersion: "20" }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "33333333-3333-4333-8333-333333333333" }));
const mockKv = new Map<string, string>();
jest.mock("expo-secure-store", () => ({ getItemAsync: async (k: string) => mockKv.get(k) ?? null, setItemAsync: async (k: string, v: string) => { mockKv.set(k, v); }, deleteItemAsync: async (k: string) => { mockKv.delete(k); } }));
jest.mock("../lib/connectivityLive", () => ({ connectivity: { subscribeReachable: jest.fn(() => () => {}) } }));
jest.mock("expo-task-manager", () => ({ defineTask: jest.fn(), isTaskRegisteredAsync: jest.fn(async () => true), unregisterTaskAsync: jest.fn(async () => {}) }));
const mockSession: { current: unknown } = { current: { status: "signed-in", session: { user: { id: "A" } } } };
jest.mock("../lib/session", () => ({ useSession: () => mockSession.current }));

import { act, render } from "@testing-library/react-native";
import { Platform } from "react-native";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { pushOn } from "../lib/push/switch";
import { PushRoot, onProof, registerNow, retireWhenOff, setSignedIn } from "../lib/push/PushRoot";
import { askForPushAtMoment } from "../lib/push/prompt";
import { nextCacheGeneration } from "../lib/cacheGeneration";

const mockTask = jest.requireMock("expo-task-manager") as { defineTask: jest.Mock; isTaskRegisteredAsync: jest.Mock; unregisterTaskAsync: jest.Mock };
const native = (jest.requireMock("../lib/push/native") as { nativePush: Record<string, jest.Mock> }).nativePush;
const SECRET = "a".repeat(64);
const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const nativeCalls = () => [native.permission, native.ask, native.token, native.setBadge].map((m) => m.mock.calls.length).reduce((a, b) => a + b, 0);
beforeEach(() => {
  mockKv.clear(); mockRpc.mockClear(); Object.values(native).forEach((m) => typeof m === "function" && "mockClear" in m && (m as jest.Mock).mockClear());
  Object.values(mockN).forEach((m) => typeof m === "function" && (m as jest.Mock).mockClear()); Object.values(mockTask).forEach((m) => m.mockClear());
  setSignedIn("A");
  (Platform as { OS: string }).OS = "android";   // the background-task paths exist on Android only
});
afterAll(() => { (Platform as { OS: string }).OS = "ios"; });

it("the switch is OFF unless the bundle was built with EXPO_PUBLIC_PUSH=1", () => {
  expect(process.env.EXPO_PUBLIC_PUSH).toBeUndefined();
  expect(pushOn()).toBe(false);
});

it("Android background task: never defined at load when OFF (a delivered push runs no app code)", () => {
  const os = Platform.OS;
  (Platform as { OS: string }).OS = "android";
  const load = (on: boolean) => {
    let calls = -1;
    jest.isolateModules(() => {
      jest.doMock("../lib/push/switch", () => ({ pushOn: () => on }));
      (require("react-native").Platform as { OS: string }).OS = "android";      // this registry's own Platform
      const tm = require("expo-task-manager") as { defineTask: jest.Mock };   // and its own mock
      require("../lib/push/PushRoot");
      calls = tm.defineTask.mock.calls.length;
    });
    return calls;
  };
  const off = load(false), on = load(true);   // on: the control, so the OFF check can fail
  jest.dontMock("../lib/push/switch");
  (Platform as { OS: string }).OS = os;
  expect(off).toBe(0);
  expect(on).toBe(1);
});

describe("no registration, permission, token or challenge answer — whatever is on the phone", () => {
  it("granted OS permission + cached token + stored binding secret: registerNow reads nothing and sends nothing", async () => {
    mockKv.set("push.installation", "33333333-3333-4333-8333-333333333333"); mockKv.set("push.secret", SECRET);
    await registerNow();
    expect(nativeCalls()).toBe(0);
    expect(mockRpc).not.toHaveBeenCalled();
  });
  it("the 'meaningful moment' prompt (after a booking or a game) never asks the OS", async () => {
    await askForPushAtMoment();
    expect(native.permission).not.toHaveBeenCalled();
    expect(native.ask).not.toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalled();
  });
  it("a possession challenge for THIS installation is not answered", async () => {
    mockKv.set("push.installation", "33333333-3333-4333-8333-333333333333"); mockKv.set("push.secret", SECRET);
    await onProof({ v: 1, t: "v", i: "33333333-3333-4333-8333-333333333333", n: "ab".repeat(32) }, "A");
    expect(mockRpc).not.toHaveBeenCalled();
  });
});

describe("PushRoot OFF: no listener, handler, task or cold-start tap; an earlier build's binding is retired", () => {
  it("launch with an earlier build's binding and background task: forget sent with that secret, secret removed, task unregistered; nothing else", async () => {
    mockKv.set("push.installation", "33333333-3333-4333-8333-333333333333"); mockKv.set("push.secret", SECRET);
    await render(<PushRoot />);
    await act(flush);
    expect(mockRpc.mock.calls.map((c) => c[0])).toEqual(["forget_push_device"]);
    expect(mockRpc.mock.calls[0][1]).toEqual({ p_installation: "33333333-3333-4333-8333-333333333333", p_device_secret: SECRET });
    expect(mockKv.has("push.secret")).toBe(false);
    expect(mockKv.has("push.forget")).toBe(false);                 // acknowledged: nothing left pending
    expect(mockTask.unregisterTaskAsync).toHaveBeenCalledTimes(1);
    for (const f of ["setNotificationHandler", "addNotificationReceivedListener", "addNotificationResponseReceivedListener", "addPushTokenListener", "getLastNotificationResponseAsync", "registerTaskAsync", "setNotificationChannelAsync"] as const)
      expect(mockN[f]).not.toHaveBeenCalled();
    expect(nativeCalls()).toBe(0);
  });
  it("restart with nothing stored and no task: no network, nothing native", async () => {
    mockTask.isTaskRegisteredAsync.mockResolvedValueOnce(false);
    await render(<PushRoot />);
    await act(flush);
    expect(mockRpc).not.toHaveBeenCalled();
    expect(mockTask.unregisterTaskAsync).not.toHaveBeenCalled();
    expect(nativeCalls()).toBe(0);
  });
  it("offline at launch: the forget stays pending (secret no longer current) and is sent at a later launch", async () => {
    mockKv.set("push.installation", "33333333-3333-4333-8333-333333333333"); mockKv.set("push.secret", SECRET);
    mockRpc.mockImplementationOnce(async () => { throw new Error("Network request failed"); });
    await retireWhenOff();
    expect(mockKv.has("push.secret")).toBe(false);
    expect(mockKv.has("push.forget")).toBe(true);
    await retireWhenOff();                                          // next launch
    expect(mockKv.has("push.forget")).toBe(false);
    expect(mockRpc.mock.calls.every((c) => c[0] === "forget_push_device")).toBe(true);
  });
  it("account switch and sign-out while OFF: still nothing registered", async () => {
    const view = await render(<PushRoot />);
    await act(flush);
    mockRpc.mockClear();
    mockSession.current = { status: "signed-in", session: { user: { id: "B" } } }; setSignedIn("B"); nextCacheGeneration();
    await view.rerender(<PushRoot />); await act(flush);
    mockSession.current = { status: "signed-out" }; setSignedIn(null); nextCacheGeneration();
    await view.rerender(<PushRoot />); await act(flush);
    expect(mockRpc.mock.calls.filter((c) => c[0] !== "forget_push_device")).toEqual([]);
    expect(nativeCalls()).toBe(0);
  });
});

it("static audit: every path to the OS permission, a token, registration or a challenge answer passes the switch", () => {
  const root = join(__dirname, "..");
  const hits: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (["node_modules", "__tests__", "e2e", "scripts"].includes(f)) continue;
    if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(f)) { const s = readFileSync(p, "utf8");
      if (/nativePush\.(ask|token)\(|registerNow\(\)|askForPushAtMoment\(\)|confirmToken\(|register_push_device|confirm_push_token|addNotification|setNotificationHandler|registerTaskAsync|defineTask\(/.test(s)) hits.push(relative(root, p)); } } };
  for (const d of ["app", "components", "lib"]) walk(join(root, d));
  // each of these files was read: their calls sit behind pushOn() (PushRoot: registerNow, onProof, the task, PushRootOn;
  // prompt: askForPushAtMoment; notifications screen: the OFF page) or are the call sites of those guarded functions
  // (13 Dec: the explanation card, components/PushExplainer, calls askForPushAtMoment at the booking and game moments;
  // it renders only when pushExplainerDue() is true, which needs pushOn()); device.ts is the queue PushRoot drives
  // (lib/crash.ts only lists function NAMES for scrubbing crash-report URLs; it calls nothing)
  expect(hits.sort()).toEqual(["app/notifications.tsx", "components/PushExplainer.tsx", "lib/crash.ts", "lib/push/PushRoot.tsx", "lib/push/device.ts", "lib/push/prompt.ts"]);
});

describe("push OFF cleanup never claims what did not happen (WS2, 8 Dec)", () => {
  it.each([
    ["a server error", async () => ({ data: null, error: { message: "internal", code: "XX000" } })],
    ["an unexpected answer", async () => ({ data: "maybe", error: null })],
    ["an empty answer", async () => ({ data: null, error: null })],
  ])("%s: the forget stays pending (never 'removed'), and is sent again later", async (_l, answer) => {
    mockKv.set("push.installation", "33333333-3333-4333-8333-333333333333"); mockKv.set("push.secret", SECRET);
    mockRpc.mockImplementationOnce(answer as never);
    await retireWhenOff();
    expect(mockKv.has("push.secret")).toBe(false);          // no longer this phone's current binding
    expect(mockKv.has("push.forget")).toBe(true);           // but NOT forgotten: kept until the server says so
    await retireWhenOff();
    expect(mockKv.has("push.forget")).toBe(false);          // 'forgotten' on the retry
  });

  it("the server says 'stale' (the binding was already replaced or removed): done, nothing left pending", async () => {
    mockKv.set("push.installation", "33333333-3333-4333-8333-333333333333"); mockKv.set("push.secret", SECRET);
    mockRpc.mockImplementationOnce(async () => ({ data: "stale", error: null }));
    await retireWhenOff();
    expect(mockKv.has("push.forget")).toBe(false);
  });

  it("returning to the app after a long suspension retries a pending forget; nothing else is called", async () => {
    mockKv.set("push.installation", "33333333-3333-4333-8333-333333333333"); mockKv.set("push.secret", SECRET);
    mockRpc.mockImplementationOnce(async () => { throw new Error("Network request failed"); });
    const { AppState } = require("react-native");
    const listeners: Array<(s: string) => void> = [];
    const spy = jest.spyOn(AppState, "addEventListener").mockImplementation(((_e: string, fn: (s: string) => void) => { listeners.push(fn); return { remove: jest.fn() }; }) as never);
    await render(<PushRoot />);
    await act(flush);
    expect(mockKv.has("push.forget")).toBe(true);
    await act(async () => { listeners.forEach((f) => f("active")); await flush(); });
    expect(mockKv.has("push.forget")).toBe(false);
    expect(mockRpc.mock.calls.every((c) => c[0] === "forget_push_device")).toBe(true);
    expect(nativeCalls()).toBe(0);
    spy.mockRestore();
  });

  it("several accounts used this phone: one installation, one binding; its forget needs no session and is sent whoever is signed in", async () => {
    mockKv.set("push.installation", "33333333-3333-4333-8333-333333333333"); mockKv.set("push.secret", SECRET);
    setSignedIn(null);
    await retireWhenOff();
    expect(mockRpc.mock.calls.map((c) => c[0])).toEqual(["forget_push_device"]);
    expect(mockKv.has("push.forget")).toBe(false);
  });

  it("cleared storage (reinstall without keychain): nothing stored, nothing sent; the server's orphan row is never delivered to (delivery OFF, lease 30 days)", async () => {
    await retireWhenOff();
    expect(mockRpc).not.toHaveBeenCalled();
  });
});

// 18 Dec (Paul: push off in the closed test): the closed-test binary turns push off by its own channel, whatever the
// shared EAS environment puts in the bundle; the guards accept the push switch for the closed test only while this holds
describe("closed-test push gate", () => {
  const was = process.env.EXPO_PUBLIC_PUSH;
  afterEach(() => { if (was === undefined) delete process.env.EXPO_PUBLIC_PUSH; else process.env.EXPO_PUBLIC_PUSH = was; });
  it("EXPO_PUBLIC_PUSH=1 on the closedtest channel: off", () => {
    process.env.EXPO_PUBLIC_PUSH = "1";
    expect(pushOn("closedtest")).toBe(false);
  });
  it("EXPO_PUBLIC_PUSH=1 on the staging channel, or with no channel: on, as before", () => {
    process.env.EXPO_PUBLIC_PUSH = "1";
    expect(pushOn("staging")).toBe(true);
    expect(pushOn(null)).toBe(true);
  });
  it("switch unset: off on every channel", () => {
    delete process.env.EXPO_PUBLIC_PUSH;
    for (const c of ["closedtest", "staging", null]) expect(pushOn(c)).toBe(false);
  });
});
