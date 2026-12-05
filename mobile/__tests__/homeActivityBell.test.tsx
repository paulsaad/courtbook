/**
 * Activity on Home (device test, 5 Dec — mandatory before pilot): a visible bell top right; a red count only while
 * notices are unread; tap opens Activity; per-account (the cache is cleared on every switch); signed out: no bell.
 * Also the Home slogan stays on one line (iPhone test, 5 Dec).
 */
const mockRows = { current: [] as unknown[] };
const mockFrom = jest.fn(() => ({ select: () => ({ order: () => ({ limit: async () => ({ data: mockRows.current, error: null }) }) }) }));
jest.mock("../lib/supabase", () => ({ supabase: { from: (...a: unknown[]) => (mockFrom as (...x: unknown[]) => unknown)(...a), rpc: jest.fn() } }));
const mockPush = jest.fn();
const mockFocus: (() => void)[] = [];
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) }, useFocusEffect: (cb: () => void) => { mockFocus.push(cb); } }));
const mockUser = { id: "amira" as string | null };
jest.mock("../lib/session", () => ({ useSession: () => (mockUser.id ? { status: "signed-in", session: { user: { id: mockUser.id } } } : { status: "signed-out", session: null }) }));
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { ActivityBell } from "../components/ActivityBell";
import { HomeBrand } from "../components/Brand";
import { activityKey, type Notice } from "../lib/activity";

const n = (id: string, read: boolean): Notice => ({ id, kind: "join_accepted", match_id: "m1", body: "You're in", created_at: "2026-12-05T10:00:00Z", read_at: read ? "2026-12-05T11:00:00Z" : null });
async function show(rows: Notice[] | undefined) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  if (rows) qc.setQueryData(activityKey, rows, { updatedAt: Date.now() + 864e5 });
  const r = await render(<QueryClientProvider client={qc}><ActivityBell /></QueryClientProvider>);
  return { qc, r };
}
beforeEach(() => { mockPush.mockClear(); mockUser.id = "amira"; });

it("unread notices: the bell with a red count; tap opens Activity", async () => {
  await show([n("a", false), n("b", false), n("c", true)]);
  expect(screen.getByTestId("home-activity-badge")).toBeTruthy();
  expect(screen.getByText("2")).toBeTruthy();
  expect(screen.getByLabelText("Activity, 2 unread")).toBeTruthy();
  await fireEvent.press(screen.getByTestId("home-activity-bell"));
  expect(mockPush).toHaveBeenCalledWith("/activity");
});

it("everything read: the bell stays, no red badge", async () => {
  await show([n("a", true)]);
  expect(screen.getByTestId("home-activity-bell")).toBeTruthy();
  expect(screen.queryByTestId("home-activity-badge")).toBeNull();
  expect(screen.getByLabelText("Activity")).toBeTruthy();
});

it("many unread: capped at 99+", async () => {
  await show(Array.from({ length: 50 }, (_, i) => n(`x${i}`, false)).concat(Array.from({ length: 60 }, (_, i) => n(`y${i}`, false))));
  expect(screen.getByText("99+")).toBeTruthy();
});

it("signed out: no bell (Activity needs an account)", async () => {
  mockUser.id = null;
  await show(undefined);
  expect(screen.queryByTestId("home-activity-bell")).toBeNull();
});

it("account switch: the count is the new account's own (the shared cache is cleared on a switch)", async () => {
  const { qc, r } = await show([n("a", false), n("b", false)]);
  expect(screen.getByText("2")).toBeTruthy();
  qc.clear(); mockUser.id = "karim";                 // what SessionProvider does when the person changes
  qc.setQueryData(activityKey, [n("k", true)], { updatedAt: Date.now() + 864e5 });
  await r.rerender(<QueryClientProvider client={qc}><ActivityBell /></QueryClientProvider>);
  expect(screen.queryByTestId("home-activity-badge")).toBeNull();
  expect(screen.queryByText("2")).toBeNull();
});

it("the Home slogan is one row that never wraps, with its text growth capped", async () => {
  await render(<HomeBrand />);
  const { StyleSheet } = jest.requireActual("react-native");
  expect(StyleSheet.flatten(screen.getByTestId("home-slogan").props.style).flexWrap).toBe("nowrap");
  for (const w of ["FIND", "BOOK", "PLAY"]) expect(screen.getByText(w).props.maxFontSizeMultiplier).toBe(1.3);
});

it("back in the foreground: the count is read again at once, even if the last read was moments ago", async () => {
  mockFrom.mockClear();
  mockRows.current = [n("a", false), n("b", false), n("c", false)];
  await show([n("a", false)]);   // fresh in the cache (updatedAt in the future): nothing read yet
  expect(screen.getByText("1")).toBeTruthy();
  expect(mockFrom).not.toHaveBeenCalled();
  await act(async () => { focusManager.setFocused(false); });
  await act(async () => { focusManager.setFocused(true); });
  expect(mockFrom).toHaveBeenCalledWith("notifications");
  expect(await screen.findByText("3")).toBeTruthy();
  focusManager.setFocused(undefined);
});
