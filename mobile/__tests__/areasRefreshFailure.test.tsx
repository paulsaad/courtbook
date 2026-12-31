/**
 * Where I play: a failed refresh keeps the saved areas (overnight report Finding 5; GO 1 Dec).
 *
 * React Query keeps a query's data when a refetch fails but sets isError. The screen tested prefs.isError alone, so a
 * refresh that failed (app back in the foreground, reconnect) replaced the player's saved areas and their Remove
 * buttons with an error page. A first load that fails is still the error page with Try again.
 */
jest.setTimeout(20_000);
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/areas", useLocalSearchParams: () => ({}) }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import Areas from "../app/areas";

const rpc = supabase.rpc as jest.Mock;
const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
type Answer = { data: unknown; error: unknown };
const ok = (data: unknown): Answer => ({ data, error: null });
const LOST: Answer = { data: null, error: { message: "Failed to fetch" } };
const NORTH = { governorate: "N", district: null, town: null, label: "North" };
const BEIRUT = { governorate: "B", district: null, town: null, label: "Beirut" };
const prefs = (...areas: unknown[]) => ok({ asked: true, areas, last: null });
const GOVS = ok([{ code: "N", name_en: "North", districts: [] }, { code: "B", name_en: "Beirut", districts: [] }]);
const KEY = ["playing-prefs", "me"];

/** my_playing_prefs answers in turn with `answers` (the last one repeats); the governorates always load. */
function server(...answers: Answer[]) {
  rpc.mockImplementation(async (fn: string) =>
    fn === "my_playing_prefs" ? (answers.length > 1 ? answers.shift()! : answers[0]) : fn === "areas" ? GOVS : ok([]));
}
async function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}><Areas /></QueryClientProvider></SafeAreaProvider>);
  return qc;
}
/** React Query passes cache changes to the screen on a zero-delay timer (notifyManager); let one pass. */
const flushQueryNotifications = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => rpc.mockReset());

it("a refresh that fails keeps the saved areas and their Remove buttons (no error page)", async () => {
  server(prefs(NORTH), LOST);
  const qc = await show();
  expect(await screen.findByTestId("remove-N//")).toBeTruthy();

  await act(async () => { await qc.refetchQueries({ queryKey: KEY }); });
  await waitFor(() => expect(qc.getQueryState(KEY)?.status).toBe("error"));   // the refresh failed in the cache…
  await flushQueryNotifications();                                            // …and the screen has been told
  expect(screen.getByText("North")).toBeTruthy();
  expect(screen.getByTestId("remove-N//")).toBeTruthy();
  expect(screen.getByTestId("areas-add")).toBeTruthy();
  expect(screen.queryByText("Try again")).toBeNull();
});

it("after a failed refresh, the next successful one updates the list normally", async () => {
  server(prefs(NORTH), LOST, prefs(NORTH, BEIRUT));
  const qc = await show();
  expect(await screen.findByTestId("remove-N//")).toBeTruthy();
  await act(async () => { await qc.refetchQueries({ queryKey: KEY }); });     // fails
  await act(async () => { await qc.refetchQueries({ queryKey: KEY }); });     // works, with a second area
  expect(await screen.findByTestId("remove-B//")).toBeTruthy();
  expect(screen.getByTestId("remove-N//")).toBeTruthy();
  expect(screen.queryByText("Try again")).toBeNull();
});

it("a first load that fails is still the error page with Try again, not an empty list", async () => {
  server(LOST);
  await show();
  expect(await screen.findByText("Try again")).toBeTruthy();
  expect(screen.queryByTestId("areas-add")).toBeNull();
  expect(screen.queryByText("No areas yet.")).toBeNull();
});

it("Try again after a failed first load shows the saved areas", async () => {
  server(LOST, prefs(NORTH));
  await show();
  fireEvent.press(await screen.findByText("Try again"));
  expect(await screen.findByTestId("remove-N//")).toBeTruthy();
  expect(screen.getByText("North")).toBeTruthy();
  expect(screen.queryByText("Try again")).toBeNull();
});
