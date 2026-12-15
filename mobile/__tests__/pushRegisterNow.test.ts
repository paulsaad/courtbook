/**
 * registerNow (overnight review §4.2): the owner is captured before the permission and token are read; an account
 * change during those awaits sends nothing; permission turned off unbinds; badges apply only for the owner.
 */
// push ON for these tests (0.8.0 core ships with push OFF: lib/push/switch, pushOff.test.ts)
jest.mock("../lib/push/switch", () => ({ pushOn: () => true }));
jest.mock("../lib/push/native", () => ({ notifications: () => null, nativePush: {
  permission: jest.fn(), token: jest.fn(), available: () => true, platform: () => "ios",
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
import { badgeTask, registerNow, setSignedIn, onSync } from "../lib/push/PushRoot";
import { __setTrayDeps, setAccount, trayAccount } from "../lib/push/tray";

const mockNative = (jest.requireMock("../lib/push/native") as { nativePush: { permission: jest.Mock; token: jest.Mock } }).nativePush;
const SA = "a".repeat(64);
const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
let badges: number[] = [];
beforeEach(() => {
  mockKv.clear(); mockRpc.mockReset(); mockNative.permission.mockReset(); mockNative.token.mockReset(); badges = [];
  __setTrayDeps({ presented: async () => [], dismiss: async () => {}, dismissAll: async () => {}, setBadge: async (n) => { badges.push(n); return true; } });
  setSignedIn("A"); setAccount("A");
});

it("the account changes while the token is being read: nothing is sent", async () => {
  let giveToken!: (t: string) => void;
  mockNative.permission.mockResolvedValue("granted");
  mockNative.token.mockReturnValue(new Promise((r) => { giveToken = r; }));
  const run = registerNow(); await flush();
  setSignedIn("B"); nextCacheGeneration(); setAccount("B");          // switch during token acquisition
  giveToken("ExponentPushToken[x]"); await run;
  expect(mockRpc).not.toHaveBeenCalled();
});

it("the account changes while the permission is being read: nothing is sent", async () => {
  let givePerm!: (p: string) => void;
  mockNative.permission.mockReturnValue(new Promise((r) => { givePerm = r; }));
  mockNative.token.mockResolvedValue("ExponentPushToken[x]");
  const run = registerNow(); await flush();
  setSignedIn(null); nextCacheGeneration(); setAccount(null);
  givePerm("granted"); await run;
  expect(mockRpc).not.toHaveBeenCalled();
});

it("offline during token acquisition (no token): nothing sent; tried again at the next trigger", async () => {
  mockNative.permission.mockResolvedValue("granted");
  mockNative.token.mockResolvedValue(null);
  await registerNow();
  expect(mockRpc).not.toHaveBeenCalled();
});

it("permission turned off in the phone's settings: the stored binding is forgotten (the in-app counts are untouched)", async () => {
  mockKv.set("push.secret", SA);
  mockNative.permission.mockResolvedValue("denied");
  mockRpc.mockResolvedValue({ data: "forgotten", error: null });
  await registerNow(); await flush();
  expect(mockRpc).toHaveBeenCalledWith("forget_push_device", { p_installation: "inst-1", p_device_secret: SA });
  expect(mockRpc.mock.calls.some((c) => c[0] === "register_push_device")).toBe(false);
  expect(mockKv.has("push.forget")).toBe(false);
});

it("PQ-24 refused at first, allowed later in the phone's settings: the next return to the app binds this phone and sets the badge (no reinstall)", async () => {
  mockNative.permission.mockResolvedValueOnce("denied").mockResolvedValue("granted");
  mockNative.token.mockResolvedValue("ExponentPushToken[x]");
  mockRpc.mockImplementation((fn: string) => Promise.resolve(fn === "register_push_device" ? { data: { device_secret: SA, badge: 4, g: 1 }, error: null } : { data: "stale", error: null }));
  await registerNow(); await flush();                                   // refused: nothing bound, no badge
  expect(mockRpc.mock.calls.some((c) => c[0] === "register_push_device")).toBe(false);
  expect(badges).toEqual([]);
  await registerNow(); await flush();                                   // the app comes back to the front after Settings
  expect(mockRpc.mock.calls.filter((c) => c[0] === "register_push_device")).toHaveLength(1);
  expect(badges).toEqual([4]);
});

it("a bind applies its badge for the owner; a switch before the answer: no badge, and the binding is forgotten", async () => {
  mockNative.permission.mockResolvedValue("granted");
  mockNative.token.mockResolvedValue("ExponentPushToken[x]");
  let answer!: (v: unknown) => void;
  mockRpc.mockImplementation((fn: string) => (fn === "register_push_device" ? new Promise((r) => { answer = r; }) : Promise.resolve({ data: "forgotten", error: null })));
  const run = registerNow(); await flush();
  setSignedIn("B"); nextCacheGeneration(); setAccount("B");
  answer({ data: { device_secret: SA, badge: 7, g: 3 }, error: null }); await run; await flush();
  expect(badges).toEqual([]);
  expect(mockRpc).toHaveBeenCalledWith("forget_push_device", { p_installation: "inst-1", p_device_secret: SA });
  expect(mockKv.has("push.secret")).toBe(false);
});

it("syncs (foreground or the Android background task) apply only to the signed-in account", async () => {
  await onSync({ v: 1, t: "r", p: "B", g: 5, badge: 4, clear: [] }, "A");
  await onSync({ v: 1, t: "r", p: "A", g: 5, badge: 4, clear: [] }, "B");
  expect(badges).toEqual([]);
  await onSync({ v: 1, t: "r", p: "A", g: 5, badge: 4, clear: [] }, "A");
  expect(badges).toEqual([4]);
});

it("§19: A's 'denied' permission answer arriving after a switch to B never unbinds B's binding", async () => {
  // A's permission read is slow; meanwhile the person switches to B, notifications are allowed, and B binds.
  let givePermA!: (p: string) => void;
  mockNative.permission.mockReturnValueOnce(new Promise((r) => { givePermA = r; }));
  const runA = registerNow(); await flush();
  setSignedIn("B"); nextCacheGeneration(); setAccount("B");
  mockKv.set("push.secret", SA);                                   // B's binding, stored by B's own registration
  givePermA("denied"); await runA; await flush();                  // A's stale answer
  expect(mockRpc.mock.calls.some((c) => c[0] === "forget_push_device")).toBe(false);
  expect(mockKv.get("push.secret")).toBe(SA);
  expect(mockKv.has("push.forget")).toBe(false);
});

describe("§19 Android background task (badgeTask)", () => {
  const sync = (owner: string, g: number, badge: number) => ({ data: { v: "1", t: "r", p: owner, g: String(g), badge: String(badge), clear: "[]" } });
  it("closed app: the stored session's account gets its badge", async () => {
    setSignedIn(null); setAccount(null);
    await badgeTask(sync("A", 3, 2), async () => "A");
    expect(badges).toEqual([2]);
  });
  it("the owner changes while the stored session is read (sign-out in the opened app): nothing is applied", async () => {
    setSignedIn(null); setAccount(null);
    let give!: (id: string | null) => void;
    const run = badgeTask(sync("A", 4, 7), () => new Promise((r) => { give = r; }));
    await flush();
    nextCacheGeneration(); setAccount(null);                       // the app opened and signed out meanwhile
    give("A"); await run; await flush();
    expect(badges).toEqual([]);
    expect(trayAccount()).toBeNull();
  });
  it("another account signed in meanwhile: A's stale task never sets the tray to A", async () => {
    setSignedIn(null); setAccount(null);
    let give!: (id: string | null) => void;
    const run = badgeTask(sync("A", 5, 9), () => new Promise((r) => { give = r; }));
    await flush();
    setSignedIn("B"); nextCacheGeneration(); setAccount("B");
    give("A"); await run; await flush();
    expect(badges).toEqual([]);
    expect(trayAccount()).toBe("B");
  });
});
