/**
 * Messages inbox (device test 5 Dec): every game conversation the player can open, unread first; no message text; a tap
 * opens the chat (which still checks access).
 */
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a), navigate: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/messages" }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
const mockSignedIn = { v: true };
jest.mock("../lib/session", () => ({ useSession: () => (mockSignedIn.v ? { status: "signed-in", session: { user: { id: "me" } } } : { status: "signed-out" }) }));
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import Messages, { conversations } from "../app/messages";
import { unreadChatsKey } from "../lib/activity";

const NOW = new Date("2026-12-06T10:00:00Z");
const g = (id: string, role: string, start: string, o: Record<string, unknown> = {}) => ({ kind: "match", id, start_at: start, end_at: null, club_name: "Batroun Club", club_slug: "b", timezone: "Asia/Beirut", title: "Padel match", status: "open", role, ...o });
const AGENDA = [
  g("past", "accepted", "2026-12-01T16:00:00Z"),
  g("soon", "organizer", "2026-12-07T16:00:00Z"),
  g("later", "accepted", "2026-12-20T16:00:00Z"),
  g("unread-later", "accepted", "2026-12-21T16:00:00Z"),
  g("requested", "pending", "2026-12-08T16:00:00Z"),
  { ...g("bk", "player", "2026-12-07T10:00:00Z"), kind: "booking" },
];

it("only openable conversations; unread first, then upcoming soonest, then past", () => {
  const c = conversations(AGENDA as never, ["unread-later", "requested"], NOW);
  expect(c.map((x) => x.id)).toEqual(["unread-later", "soon", "later", "past"]);
  expect(c[0]).toMatchObject({ unread: true, title: "Padel game" });
  expect(c.find((x) => x.id === "past")).toMatchObject({ past: true, unread: false });
});

async function show(agenda: unknown[], unread: string[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const fresh = { updatedAt: Date.now() + 864e5 };
  qc.setQueryData(["my-agenda"], agenda, fresh); qc.setQueryData(unreadChatsKey, unread, fresh);
  await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><QueryClientProvider client={qc}><Messages /></QueryClientProvider></SafeAreaProvider>);
}
beforeEach(() => { mockPush.mockClear(); mockSignedIn.v = true; });

it("the list: an unread conversation is marked; a tap opens its chat", async () => {
  await show(AGENDA, ["soon"]);
  expect(screen.getByTestId("conversation-new-soon")).toHaveTextContent("New messages");
  expect(screen.queryByTestId("conversation-new-later")).toBeNull();
  expect(screen.queryByTestId("conversation-requested")).toBeNull();
  await fireEvent.press(screen.getByTestId("conversation-soon"));
  expect(mockPush).toHaveBeenCalledWith({ pathname: "/chat/[id]", params: { id: "soon" } });
});

it("no conversations: says how to get one", async () => {
  await show([], []);
  expect(screen.getByText("No conversations yet")).toBeTruthy();
});

it("signed out: asks to sign in", async () => {
  mockSignedIn.v = false;
  await show([], []);
  expect(screen.getByText("Your messages")).toBeTruthy();
});
