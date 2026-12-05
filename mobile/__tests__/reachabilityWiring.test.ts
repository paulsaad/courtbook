/**
 * iPhone 11, 5 Dec: the app's reachability probe is configured (our own server) before NetInfo reports anything, and a
 * request that fails does not by itself take React Query (and so the offline bar) offline.
 */
const order: string[] = [];
const mockConfigure = jest.fn((c: unknown) => { order.push("configure"); return c; });
jest.mock("@react-native-community/netinfo", () => ({ __esModule: true, default: { configure: (c: unknown) => mockConfigure(c), addEventListener: () => { order.push("listen"); return () => {}; }, refresh: jest.fn() } }));
jest.mock("../lib/supabase", () => ({ supabaseOrigin: "https://abc.supabase.co", supabaseAnonKey: "anon" }));
jest.mock("../lib/authRecovery", () => ({ recoverFromAuthFailure: jest.fn() }));
import { onlineManager } from "@tanstack/react-query";
import { makeQueryClient, wireAppLifecycle } from "../lib/query";

it("configures the probe to ask our server, before listening", () => {
  wireAppLifecycle();
  expect(order).toEqual(["configure", "listen"]);
  expect(mockConfigure.mock.calls[0][0]).toMatchObject({ reachabilityUrl: "https://abc.supabase.co/auth/v1/health" });
});

it("a failed request does not take the app offline", async () => {
  const qc = makeQueryClient();
  expect(onlineManager.isOnline()).toBe(true);
  await expect(qc.fetchQuery({ queryKey: ["x"], retry: false, queryFn: async () => { throw new TypeError("Network request failed"); } })).rejects.toBeTruthy();
  expect(onlineManager.isOnline()).toBe(true);
});
