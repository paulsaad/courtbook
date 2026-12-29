/**
 * Navigation of the redesign (#234, approved 4 Dec), with the real tab layout and stand-in screens:
 *  - signed in: Home, Courts, Games, Bookings, Profile; signed out: Home, Courts, Games, Sign in (as the website);
 *  - 5 Dec decision: NO unread badge on the Profile tab (the Home bell is the only indicator), even with unread
 *    notices; pressing Profile always opens Profile (never Activity);
 *  - switching accounts (sign out, sign in as someone else) updates the tabs at once;
 *  - /games, game posting and editing, and every notification destination open an existing screen.
 */
declare const require: (m: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
const mockState: { session: { status: string; session?: { user: { id: string } } }; unread: Record<string, number> } = {
  session: { status: "signed-in", session: { user: { id: "paul" } } },
  unread: { paul: 2, rana: 0 },
};
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), channel: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } } }));
jest.mock("../components/ProfileTabIcon", () => ({ ProfileTabIcon: () => null }));   // its own test: profileTabIcon.test.tsx (needs a query client)
jest.mock("../lib/session", () => ({ useSession: () => mockState.session }));
jest.mock("../lib/activity", () => {
  const actual = jest.requireActual("../lib/activity");
  return {
    ...actual,
    useUnreadCount: ({ signedIn }: { signedIn: boolean }) => {
      const id = mockState.session.session?.user.id;
      return { data: signedIn && id ? mockState.unread[id] ?? 0 : 0 };
    },
    useActivity: ({ signedIn }: { signedIn: boolean }) => {
      const id = mockState.session.session?.user.id;
      const n = signedIn && id ? mockState.unread[id] ?? 0 : 0;
      return { data: Array.from({ length: n }, (_, i) => ({ id: `n${i}`, kind: "match_message", match_id: "g1", body: "", created_at: "", read_at: null })) };
    },
  };
});

import { Text } from "react-native";
import { useLocalSearchParams, usePathname } from "expo-router";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { noticeTarget } from "../lib/activity";

const TabsLayout = require("../app/(tabs)/_layout").default;
function Shows({ name }: { name: string }) {
  const p = useLocalSearchParams<{ id?: string }>();
  const path = usePathname();
  return <Text>{`${name}:${p.id ?? ""}:${path}`}</Text>;
}
const stand = (name: string) => () => <Shows name={name} />;
const map = {
  "(tabs)/_layout": TabsLayout,
  "(tabs)/index": stand("home"), "(tabs)/courts": stand("courts"), "(tabs)/games": stand("games"),
  "(tabs)/bookings": stand("bookings"), "(tabs)/profile": stand("profile"),
  "games/post": stand("post"), "games/edit": stand("edit"), "game/[id]": stand("game"), "chat/[id]": stand("chat"),
  "match/[id]": stand("match"), activity: stand("activity"), "booking/[id]": stand("booking"),
};
const tabs = () => ["Home", "Courts", "Games", "Bookings", "Profile", "Sign in"].filter((t) => screen.queryAllByText(t, { exact: true }).length > 0);

afterEach(() => { mockState.session = { status: "signed-in", session: { user: { id: "paul" } } }; mockState.unread = { paul: 2, rana: 0 }; });

describe("tab bar", () => {
  it("signed in with 2 unread: Home, Courts, Games, Bookings, Profile, and no badge on Profile (Home bell only)", async () => {
    await renderRouter(map, { initialUrl: "/" });
    expect(tabs()).toEqual(["Home", "Courts", "Games", "Bookings", "Profile"]);
    expect(screen.queryByLabelText(/unread/)).toBeNull();
    expect(screen.queryByText("2")).toBeNull();
  });

  it("signed out: Home, Courts, Games, Sign in; no Bookings and no badge", async () => {
    mockState.session = { status: "signed-out" };
    await renderRouter(map, { initialUrl: "/" });
    expect(tabs()).toEqual(["Home", "Courts", "Games", "Sign in"]);
    expect(screen.queryByLabelText(/unread/)).toBeNull();
  });

  it("Profile always opens Profile, even with unread notices", async () => {
    await renderRouter(map, { initialUrl: "/" });
    await act(async () => { fireEvent(screen.getAllByText("Profile", { exact: true })[0], "press", { preventDefault() {} }); });
    expect(await screen.findByText(/^profile::/)).toBeTruthy();
    expect(screen).toHavePathname("/profile");
    expect(screen.queryByText(/^activity:/)).toBeNull();
  });

  it("switching accounts updates the tabs at once", async () => {
    const r = await renderRouter(map, { initialUrl: "/" });
    expect(tabs()).toEqual(["Home", "Courts", "Games", "Bookings", "Profile"]);
    mockState.session = { status: "signed-out" };
    await act(async () => { r.rerender(<></>); });
    await renderRouter(map, { initialUrl: "/" });
    expect(tabs()).toEqual(["Home", "Courts", "Games", "Sign in"]);
    mockState.session = { status: "signed-in", session: { user: { id: "rana" } } };
    await renderRouter(map, { initialUrl: "/" });
    expect(tabs()).toEqual(["Home", "Courts", "Games", "Bookings", "Profile"]);
    expect(screen.queryByLabelText(/unread/)).toBeNull();
  });
});

describe("links into the games screens", () => {
  it.each([
    ["/games", "games"], ["/games/post", "post"], ["/games/edit?id=g1", "edit"], ["/game/g1", "game"], ["/chat/g1", "chat"], ["/match/g1", "match"],
  ])("%s opens the %s screen", async (url, name) => {
    await renderRouter(map, { initialUrl: url });
    expect(screen.getByText(new RegExp(`^${name}:`))).toBeTruthy();
  });

  it.each([
    [{ kind: "match_message", match_id: "g1" }, "chat"], [{ kind: "join_request", match_id: "g1" }, "game"],
    [{ kind: "join_accepted", match_id: "g1" }, "game"], [{ kind: "booking_cancelled_platform", match_id: null }, "bookings"],
  ])("notice %j opens the %s screen", async (n, name) => {
    const t = noticeTarget(n)!;
    const url = t.pathname.replace("[id]", String((t.params as { id?: string }).id ?? ""));
    await renderRouter(map, { initialUrl: url });
    expect(screen.getByText(new RegExp(`^${name}:`))).toBeTruthy();
  });
});
