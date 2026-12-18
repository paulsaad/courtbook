/**
 * 18 Dec (WS4): coaching screens say what is happening. Offline before the first answer: "You're offline", never an
 * endless spinner. A failed read: the reason in words and Try again (a lost connection is not "removed").
 */
const mockRpc = jest.fn();
const mockFrom = jest.fn();
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a), from: (...a: unknown[]) => mockFrom(...a) } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn(), back: jest.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({ id: "l-1" }) }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "u-coach" } } }) }));
jest.mock("../lib/days", () => ({ useToday: () => "2026-12-20" }));
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { render, screen } from "@testing-library/react-native";
import Today from "../app/coach-ws/today";
import LessonPage from "../app/coach-lesson/[id]";
import { WORDS } from "../lib/coach/contract";

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const wrap = (el: React.ReactElement) => <SafeAreaProvider initialMetrics={METRICS}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{el}</QueryClientProvider></SafeAreaProvider>;
const table = (answer: { data: unknown; error: unknown }) => {
  const q: Record<string, unknown> = {};
  for (const k of ["select", "eq", "is", "overlaps", "order", "gte", "limit"]) q[k] = () => q;
  q.then = (r: (v: unknown) => unknown) => Promise.resolve(answer).then(r);
  return q;
};
afterEach(() => onlineManager.setOnline(true));

it("offline before the first answer: Today says so instead of spinning", async () => {
  onlineManager.setOnline(false);
  mockFrom.mockImplementation(() => table({ data: [], error: null }));
  await render(wrap(<Today />));
  expect(await screen.findByTestId("coach-offline")).toBeTruthy();
});

it("a lesson that cannot be read for want of a connection: the reason and Try again, not 'removed'", async () => {
  mockFrom.mockImplementation(() => table({ data: null, error: { message: "TypeError: Network request failed" } }));
  await render(wrap(<LessonPage />));
  expect((await screen.findByTestId("lesson-gone")).props.children).toBe(WORDS.network);
  expect(screen.getByText("Try again")).toBeTruthy();
});
