/**
 * WS3 (Paul, 15 Dec, iPhone 11 build 5): the "Connect Sign in with Apple" card sat at the top of Profile. It is now a
 * quiet entry under Account and privacy. The component and its rules (lib/appleLink.ts) are unchanged.
 */
import type { ReactNode } from "react";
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
let mockSignedIn = true;
let mockIdentities: { provider: string }[] = [{ provider: "email" }];
jest.mock("../lib/appleAuth", () => ({ ...jest.requireActual("../lib/appleAuth"), appleAvailable: async () => true }));   // follow-up 27 Nov: a test signs this phone out part way through
jest.mock("../lib/session", () => ({ useSession: () => (mockSignedIn ? { status: "signed-in", session: { user: { id: "me", email: "rana@example.test", identities: mockIdentities } } } : { status: "signed-out" }) }));
jest.mock("../lib/buildInfo", () => ({ currentBuild: () => [] }));
jest.mock("../lib/appIdentity", () => ({ installedVariant: "live", serverVariant: "live" }));
jest.mock("../lib/activity", () => ({ useActivity: () => ({ data: [] }), unreadCount: () => 0, badgeText: () => null }));
jest.mock("../lib/safety", () => ({ useSafety: () => ({ available: false }) }));
jest.mock("../lib/testFaults", () => ({ FAULT_LABEL: {}, currentFault: () => "off", faultRefusal: () => null, faultsAvailable: () => false, setFault: jest.fn(), subscribeFault: () => () => {} }));
jest.mock("../lib/crash", () => ({ E2E_PROBES: false, crashNatively: jest.fn(), sendPrivacyProbe: jest.fn(), sendTestReport: jest.fn() }));
jest.mock("../components/BlockedPlayers", () => ({ BlockedPlayers: () => null }));
jest.mock("../components/DeleteAccount", () => { const { Text } = jest.requireActual("react-native"); return { DeleteAccount: () => <Text>Delete my account</Text> }; });

import Profile from "../app/(tabs)/profile";
import Settings from "../app/settings";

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
  return Object.assign(view, { again: () => view.rerender(tree(qc, <Profile />)) });
}

beforeEach(() => { mockIdentities = [{ provider: "email" }]; });

const order = (root: unknown) => {
  const ids: string[] = [];
  type N = { props?: { testID?: string }; children?: (N | string)[] | null };
  const walk = (n: N | N[] | string | null) => {
    if (!n || typeof n === "string") return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.props?.testID) ids.push(n.props.testID);
    (n.children ?? []).forEach(walk);
  };
  walk(root as N);
  return ids;
};

describe("WS3 Apple linking is under Account and privacy (Settings since the 26 Dec UX simplification), not on Profile", () => {
  it("an account without Apple (iPhone): the button is inside Account and privacy, after Sign out everywhere; Profile has none", async () => {
    await show(<Settings />);
    const link = await screen.findByTestId("apple-link-button");
    expect(within(screen.getByTestId("profile-apple-link")).getByTestId("apple-link-button")).toBe(link);
    const ids = order(screen.toJSON());
    const at = ids.indexOf("profile-apple-link");
    for (const before of ["settings-account", "profile-signout", "profile-signout-all"]) expect(ids.indexOf(before)).toBeLessThan(at);
    await show();
    await screen.findByTestId("profile-account");
    expect(screen.queryByTestId("apple-link")).toBeNull();
    expect(screen.queryByTestId("profile-apple-link")).toBeNull();
  });
  it("an account that already has Apple: nothing about Apple is shown", async () => {
    mockIdentities = [{ provider: "apple" }];
    await show(<Settings />);
    await screen.findByTestId("profile-signout-all");
    expect(screen.queryByTestId("apple-link")).toBeNull();
    // review P1: nothing at all is left in the card (no empty wrapper adding a gap under Sign out everywhere)
    expect(screen.queryByTestId("profile-apple-link")).toBeNull();
    expect(screen.queryByText(/Sign in with Apple/)).toBeNull();
  });
});
