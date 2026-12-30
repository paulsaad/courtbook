/**
 * Profile (Paul, 26 Nov): the player's details can be seen and edited later; sports and levels are optional and set
 * from Profile (set_player_level, as on the website). Account deletion stays where it was.
 */
import { cloneElement, isValidElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

const mockDb = { row: { name: "Rana Khoury", phone: "+96170123456", sports: ["padel", "tennis"] } as Record<string, unknown>, levels: [{ sport: "padel", level: 5 }], rpcError: null as unknown };
const mockRpc = jest.fn(async (fn: string, args?: { p_sport: string; p_level: number | null }) => {
  if (fn === "my_levels") return { data: mockDb.levels, error: null };
  if (fn === "set_player_level") {
    if (mockDb.rpcError) return { data: null, error: mockDb.rpcError };
    mockDb.levels = mockDb.levels.filter((l) => l.sport !== args!.p_sport).concat(args!.p_level == null ? [] : [{ sport: args!.p_sport, level: args!.p_level }]);
    return { data: null, error: null };
  }
  return { data: null, error: null };
});
jest.mock("../lib/supabase", () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...(a as [string])),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...mockDb.row }, error: null }) }) }) }),
    auth: { signOut: jest.fn(), getSession: jest.fn(async () => ({ data: { session: { access_token: "tok" } }, error: null })), admin: { signOut: jest.fn() } },
  },
}));
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) }, usePathname: () => "/profile", useFocusEffect: () => {} }));
jest.mock("expo-updates", () => ({ channel: "production" }));
let mockSignedIn = true;   // follow-up 27 Nov: a test signs this phone out part way through
jest.mock("../lib/session", () => ({ useSession: () => (mockSignedIn ? { status: "signed-in", session: { user: { id: "me", email: "rana@example.test" } } } : { status: "signed-out" }) }));
jest.mock("../lib/buildInfo", () => ({ currentBuild: () => [] }));
jest.mock("../lib/appIdentity", () => ({ installedVariant: "live", serverVariant: "live" }));
jest.mock("../lib/activity", () => ({ useActivity: () => ({ data: [] }), unreadCount: () => 0, badgeText: () => null }));
jest.mock("../lib/safety", () => ({ useSafety: () => ({ available: false }) }));
jest.mock("../lib/testFaults", () => ({ FAULT_LABEL: {}, currentFault: () => "off", faultRefusal: () => null, faultsAvailable: () => false, setFault: jest.fn(), subscribeFault: () => () => {} }));
jest.mock("../lib/crash", () => ({ E2E_PROBES: false, crashNatively: jest.fn(), sendPrivacyProbe: jest.fn(), sendTestReport: jest.fn() }));
jest.mock("../components/BlockedPlayers", () => ({ BlockedPlayers: () => null }));
jest.mock("../components/DeleteAccount", () => { const { Text } = jest.requireActual("react-native"); return { DeleteAccount: () => <Text>Delete my account</Text> }; });

import Profile from "../app/(tabs)/profile";
import Settings from "../app/settings";   // 26 Dec UX simplification: sign out, sign out everywhere and deletion moved here

function tree(qc: QueryClient, children: ReactNode) {
  return (
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </SafeAreaProvider>
  );
}
async function show(children: ReactNode = <Profile />) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  const view = await render(tree(qc, children));
  // a fresh element each time, so the screen really renders again with the new sign-in state
  return Object.assign(view, { again: () => view.rerender(tree(qc, isValidElement(children) ? cloneElement(children) : children)) });
}
const showSettings = () => show(<Settings />);
beforeEach(() => {
  mockDb.row = { name: "Rana Khoury", phone: "+96170123456", sports: ["padel", "tennis"] }; mockDb.levels = [{ sport: "padel", level: 5 }]; mockDb.rpcError = null;
  mockPush.mockClear(); mockRpc.mockClear();
});

describe("Settings: the keyboard never covers account deletion's code field", () => {
  it("the whole page, account deletion included, is inside the keyboard-aware view; taps go through while it is open", async () => {
    await showSettings();
    const lift = within(screen.getByTestId("settings-keyboard"));
    expect(lift.getByText("Delete my account")).toBeTruthy();
    expect(lift.getByTestId("settings-page").props.keyboardShouldPersistTaps).toBe("handled");
  });
  it("Profile keeps its own keyboard-aware page (the levels sheet) and opens Settings from its list", async () => {
    await show();
    expect(within(screen.getByTestId("profile-keyboard")).getByTestId("profile-page").props.keyboardShouldPersistTaps).toBe("handled");
    await fireEvent.press(screen.getByTestId("profile-settings"));
    expect(mockPush).toHaveBeenCalledWith("/settings");
  });
});

describe("Profile: details", () => {
  // P2 (device test, 5 Dec): the contact phone is in Edit profile, not repeated on the Profile page.
  it("does not repeat the contact phone; Edit profile opens the editor", async () => {
    await show();
    expect(await screen.findByText("Edit profile")).toBeTruthy();
    expect(screen.queryByText("+96170123456")).toBeNull();
    expect(screen.queryByText("Contact phone")).toBeNull();
    await fireEvent.press(screen.getByText("Edit profile"));
    expect(mockPush).toHaveBeenCalledWith("/my-details");
    // deletion unchanged and still one tap from Profile: Profile → Settings → Delete account
    expect(screen.queryByText("Delete my account")).toBeNull();
    expect(screen.getByTestId("profile-settings")).toBeTruthy();
  });
  it("no phone yet: the header offers Add your details (the editor says the phone is needed to book)", async () => {
    mockDb.row = { name: "Rana", phone: null, sports: [] };
    await show();
    expect(await screen.findByText("Add your details")).toBeTruthy();
    await fireEvent.press(screen.getByText("Add your details"));
    expect(mockPush).toHaveBeenCalledWith("/my-details");
  });
  it("no name yet: the hint is in the green header", async () => {
    mockDb.row = { name: null, phone: "+96170123456", sports: [] };
    await show();
    const hint = await screen.findByTestId("profile-name-hint");
    expect(within(screen.getByTestId("profile-account")).getByTestId("profile-name-hint")).toBe(hint);
  });
});

describe("Profile: sports and levels (optional)", () => {
  it("one row per sport, with the level or 'Set your level' (read aloud as one sentence)", async () => {
    await show();
    expect(await screen.findByLabelText("Padel · Level 5 · Intermediate")).toBeTruthy();
    expect(screen.getByLabelText("Tennis · Set your level")).toBeTruthy();
  });
  it("set a level: the sheet saves through set_player_level and the chip updates", async () => {
    await show();
    await fireEvent.press(await screen.findByLabelText("Tennis · Set your level"));
    const sheet = screen.getByTestId("level-sheet");
    await fireEvent.press(within(sheet).getByTestId("level-7"));
    await fireEvent.press(within(sheet).getByTestId("level-save"));
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("set_player_level", { p_sport: "tennis", p_level: 7 }));
    expect(await screen.findByLabelText("Tennis · Level 7 · Advanced")).toBeTruthy();
  });
  it("clear a level", async () => {
    await show();
    await fireEvent.press(await screen.findByLabelText("Padel · Level 5 · Intermediate"));
    await fireEvent.press(within(screen.getByTestId("level-sheet")).getByText("Clear level"));
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("set_player_level", { p_sport: "padel", p_level: null }));
    expect(await screen.findByLabelText("Padel · Set your level")).toBeTruthy();
  });
  it("a failed save keeps the sheet open with the reason", async () => {
    mockDb.rpcError = { message: "TypeError: Network request failed" };
    await show();
    await fireEvent.press(await screen.findByLabelText("Tennis · Set your level"));
    await fireEvent.press(within(screen.getByTestId("level-sheet")).getByTestId("level-3"));
    await fireEvent.press(within(screen.getByTestId("level-sheet")).getByTestId("level-save"));
    expect(await screen.findByText("We couldn't confirm it was saved. Check your connection and save again.")).toBeTruthy();
    expect(screen.getByLabelText("Tennis · Set your level")).toBeTruthy();
  });
  // P3 (device test, 5 Dec): alphabetical, like every sport list; the Add/Change sports control is an outlined button.
  it("chips are alphabetical by display name, whatever order the profile stores them in", async () => {
    mockDb.row = { name: "Rana", phone: "+96170123456", sports: ["tennis", "padel", "badminton"] };
    await show();
    await screen.findByTestId("level-chip-tennis");
    const order = screen.getAllByTestId(/^level-chip-/).map((c) => c.props.testID);
    expect(order).toEqual(["level-chip-badminton", "level-chip-padel", "level-chip-tennis"]);
  });
  it("Change sports is an outlined button (a border), not bare text", async () => {
    await show();
    await screen.findByText("Change sports");   // the label settles once the details have loaded
    const button = screen.getByTestId("profile-sports");
    const { StyleSheet } = jest.requireActual("react-native") as typeof import("react-native");
    const style = StyleSheet.flatten(typeof button.props.style === "function" ? button.props.style({ pressed: false }) : button.props.style);
    expect(style.borderWidth).toBeGreaterThan(0);
  });
  it("no sports yet: explains it is optional and offers to add them", async () => {
    mockDb.row = { name: "Rana", phone: "+96170123456", sports: [] };
    await show();
    expect(await screen.findByText("Add the sports you play. Optional.")).toBeTruthy();   // shortened (26 Dec wording audit)
    await fireEvent.press(screen.getByText("Add sports"));
    expect(mockPush).toHaveBeenCalledWith("/my-details");
  });
});

describe("Profile: Sign out (F2, Paul 26 Nov; in Settings from 26 Dec; back on the main Profile page 29 Dec)", () => {
  it("ends this phone's session only: scope local, never the default (global)", async () => {
    const { supabase } = jest.requireMock("../lib/supabase") as { supabase: { auth: { signOut: jest.Mock } } };
    supabase.auth.signOut.mockClear();
    await show(<Profile />);
    await fireEvent.press(await screen.findByTestId("profile-signout"));
    await waitFor(() => expect(supabase.auth.signOut).toHaveBeenCalledTimes(1));
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});

describe("Settings: Sign out of all devices (F2 review S3, Paul 26 Nov; re-review R103-1; moved from Profile 26 Dec)", () => {
  const { supabase } = jest.requireMock("../lib/supabase") as { supabase: { auth: { signOut: jest.Mock; admin: { signOut: jest.Mock } } } };
  const { Alert } = jest.requireActual("react-native") as typeof import("react-native");
  type Btn = { text: string; style?: string; onPress?: () => Promise<void> | void };
  let alert: jest.SpyInstance;
  beforeEach(() => { supabase.auth.signOut.mockReset(); supabase.auth.admin.signOut.mockReset(); alert = jest.spyOn(Alert, "alert").mockImplementation(() => {}); });
  afterEach(() => alert.mockRestore());
  const buttons = () => alert.mock.calls.at(-1)![2] as Btn[];
  const { SIGN_OUT_ALL } = jest.requireActual("../shared/signOutText") as typeof import("../shared/signOutText");

  it("asks first, with the shared wording; Cancel signs nothing out", async () => {
    await showSettings();
    await fireEvent.press(await screen.findByTestId("profile-signout-all"));
    expect(alert.mock.calls.at(-1)!.slice(0, 2)).toEqual([SIGN_OUT_ALL.title, SIGN_OUT_ALL.body]);
    expect(buttons().map((b) => b.text)).toEqual([SIGN_OUT_ALL.cancel, SIGN_OUT_ALL.confirm]);
    expect(supabase.auth.admin.signOut).not.toHaveBeenCalled();
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("confirmed: the server's global revocation (once), and only then this phone cleared (local)", async () => {
    supabase.auth.admin.signOut.mockResolvedValue({ error: null });
    await showSettings();
    await fireEvent.press(await screen.findByTestId("profile-signout-all"));
    await buttons()[1].onPress!();
    expect(supabase.auth.admin.signOut).toHaveBeenCalledTimes(1);
    expect(supabase.auth.admin.signOut).toHaveBeenCalledWith("tok", "global");
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("refused or offline: says the others may still be signed in; this phone is not signed out", async () => {
    supabase.auth.admin.signOut.mockResolvedValue({ error: { name: "AuthApiError", status: 404, code: "not_found" } });
    await showSettings();
    await fireEvent.press(await screen.findByTestId("profile-signout-all"));
    await buttons()[1].onPress!();
    expect(await screen.findByText(SIGN_OUT_ALL.failed)).toBeTruthy();
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("this phone's own sign-in already ended on the server: says so", async () => {
    supabase.auth.admin.signOut.mockResolvedValue({ error: { name: "AuthSessionMissingError", status: 400 } });
    await showSettings();
    await fireEvent.press(await screen.findByTestId("profile-signout-all"));
    await buttons()[1].onPress!();
    expect(await screen.findByText(SIGN_OUT_ALL.thisDeviceEnded)).toBeTruthy();
    // follow-up 27 Nov (issue 1): this phone is cleared, so it no longer looks signed in
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("follow-up 27 Nov: once this phone is signed out the message stays on the signed-out screen; signing in again clears it", async () => {
    supabase.auth.admin.signOut.mockResolvedValue({ error: { name: "AuthSessionMissingError", status: 404 } });
    supabase.auth.signOut.mockImplementation(async () => { mockSignedIn = false; return { error: null }; });
    try {
      const view = await showSettings();
      await fireEvent.press(await screen.findByTestId("profile-signout-all"));
      await buttons()[1].onPress!();
      expect((await screen.findByTestId("profile-signout-all-problem")).props.children).toBe(SIGN_OUT_ALL.thisDeviceEnded);
      expect(screen.queryByTestId("profile-signout-all")).toBeNull();          // the signed-in card is gone
      mockSignedIn = true;
      await view.again();
      await waitFor(() => expect(screen.queryByText(SIGN_OUT_ALL.thisDeviceEnded)).toBeNull());
      expect(screen.getByTestId("profile-signout-all")).toBeTruthy();
    } finally { mockSignedIn = true; }
  });
});
