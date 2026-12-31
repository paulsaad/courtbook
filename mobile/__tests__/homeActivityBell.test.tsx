/**
 * Home header icons (device test 5 Dec, decision: Bell and Messages, side by side, top right):
 * - Bell: general notifications, never chat messages; opens Activity.
 * - Messages: unread CONVERSATIONS (games the player can chat in), opens the inbox.
 * Independent red counts, no double counting, both visible at zero; per account; signed out: none.
 * Also the Home slogan stays on one line (iPhone test, 5 Dec).
 */
// after Main (#199): both numbers from unread_notice_counts() → { notices, messages } (membership decided on the server)
const mockState = { bell: 0, messages: 0 };
const mockFrom = jest.fn();
const mockRpc = jest.fn(async (fn: string) => (fn === "unread_notice_counts" ? { data: { notices: mockState.bell, messages: mockState.messages }, error: null } : { data: null, error: null }));
jest.mock("../lib/supabase", () => ({ supabase: { from: (...a: unknown[]) => (mockFrom as (...x: unknown[]) => unknown)(...a), rpc: (...a: unknown[]) => (mockRpc as (...x: unknown[]) => unknown)(...a) } }));
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) }, useFocusEffect: () => {} }));
const mockUser = { id: "amira" as string | null };
jest.mock("../lib/session", () => ({ useSession: () => (mockUser.id ? { status: "signed-in", session: { user: { id: mockUser.id } } } : { status: "signed-out", session: null }) }));
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { HomeHeaderIcons } from "../components/ActivityBell";
import { HomeBrand } from "../components/Brand";
import { unreadKey } from "../lib/activity";

async function show(o: { bell?: number; messages?: number } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const fresh = { updatedAt: Date.now() + 864e5 };
  if (o.bell !== undefined || o.messages !== undefined) qc.setQueryData(unreadKey, { notices: o.bell ?? 0, messages: o.messages ?? 0 }, fresh);
  const r = await render(<QueryClientProvider client={qc}><HomeHeaderIcons /></QueryClientProvider>);
  return { qc, r };
}
beforeEach(() => { mockPush.mockClear(); mockFrom.mockClear(); mockRpc.mockClear(); mockUser.id = "amira"; mockState.bell = 0; mockState.messages = 0; });

it("both icons, each with its own count; Bell opens Activity, Messages opens the inbox", async () => {
  await show({ bell: 2, messages: 2 });
  expect(screen.getByLabelText("Notifications, 2 unread")).toBeTruthy();
  expect(screen.getByLabelText("Messages, 2 unread conversations")).toBeTruthy();
  expect(screen.getByTestId("home-activity-bell-badge")).toHaveTextContent("2");
  expect(screen.getByTestId("home-messages-badge")).toHaveTextContent("2");
  await fireEvent.press(screen.getByTestId("home-activity-bell"));
  expect(mockPush).toHaveBeenCalledWith("/activity");
  await fireEvent.press(screen.getByTestId("home-messages"));
  expect(mockPush).toHaveBeenCalledWith("/messages");
});

it("nothing unread: both icons stay, no red badge", async () => {
  await show({ bell: 0, messages: 0 });
  expect(screen.getByTestId("home-activity-bell")).toBeTruthy();
  expect(screen.getByTestId("home-messages")).toBeTruthy();
  expect(screen.queryByTestId("home-activity-bell-badge")).toBeNull();
  expect(screen.queryByTestId("home-messages-badge")).toBeNull();
  expect(screen.getByLabelText("Notifications")).toBeTruthy();
  expect(screen.getByLabelText("Messages")).toBeTruthy();
});

it("each icon shows its own server number: a chat message is never also a bell notice", async () => {
  await show({ bell: 0, messages: 1 });
  expect(screen.getByTestId("home-messages-badge")).toHaveTextContent("1");
  expect(screen.queryByTestId("home-activity-bell-badge")).toBeNull();
});

it("before the server has answered: no number on either icon (unknown is not zero)", async () => {
  mockRpc.mockImplementationOnce(() => new Promise(() => {}) as never);
  await show();
  expect(screen.queryByTestId("home-activity-bell-badge")).toBeNull();
  expect(screen.queryByTestId("home-messages-badge")).toBeNull();
  expect(screen.getByLabelText("Messages")).toBeTruthy();
});

it("many unread: capped at 99+", async () => {
  await show({ bell: 140, messages: 0 });
  expect(screen.getByText("99+")).toBeTruthy();
});

it("signed out: no icons (both need an account)", async () => {
  mockUser.id = null;
  await show();
  expect(screen.queryByTestId("home-header-icons")).toBeNull();
});

it("account switch: the counts are the new account's own (the shared cache is cleared on a switch)", async () => {
  const { qc, r } = await show({ bell: 2, messages: 1 });
  qc.clear(); mockUser.id = "karim";                 // what SessionProvider does when the person changes
  const fresh = { updatedAt: Date.now() + 864e5 };
  qc.setQueryData(unreadKey, { notices: 0, messages: 0 }, fresh);
  await r.rerender(<QueryClientProvider client={qc}><HomeHeaderIcons /></QueryClientProvider>);
  expect(screen.queryByTestId("home-activity-bell-badge")).toBeNull();
  expect(screen.queryByTestId("home-messages-badge")).toBeNull();
});

it("back in the foreground: both counts are read again at once, even if read moments ago", async () => {
  mockState.bell = 3; mockState.messages = 1;
  await show({ bell: 1, messages: 0 });
  expect(mockRpc).not.toHaveBeenCalled();
  await act(async () => { focusManager.setFocused(false); });
  await act(async () => { focusManager.setFocused(true); });
  expect(await screen.findByLabelText("Notifications, 3 unread")).toBeTruthy();
  expect(await screen.findByLabelText("Messages, 1 unread conversation")).toBeTruthy();
  focusManager.setFocused(undefined);
});

it("the Home slogan is one row that never wraps, with its text growth capped", async () => {
  await render(<HomeBrand />);
  const { StyleSheet } = jest.requireActual("react-native");
  expect(StyleSheet.flatten(screen.getByTestId("home-slogan").props.style).flexWrap).toBe("nowrap");
  // A+ (shared spec §2/§8): the lockup is artwork and keeps its size at every text size
  for (const w of ["FIND", "BOOK", "PLAY"]) expect(screen.getByText(w).props.maxFontSizeMultiplier).toBe(1);
});
