/**
 * Home header icons (device test 5 Dec, decision: Bell and Messages, side by side, top right):
 * - Bell: general notifications, never chat messages; opens Activity.
 * - Messages: unread CONVERSATIONS (games the player can chat in), opens the inbox.
 * Independent red counts, no double counting, both visible at zero; per account; signed out: none.
 * Also the Home slogan stays on one line (iPhone test, 5 Dec).
 */
const mockState = { bell: 0, chats: [] as { match_id: string }[], agenda: [] as unknown[] };
// the bell: select("id", { count, head }).is("read_at", null).neq("kind", "match_message")
// the chats: select("match_id").eq("kind", "match_message").is("read_at", null)
const mockFrom = jest.fn(() => ({ select: (_c: string, o?: { head?: boolean }) => (o?.head
  ? { is: () => ({ neq: async () => ({ count: mockState.bell, error: null }) }) }
  : { eq: () => ({ is: async () => ({ data: mockState.chats, error: null }) }) }) }));
const mockRpc = jest.fn(async (fn: string) => (fn === "my_agenda" ? { data: mockState.agenda, error: null } : { data: null, error: null }));
jest.mock("../lib/supabase", () => ({ supabase: { from: (...a: unknown[]) => (mockFrom as (...x: unknown[]) => unknown)(...a), rpc: (...a: unknown[]) => (mockRpc as (...x: unknown[]) => unknown)(...a) } }));
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) }, useFocusEffect: () => {} }));
const mockUser = { id: "amira" as string | null };
jest.mock("../lib/session", () => ({ useSession: () => (mockUser.id ? { status: "signed-in", session: { user: { id: mockUser.id } } } : { status: "signed-out", session: null }) }));
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { HomeHeaderIcons } from "../components/ActivityBell";
import { HomeBrand } from "../components/Brand";
import { unreadChatsKey, unreadKey } from "../lib/activity";

const game = (id: string, role: string) => ({ kind: "match", id, start_at: "2026-12-07T16:00:00Z", end_at: null, club_name: "Club", club_slug: "c", timezone: "Asia/Beirut", title: "Padel match", status: "open", role });
async function show(o: { bell?: number; chats?: string[]; agenda?: unknown[] } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const fresh = { updatedAt: Date.now() + 864e5 };
  if (o.bell !== undefined) qc.setQueryData(unreadKey, o.bell, fresh);
  if (o.chats !== undefined) qc.setQueryData(unreadChatsKey, o.chats, fresh);
  if (o.agenda !== undefined) qc.setQueryData(["my-agenda"], o.agenda, fresh);
  const r = await render(<QueryClientProvider client={qc}><HomeHeaderIcons /></QueryClientProvider>);
  return { qc, r };
}
beforeEach(() => { mockPush.mockClear(); mockFrom.mockClear(); mockUser.id = "amira"; mockState.bell = 0; mockState.chats = []; mockState.agenda = []; });

it("both icons, each with its own count; Bell opens Activity, Messages opens the inbox", async () => {
  await show({ bell: 2, chats: ["g1", "g2"], agenda: [game("g1", "accepted"), game("g2", "organizer")] });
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
  await show({ bell: 0, chats: [], agenda: [] });
  expect(screen.getByTestId("home-activity-bell")).toBeTruthy();
  expect(screen.getByTestId("home-messages")).toBeTruthy();
  expect(screen.queryByTestId("home-activity-bell-badge")).toBeNull();
  expect(screen.queryByTestId("home-messages-badge")).toBeNull();
  expect(screen.getByLabelText("Notifications")).toBeTruthy();
  expect(screen.getByLabelText("Messages")).toBeTruthy();
});

it("Messages counts conversations the player can open: not pending requests, not games they left", async () => {
  await show({ bell: 0, chats: ["g1", "g2", "g3"], agenda: [game("g1", "accepted"), game("g2", "pending")] });   // g3: not in the agenda (left / hidden)
  expect(screen.getByTestId("home-messages-badge")).toHaveTextContent("1");
  expect(screen.queryByTestId("home-activity-bell-badge")).toBeNull();   // a chat message is never also a bell notice
});

it("many unread: capped at 99+", async () => {
  await show({ bell: 140, chats: [], agenda: [] });
  expect(screen.getByText("99+")).toBeTruthy();
});

it("signed out: no icons (both need an account)", async () => {
  mockUser.id = null;
  await show();
  expect(screen.queryByTestId("home-header-icons")).toBeNull();
});

it("account switch: the counts are the new account's own (the shared cache is cleared on a switch)", async () => {
  const { qc, r } = await show({ bell: 2, chats: ["g1"], agenda: [game("g1", "accepted")] });
  qc.clear(); mockUser.id = "karim";                 // what SessionProvider does when the person changes
  const fresh = { updatedAt: Date.now() + 864e5 };
  qc.setQueryData(unreadKey, 0, fresh); qc.setQueryData(unreadChatsKey, [], fresh); qc.setQueryData(["my-agenda"], [], fresh);
  await r.rerender(<QueryClientProvider client={qc}><HomeHeaderIcons /></QueryClientProvider>);
  expect(screen.queryByTestId("home-activity-bell-badge")).toBeNull();
  expect(screen.queryByTestId("home-messages-badge")).toBeNull();
});

it("back in the foreground: both counts are read again at once, even if read moments ago", async () => {
  mockState.bell = 3; mockState.chats = [{ match_id: "g1" }]; mockState.agenda = [game("g1", "accepted")];
  await show({ bell: 1, chats: [], agenda: [game("g1", "accepted")] });
  expect(mockFrom).not.toHaveBeenCalled();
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
  for (const w of ["FIND", "BOOK", "PLAY"]) expect(screen.getByText(w).props.maxFontSizeMultiplier).toBe(1.3);
});
