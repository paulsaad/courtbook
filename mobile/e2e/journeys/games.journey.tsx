/**
 * Games journey G2 on the REAL Post a game screen (app/games/post.tsx) and the REAL local database: the booking list
 * offers only the signed-in player's own upcoming bookings; posting from one creates a game linked to it.
 */
jest.mock("../../lib/supabase", () => jest.requireActual("./localSupabase"));
jest.mock("../../lib/session", () => {
  const { useSyncExternalStore } = jest.requireActual("react");
  const L = jest.requireActual("./localSupabase");
  return { useSession: () => { const id = useSyncExternalStore(L.subscribe, L.currentUser); return id ? { status: "signed-in", session: { user: { id }, access_token: "local" } } : { status: "signed-out" }; } };
});
// game writes are switched on only for the two real project URLs (lib/gameActions.ts); the local test API is neither,
// so the journey switches them on explicitly. Every other part of the module is the real one.
jest.mock("../../lib/gameActions", () => ({ ...jest.requireActual("../../lib/gameActions"), GAME_WRITES_AVAILABLE: true }));
const mockParams = { current: {} as Record<string, string> };
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), dismissTo: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/games/post", useLocalSearchParams: () => mockParams.current, useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]) }));

import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Post from "../../app/games/post";
import { signIn } from "./localSupabase";
import { F, dbRows, net } from "./fixtures";

const metrics = { frame: { x: 0, y: 0, width: 393, height: 852 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
beforeEach(() => net.online());
afterEach(() => signIn(null));

test("G2 the booking list holds only A's own bookings; posting from A's booking creates a game linked to it", async () => {
  signIn(F.A);
  mockParams.current = {};
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Post /></QueryClientProvider></SafeAreaProvider>);
  const mine = await screen.findByTestId(`booking-${F.bookingA2}`, {}, { timeout: 15000 });
  expect(screen.queryByTestId(`booking-${F.bookingB}`)).toBeNull();          // B's booking is never offered to A
  await fireEvent.press(mine);
  const submit = await screen.findByTestId("post-submit");
  await waitFor(() => expect(submit.props.accessibilityState?.disabled).not.toBe(true), { timeout: 10000 });
  await fireEvent.press(submit);
  await waitFor(async () => {
    const games = await dbRows<{ booking_id: string; organizer_id: string }>(`matches?booking_id=eq.${F.bookingA2}&select=booking_id,organizer_id`);
    expect(games).toHaveLength(1);
    expect(games[0].organizer_id).toBe(F.A);
  }, { timeout: 15000 });
});
