/**
 * UX simplification (Paul, 26 Dec): Profile is a personal account screen. Role ways in moved, never removed:
 *  - an ordinary player: no Register a club / Become a coach panels on Profile; one "Club & coaching" row opens them;
 *  - an approved coach or club staff: the workspace stays directly on Profile (and in Club & coaching);
 *  - Settings holds sign out, sign out everywhere, legal pages and Delete account (its own heading);
 *  - Notifications appears only when push is supported (no false push state).
 */
const mockPush = jest.fn();
const mockRole = { coach: null as null | { status: string; listed: boolean }, clubs: [] as { club_id: string; slug: string; name: string }[], apps: [] as unknown[] };
const mockPushOn = { on: false };
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(async () => ({ data: [], error: null })), from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { name: "Rana", phone: "+96170123456", sports: ["padel"] }, error: null }) }) }) }), auth: { signOut: jest.fn(), getSession: jest.fn(async () => ({ data: { session: null } })), getUser: jest.fn(async () => ({ data: { user: null } })) } } }));
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) }, usePathname: () => "/profile", useFocusEffect: () => {} }));
jest.mock("expo-updates", () => ({ channel: "production" }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me", email: "rana@example.test" } } }) }));
jest.mock("../lib/buildInfo", () => ({ currentBuild: () => [] }));
jest.mock("../lib/appIdentity", () => ({ installedVariant: "live", serverVariant: "live" }));
const mockSafety = { available: false };
const mockSignOut = { order: [] as string[], online: true };
jest.mock("../lib/signOut", () => ({ ...jest.requireActual("../lib/signOut"), signOutThisDevice: jest.fn(async () => { mockSignOut.order.push("signOut"); }) }));
jest.mock("../lib/push/PushRoot", () => ({ device: { beforeSignOut: jest.fn(async () => { mockSignOut.order.push("push"); }) } }));
jest.mock("../lib/connectivityLive", () => { const real = jest.requireActual("../lib/connectivityLive"); return { ...real, connectivity: new Proxy(real.connectivity, { get: (t, k) => (k === "reachableNow" ? () => mockSignOut.online : Reflect.get(t, k)) }) }; });
jest.mock("../lib/safety", () => ({ useSafety: () => mockSafety }));
jest.mock("../lib/testFaults", () => ({ FAULT_LABEL: {}, currentFault: () => "off", faultRefusal: () => null, faultsAvailable: () => false, setFault: jest.fn(), subscribeFault: () => () => {} }));
jest.mock("../lib/crash", () => ({ E2E_PROBES: false, crashNatively: jest.fn(), sendPrivacyProbe: jest.fn(), sendTestReport: jest.fn() }));
jest.mock("../components/BlockedPlayers", () => { const { Text } = jest.requireActual("react-native"); return { BlockedPlayers: () => <Text testID="blocked-list">Blocked players list</Text> }; });
jest.mock("../lib/activity", () => ({ useActivity: () => ({ data: [] }), unreadCount: () => 0, badgeText: () => null }));
jest.mock("../lib/sportNames", () => ({ ...jest.requireActual("../lib/sportNames"), useSportName: () => (c: string) => c[0].toUpperCase() + c.slice(1) }));
jest.mock("../lib/push/switch", () => ({ pushOn: () => mockPushOn.on }));
jest.mock("../components/DeleteAccount", () => { const { Text } = jest.requireActual("react-native"); return { DeleteAccount: () => <Text>Delete my account</Text> }; });
jest.mock("../lib/coach/contract", () => ({ ...jest.requireActual("../lib/coach/contract"),
  readMyCoach: async () => ({ ok: true, value: mockRole.coach }), readMyApplication: async () => ({ ok: true, value: null }) }));
jest.mock("../lib/clubApplications", () => ({ ...jest.requireActual("../lib/clubApplications"), useMyApplications: () => ({ data: { kind: "ok", value: mockRole.apps } }) }));
jest.mock("../lib/desk/source", () => ({ ...jest.requireActual("../lib/desk/source"), serverSource: () => ({ memberships: async () => ({ kind: "ok", value: mockRole.clubs }) }) }));

import type { ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import Profile from "../app/(tabs)/profile";
import Settings from "../app/settings";
import ClubCoaching from "../app/club-coaching";

const show = (el: ReactElement) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 384, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><QueryClientProvider client={qc}>{el}</QueryClientProvider></SafeAreaProvider>);
};
beforeEach(() => { mockSignOut.order = []; mockSignOut.online = true; mockSafety.available = false; mockPush.mockClear(); mockRole.coach = null; mockRole.clubs = []; mockRole.apps = []; mockPushOn.on = false; });

describe("Sign out on the main Profile page (Paul, 29 Dec)", () => {
  it("is its own row at the very bottom of Profile, after the menu, and signs out in one tap (this phone's notifications end first)", async () => {
    await show(<Profile />);
    const row = await screen.findByTestId("profile-signout");
    expect(within(screen.getByTestId("profile-signout-group")).getByText("Sign out")).toBeTruthy();
    expect(within(screen.getByTestId("profile-menu")).queryByTestId("profile-signout")).toBeNull();
    const ids: string[] = [];
    const walk = (n: unknown) => { if (!n || typeof n !== "object") return; const o = n as { props?: { testID?: string }; children?: unknown[] }; if (o.props?.testID) ids.push(o.props.testID); (o.children ?? []).forEach(walk); };
    walk(screen.toJSON());
    const content = ids.filter((id) => id.startsWith("profile-") && !id.startsWith("profile-signout"));
    expect(ids.indexOf("profile-signout-group")).toBeGreaterThan(ids.indexOf(content[content.length - 1]));
    await fireEvent.press(row);
    await waitFor(() => expect(mockSignOut.order).toEqual(["push", "signOut"]));
  });
  it("offline: asks first (notifications may still arrive); Cancel signs nothing out, Sign out anyway does", async () => {
    mockSignOut.online = false;
    const { Alert } = jest.requireActual("react-native");
    let buttons: Array<{ text?: string; style?: string; onPress?: () => void }> = [];
    const spy = jest.spyOn(Alert, "alert").mockImplementation(((_t: string, _m: string, b?: typeof buttons) => { buttons = b ?? []; }) as never);
    await show(<Profile />);
    await fireEvent.press(await screen.findByTestId("profile-signout"));
    expect(spy).toHaveBeenCalledWith("Sign out while offline?", expect.any(String), expect.any(Array));
    buttons.find((b) => b.style === "cancel")?.onPress?.();
    expect(mockSignOut.order).toEqual([]);
    buttons.find((b) => b.style === "destructive")?.onPress?.();
    await waitFor(() => expect(mockSignOut.order).toEqual(["push", "signOut"]));
    spy.mockRestore();
  });
});

describe("Profile, ordinary player", () => {
  it("no club or coaching panels on Profile; one Club & coaching row; the list in order", async () => {
    await show(<Profile />);
    await screen.findByTestId("profile-menu");
    expect(screen.queryByTestId("profile-club-owner")).toBeNull();
    expect(screen.queryByTestId("profile-coach")).toBeNull();
    expect(screen.queryByTestId("profile-club-workspace")).toBeNull();
    const menu = within(screen.getByTestId("profile-menu"));
    for (const id of ["profile-areas", "profile-activity", "profile-club-coaching", "profile-help", "profile-settings"]) expect(menu.getByTestId(id)).toBeTruthy();
    expect(menu.queryByTestId("profile-notifications")).toBeNull();   // push off: no entry
    await fireEvent.press(menu.getByTestId("profile-club-coaching"));
    expect(mockPush).toHaveBeenCalledWith("/club-coaching");
  });
  it("the sign-in e-mail is not on Profile (it is in Settings)", async () => {
    await show(<Profile />);
    await screen.findByTestId("profile-account");
    expect(screen.queryByText(/rana@example\.test/)).toBeNull();
  });
  it("push supported: Notifications appears in the list", async () => {
    mockPushOn.on = true;
    await show(<Profile />);
    expect(await screen.findByTestId("profile-notifications")).toBeTruthy();
  });
});

describe("Profile, approved roles keep their workspace at the top", () => {
  it("an approved coach: the coach workspace row is on Profile, without My lessons", async () => {
    mockRole.coach = { status: "approved", listed: true };
    await show(<Profile />);
    expect(await screen.findByTestId("profile-coach")).toBeTruthy();
    expect(screen.getByText("Coach workspace")).toBeTruthy();
    expect(screen.queryByTestId("profile-my-lessons")).toBeNull();
  });
  it("club staff: the club workspace row is on Profile", async () => {
    mockRole.clubs = [{ club_id: "c1", slug: "batroun", name: "Batroun Padel Club" }];
    await show(<Profile />);
    expect(await screen.findByTestId("profile-club-workspace")).toBeTruthy();
  });
});

describe("Club & coaching", () => {
  it("an ordinary player can still register a club, become a coach and open My lessons", async () => {
    await show(<ClubCoaching />);
    expect(await screen.findByTestId("profile-club-owner")).toBeTruthy();
    expect(screen.getByText("Register a club")).toBeTruthy();
    expect(await screen.findByText("Become a coach")).toBeTruthy();
    expect(screen.getByTestId("profile-my-lessons")).toBeTruthy();
    expect(screen.queryByTestId("profile-club-workspace")).toBeNull();   // no workspace without the server listing one
  });
});

describe("Settings", () => {
  it("shows the sign-in address, sign out everywhere, legal pages and Delete account under its own heading; Sign out is on Profile (Paul 29 Dec)", async () => {
    await show(<Settings />);
    expect(within(await screen.findByTestId("settings-account")).getByText("rana@example.test", { exact: false })).toBeTruthy();
    for (const id of ["profile-signout-all", "profile-legal-privacy", "settings-delete", "settings-about"]) expect(screen.getByTestId(id)).toBeTruthy();
    expect(screen.queryByTestId("profile-signout")).toBeNull();
    expect(within(screen.getByTestId("settings-delete")).getByText("Delete account")).toBeTruthy();
    expect(within(screen.getByTestId("settings-delete")).getByText("Delete my account")).toBeTruthy();
  });
});

describe("Settings keeps every earlier account item (Paul 26 Dec, item 9)", () => {
  it("blocked players are in Settings where the server has them (same condition as on the old Profile)", async () => {
    mockSafety.available = true;
    await show(<Settings />);
    expect(await screen.findByTestId("blocked-list")).toBeTruthy();
    expect(screen.getByText("Blocked players")).toBeTruthy();
  });
  it("without the server's safety feature: no blocked-players section (unchanged rule)", async () => {
    await show(<Settings />);
    await screen.findByTestId("settings-account");
    expect(screen.queryByTestId("blocked-list")).toBeNull();
  });
  it("sign out everywhere, legal pages, Delete account and About are all there (the language choice follows its own release control: not offered on this test's production channel)", async () => {
    await show(<Settings />);
    for (const id of ["profile-signout-all", "profile-legal-privacy", "profile-legal-terms", "settings-delete", "settings-about"]) expect(await screen.findByTestId(id)).toBeTruthy();
  });
});
