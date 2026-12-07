/**
 * Push diagnostics (lib/push/diagnostics.ts): synthetic payloads through the app's REAL handlers (PushRoot.onForeground,
 * onSync, taps.handleTap, tray). Only the native layer (badge, tray list) and the router are replaced. Nothing reaches
 * a provider or the server: the supabase client is a spy that must never be called.
 */
jest.mock("../lib/push/native", () => ({ notifications: () => null, nativePush: {
  permission: jest.fn(), token: jest.fn(), available: () => true, platform: () => "android",
  presented: async () => [], dismiss: async () => {}, dismissAll: async () => {}, setBadge: async () => true } }));
const mockRpc = jest.fn();
const mockFrom = jest.fn();
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a), from: (...a: unknown[]) => mockFrom(...a), auth: { getSession: jest.fn() } } }));
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { extra: { eas: { projectId: "p" } } } } }));
jest.mock("expo-application", () => ({ nativeApplicationVersion: "0.8.0", nativeBuildVersion: "19" }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "inst-1" }));
jest.mock("expo-secure-store", () => ({ getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} }));
jest.mock("../lib/connectivityLive", () => ({ connectivity: { subscribeReachable: () => () => {} } }));
import { diagnosticsState, injectReceived, injectTap, payloadOf } from "../lib/push/diagnostics";
import { setSignedIn } from "../lib/push/PushRoot";
import { __setTrayDeps, resetTray, setAccount } from "../lib/push/tray";
import { __resetTaps } from "../lib/push/taps";
import { onScreen } from "../lib/push/onScreen";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
const G1 = "11111111-0000-4000-8000-0000000000a1";
let badges: number[]; let dismissed: string[]; let presented: { identifier: string; data: unknown }[];
const nav = jest.fn();

beforeEach(() => {
  badges = []; dismissed = []; presented = []; nav.mockReset(); mockRpc.mockReset(); mockFrom.mockReset(); __resetTaps();
  __setTrayDeps({ presented: async () => presented, dismiss: async (id) => { dismissed.push(id); }, dismissAll: async () => { dismissed.push("*"); }, setBadge: async (n) => { badges.push(n); return true; } });
  setSignedIn(A); setAccount(A); onScreen.setChat(null); onScreen.setGame(null);
});
afterEach(() => { expect(mockRpc).not.toHaveBeenCalled(); expect(mockFrom).not.toHaveBeenCalled(); });

test("chat, game and booking pushes for this account show a banner and ask for a count read", async () => {
  const refresh = jest.fn();
  for (const i of [{ kind: "chat", match: G1, seq: 3, owner: A }, { kind: "game", id: "n1", rev: 1, match: G1, owner: A }, { kind: "booking", id: "n2", rev: 1, booking: "00000000-0000-4000-8000-0000000000b1", owner: A }] as const) {
    expect(await injectReceived(i, A, refresh)).toEqual({ shown: true });
  }
  expect(refresh).toHaveBeenCalledTimes(3);
});

test("suppression: the chat on screen, a join request for the game on screen, any sync", async () => {
  onScreen.setChat(G1); onScreen.setGame(G1);
  expect((await injectReceived({ kind: "chat", match: G1, seq: 1, owner: A }, A)).shown).toBe(false);
  expect((await injectReceived({ kind: "game", id: "n1", rev: 1, match: G1, owner: A }, A)).shown).toBe(false);
  expect((await injectReceived({ kind: "sync", owner: A, g: 1, badge: 0 }, A)).shown).toBe(false);
});

test("out-of-order badge generations: an older sync never overwrites a newer badge", async () => {
  await injectReceived({ kind: "sync", owner: A, g: 5, badge: 3 }, A);
  await injectReceived({ kind: "sync", owner: A, g: 4, badge: 9 }, A);
  expect(badges).toEqual([3]);
  expect(diagnosticsState().tray).toEqual({ account: A, written: 5, accepted: 5 });
});

test("older and newer notice revisions: a clear for rev 1 removes the rev-1 notification, never a newer rev 2", async () => {
  presented = [{ identifier: "x1", data: payloadOf({ kind: "game", id: "n1", rev: 1, match: G1, owner: A }) }, { identifier: "x2", data: payloadOf({ kind: "game", id: "n9", rev: 2, match: G1, owner: A }) }];
  await injectReceived({ kind: "sync", owner: A, g: 6, badge: 1, clear: [{ n: "n1", r: 1 }, { n: "n9", r: 1 }] }, A);
  expect(dismissed).toEqual(["x1"]);
});

test("foreign account: no banner, no badge, no count read, no clear", async () => {
  const refresh = jest.fn();
  presented = [{ identifier: "x1", data: payloadOf({ kind: "game", id: "n1", rev: 1, match: G1, owner: A }) }];
  expect((await injectReceived({ kind: "game", id: "n5", rev: 1, match: G1, owner: B }, A, refresh)).shown).toBe(false);
  await injectReceived({ kind: "sync", owner: B, g: 99, badge: 42, clear: [{ n: "n1", r: 5 }] }, A);
  expect(refresh).not.toHaveBeenCalled(); expect(badges).toEqual([]); expect(dismissed).toEqual([]);
});

test("after a switch to B, A's delayed sync and pushes do nothing on B's phone state", async () => {
  await injectReceived({ kind: "sync", owner: A, g: 5, badge: 3 }, A);
  setSignedIn(B); await resetTray(B);
  badges = [];
  await injectReceived({ kind: "sync", owner: A, g: 6, badge: 7 }, B);
  expect(badges).toEqual([]);
  expect(diagnosticsState().tray.account).toBe(B);
});

test("malformed payloads: no banner, no badge, tap goes Home only", async () => {
  for (const raw of [null, "x", { v: "1", t: "n", p: A }, { v: "2", t: "c", m: G1, s: "1", p: A, g: "1" }, { v: "1", t: "r", p: A, g: "1", badge: "1", clear: "{bad" }]) {
    expect((await injectReceived({ kind: "malformed", raw }, A)).shown).toBe(false);
  }
  expect(badges).toEqual([]);
  expect(injectTap({ kind: "malformed", raw: { v: "1" } }, A, nav).target).toEqual({ pathname: "/" });
});

test("taps navigate to the right screen; a duplicate response navigates once", () => {
  const chat = injectTap({ kind: "chat", match: G1, seq: 1, owner: A }, A, nav);
  expect(nav).toHaveBeenLastCalledWith(chat.target);
  expect(String(JSON.stringify(chat.target))).toContain(G1);
  injectTap({ kind: "booking", id: "n3", rev: 1, booking: "00000000-0000-4000-8000-0000000000b1", owner: A }, A, nav);
  expect(nav).toHaveBeenLastCalledWith({ pathname: "/booking/[id]", params: { id: "00000000-0000-4000-8000-0000000000b1" } });
  expect(injectTap({ kind: "chat", match: G1, seq: 1, owner: A }, A, nav, chat.response).target).toBeNull();
  expect(nav).toHaveBeenCalledTimes(2);
});

test("a tap on another account's notification opens Home, never the content", () => {
  injectTap({ kind: "booking", id: "n3", rev: 1, booking: "00000000-0000-4000-8000-0000000000b1", owner: B }, A, nav);
  expect(nav).toHaveBeenLastCalledWith({ pathname: "/" });
});
