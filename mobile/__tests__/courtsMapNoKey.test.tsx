/** A device where the map is unavailable (13 Dec: no platform needs a key any more; this keeps the rule) never renders it: no Map choice,
 *  and a remembered "map" opens the list. */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(async () => ({ data: [], error: null })), from: jest.fn(() => ({ select: () => ({ eq: async () => ({ data: [], error: null }), in: async () => ({ data: [], error: null }), order: async () => ({ data: [], error: null }) }) })), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/courts", useLocalSearchParams: () => ({}), useFocusEffect: jest.fn() }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-out" }) }));
jest.mock("../lib/mapAvailability", () => ({ mapAvailability: () => ({ ok: false, reason: "no key" }) }));
const mockStore = new Map<string, string>([["matchslot.courts.view.v1", "map"]]);
jest.mock("expo-secure-store", () => ({ getItemAsync: async (k: string) => mockStore.get(k) ?? null, setItemAsync: async (k: string, v: string) => { mockStore.set(k, v); } }));
import { act, render, screen } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Courts from "../app/(tabs)/courts";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { __maps } = require("@maplibre/maplibre-react-native");

it("no Map choice, no map mounted, even with 'map' remembered", async () => {
  await render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })}><Courts /></QueryClientProvider>);
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  expect(screen.queryByTestId("courts-view")).toBeNull();
  expect(screen.queryByTestId("rn-map")).toBeNull();
  expect(__maps.mounts).toBe(0);
});
