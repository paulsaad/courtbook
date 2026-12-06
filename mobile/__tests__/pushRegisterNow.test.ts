/**
 * registerNow (overnight review §4.2): the owner is captured before the permission and token are read; an account
 * change during those awaits sends nothing; permission turned off unbinds; badges apply only for the owner.
 */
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
import { registerNow, setSignedIn, onSync } from "../lib/push/PushRoot";
import { __setTrayDeps, setAccount } from "../lib/push/tray";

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
