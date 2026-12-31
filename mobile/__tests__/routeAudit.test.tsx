/** Route audit (7 Dec): states found missing or untested in scripts/route-audit.mjs. */
// push ON for these tests (0.8.0 core ships with push OFF: lib/push/switch, pushOff.test.ts)
jest.mock("../lib/push/switch", () => ({ pushOn: () => true }));
const mockPermission = { current: "granted" as string };
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } } }));
const mockRedirect = jest.fn();
jest.mock("expo-router", () => ({ router: { push: jest.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({ id: "g-1" }),
  Redirect: (p: { href: unknown }) => { mockRedirect(p.href); return null; } }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../lib/push/native", () => ({ nativePush: { permission: async () => mockPermission.current, available: () => true, ask: async () => "denied" } }));
jest.mock("../lib/push/PushRoot", () => ({ registerNow: jest.fn() }));
import { act, render, screen } from "@testing-library/react-native";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import Notifications from "../app/notifications";
import MatchLink from "../app/match/[id]";

const rpc = supabase.rpc as jest.Mock;
afterEach(async () => { await act(async () => { onlineManager.setOnline(true); }); });

it("Notifications opened offline: 'You're offline', not an endless Loading; it loads on reconnect", async () => {
  rpc.mockResolvedValue({ data: [{ messages: true, games: true, bookings: true }], error: null });
  await act(async () => { onlineManager.setOnline(false); });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(<QueryClientProvider client={qc}><Notifications /></QueryClientProvider>);
  expect(await screen.findByText("You're offline")).toBeTruthy();
  expect(rpc).not.toHaveBeenCalled();
  await act(async () => { onlineManager.setOnline(true); });
  expect(await screen.findByTestId("push-pref-messages")).toBeTruthy();
});

it("matchslot://match/<id> (the reserved deep link) opens the Game screen for that id", async () => {
  await render(<MatchLink />);
  expect(mockRedirect).toHaveBeenCalledWith({ pathname: "/game/[id]", params: { id: "g-1" } });
});
