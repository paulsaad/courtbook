/**
 * WS6 (10 Dec): role and account isolation in club mode, with answers that arrive late, out of order or not at all.
 * The real DeskProvider and requireClub; the session and the server are stand-ins whose answers the test releases.
 * Rule under test: what is shown is always the CURRENT account's, from the latest answer; anything uncertain shows
 * no club. No client check here replaces the server's: these only prove nothing of another account or club leaks.
 */
import { act, render, screen, waitFor } from "@testing-library/react-native";
import { Text } from "react-native";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";

let mockUser: string | null = "owner";
jest.mock("../lib/session", () => ({
  useSession: () => (mockUser ? { status: "signed-in", session: { user: { id: mockUser } } } : { status: "signed-out" }),
}));
jest.mock("../lib/secureStorage", () => ({ ChunkedSecureStore: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined } }));
jest.mock("expo-secure-store", () => ({ getItemAsync: async () => null, setItemAsync: async () => undefined, deleteItemAsync: async () => undefined }));
jest.mock("../lib/testBuild", () => ({ TEST_BUILD: false }));
jest.mock("expo-router", () => ({ Redirect: ({ href }: { href: string }) => { const { Text: T } = jest.requireActual("react-native"); return <T>{`redirect:${href}`}</T>; } }));

const row = (club_id: string, role: string, rank: number) => ({ club_id, slug: club_id, name: club_id, role, rank, timezone: "Asia/Beirut", payment_mode: "at_desk", published: true, is_demo: false });
// Each my_clubs call waits until the test releases it (or answers at once when `auto`).
type Pending = { user: string | null; resolve: (v: unknown) => void; reject: (e: unknown) => void };
const mockPending: Pending[] = [];
let mockAuto: Record<string, unknown> | null = null;
let mockOffline = false;
jest.mock("../lib/supabase", () => ({
  supabase: {
    rpc: (fn: string) => {
      if (fn !== "my_clubs") return Promise.resolve({ data: null, error: { message: "forbidden" } });
      if (mockOffline) return Promise.reject(new TypeError("Network request failed"));
      if (mockAuto) return Promise.resolve({ data: mockAuto[mockUser ?? ""] ?? [], error: null });
      return new Promise((resolve, reject) => mockPending.push({ user: mockUser, resolve, reject }));
    },
  },
}));

import { DeskProvider, deskKey, useDesk } from "../lib/desk/context";
import { requireClub } from "../components/desk/RequireClub";

let seen: ReturnType<typeof useDesk> | null = null;
function Probe() { seen = useDesk(); return <Text>{seen.club ? `club:${seen.club.club_id}:${seen.club.rank}` : `none:${seen.membershipsState}`}</Text>; }
const tree = (qc: QueryClient, extra?: React.ReactNode) => <QueryClientProvider client={qc}><DeskProvider><Probe />{extra}</DeskProvider></QueryClientProvider>;
// Final review item 7: a query keeps a 5-minute garbage-collection timer, also when it was removed while its request
// was still running (I4: the previous account's read completes after the switch), so jest did not exit when this file
// ran on its own. Here no query is ever garbage-collected by time (gcTime Infinity schedules no timer; nothing in these
// tests depends on it), and every client is cleared after its test.
const clients: QueryClient[] = [];
const client = () => { const c = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }); clients.push(c); return c; };
afterEach(() => { for (const c of clients.splice(0)) c.clear(); });
const answer = async (i: number, data: unknown) => { await act(async () => { mockPending[i].resolve({ data, error: null }); }); };

beforeEach(() => { mockUser = "owner"; mockPending.length = 0; mockAuto = null; mockOffline = false; seen = null; });

describe("club mode isolation (WS6)", () => {
  it("I1 a late answer for the PREVIOUS account (owner) arriving after a switch to a player is never shown", async () => {
    const qc = client();
    const r = await render(tree(qc));
    expect(mockPending).toHaveLength(1);                     // owner's my_clubs in flight
    mockUser = "player";
    await act(async () => { await r.rerender(tree(qc)); });
    await waitFor(() => expect(mockPending.length).toBeGreaterThanOrEqual(2));
    const playerCall = mockPending.findIndex((p) => p.user === "player");
    await answer(playerCall, []);                            // the player has no club
    await answer(0, [row("club-a", "owner", 3)]);           // the owner's answer lands late
    await waitFor(() => expect(screen.getByText(/^none:/)).toBeTruthy());
    expect(seen!.club).toBeNull();
    expect(qc.getQueryCache().findAll({ queryKey: ["desk", "owner"] }).filter((q) => q.state.data)).toHaveLength(0);
  });

  it("I2 two answers for the same account in the opposite order: the latest request wins (revoked → no club)", async () => {
    const qc = client();
    await render(tree(qc));
    await act(async () => { void seen!.onRefusal({ message: "forbidden" }); });   // a refusal re-reads while the first read is in flight
    await waitFor(() => expect(mockPending.length).toBeGreaterThanOrEqual(2));
    await answer(mockPending.length - 1, []);                // the newer read: access removed
    await answer(0, [row("club-a", "owner", 3)]);           // the older read answers last
    await waitFor(() => expect(screen.getByText(/^none:/)).toBeTruthy());
  });

  it("I3 offline at opening: no club (the role is never taken from memory)", async () => {
    mockOffline = true;
    const qc = client();
    await render(tree(qc));
    await waitFor(() => expect(screen.getByText("none:error")).toBeTruthy());
  });

  it("I4 a desk read for the previous account that completes after the switch does not reach the new account's screen", async () => {
    mockAuto = { owner: [row("club-a", "owner", 3)], receptionist: [row("club-b", "receptionist", 1)] };
    let release!: (v: string) => void;
    function SlowRead() {
      const d = useDesk();
      const q = useQuery({ queryKey: deskKey(d, "slow"), enabled: !!d.club, queryFn: () => new Promise<string>((res) => { release = res; }) });
      return <Text>{`read:${q.data ?? "-"}`}</Text>;
    }
    const qc = client();
    const r = await render(tree(qc, <SlowRead />));
    await waitFor(() => expect(screen.getByText("club:club-a:owner")).toBeTruthy());
    const ownerRelease = release;
    mockUser = "receptionist";
    await act(async () => { await r.rerender(tree(qc, <SlowRead />)); });
    await waitFor(() => expect(screen.getByText("club:club-b:receptionist")).toBeTruthy());
    await act(async () => { ownerRelease("club-a money"); });
    expect(screen.queryByText("read:club-a money")).toBeNull();
    expect(qc.getQueryCache().findAll({ queryKey: ["desk", "owner"] }).filter((q) => q.state.data !== undefined)).toHaveLength(0);
  });

  it("I5 a staff screen opened by a link (deep link, notification, restored screen) before the club is confirmed renders nothing of a club", async () => {
    const Money = requireClub(() => <Text>money screen</Text>);
    const qc = client();
    await render(tree(qc, <Money />));
    expect(screen.getByText("redirect:/desk")).toBeTruthy();
    expect(screen.queryByText("money screen")).toBeNull();
  });

  it("I6 a player opening a staff link: no membership → redirected, nothing read", async () => {
    mockAuto = { player: [] };
    mockUser = "player";
    const Money = requireClub(() => <Text>money screen</Text>);
    const qc = client();
    await render(tree(qc, <Money />));
    await waitFor(() => expect(screen.getByText("none:ok")).toBeTruthy());
    expect(screen.getByText("redirect:/desk")).toBeTruthy();
  });

  it("I7 selecting a club the account is not a member of never opens it", async () => {
    mockAuto = { owner: [row("club-a", "owner", 3), row("club-c", "manager", 2)] };
    const qc = client();
    await render(tree(qc));
    await waitFor(() => expect(seen!.memberships).not.toBeNull());
    await act(async () => { seen!.selectClub("club-x"); });
    expect(seen!.club?.club_id).not.toBe("club-x");
    await act(async () => { seen!.selectClub("club-c"); });
    expect(seen!.club).toMatchObject({ club_id: "club-c", rank: "manager" });
  });

  it("I8 switching clubs drops the previous club's cached reads", async () => {
    mockAuto = { owner: [row("club-a", "owner", 3), row("club-c", "manager", 2)] };
    const qc = client();
    await render(tree(qc));
    await waitFor(() => expect(seen!.memberships).not.toBeNull());
    await act(async () => { seen!.selectClub("club-a"); });
    qc.setQueryData(deskKey(seen!, "money"), "club-a figures");
    await act(async () => { seen!.selectClub("club-c"); });
    expect(qc.getQueryData(deskKey(seen!, "money"))).toBeUndefined();   // club-c's key: nothing
    expect(qc.getQueryCache().findAll({ queryKey: ["desk", "owner", "server", "club", "club-a"] })).toHaveLength(0);
  });

  it("I11 a revoked membership: every cached read of that club is dropped at the next successful read (review round 2, item 7)", async () => {
    mockAuto = { owner: [row("club-a", "owner", 3), row("club-c", "manager", 2)] };
    const qc = client();
    await render(tree(qc));
    await waitFor(() => expect(seen!.memberships).toHaveLength(2));
    await act(async () => { seen!.selectClub("club-a"); });
    qc.setQueryData(deskKey(seen!, "notes", "b1"), "a staff note about a customer");
    qc.setQueryData(["desk", "owner", "server", "club", "club-c", "manager", "customers"], "club-c customers");
    mockAuto = { owner: [row("club-c", "manager", 2)] };                     // club-a revoked on the server
    await act(async () => { seen!.onRefusal({ message: "forbidden" }); });   // the desk re-reads memberships on a refusal
    await waitFor(() => expect(seen!.memberships).toHaveLength(1));
    expect(qc.getQueryCache().findAll({ queryKey: ["desk", "owner", "server", "club", "club-a"] })).toHaveLength(0);
    expect(qc.getQueryData(["desk", "owner", "server", "club", "club-c", "manager", "customers"])).toBe("club-c customers");
    expect(seen!.club?.club_id).not.toBe("club-a");
    qc.clear();                                                              // no 5-minute garbage-collection timer left
  });

  // Final review (11 Dec, item 3): demotion, in-flight answers, cached reports, pending operations
  it("I12 demotion (manager → receptionist): every read made at the higher rank is dropped at once; the screen asks again at the new rank", async () => {
    mockAuto = { owner: [row("club-a", "manager", 2)] };
    const qc = client();
    await render(tree(qc));
    await waitFor(() => expect(seen!.club?.rank).toBe("manager"));
    const asManager = deskKey(seen!, "reports", "week");
    qc.setQueryData(asManager, "manager-only figures");
    expect(asManager[5]).toBe("manager");
    mockAuto = { owner: [row("club-a", "receptionist", 1)] };
    await act(async () => { seen!.onRefusal({ message: "forbidden" }); });
    await waitFor(() => expect(seen!.club?.rank).toBe("receptionist"));
    await act(async () => { await Promise.resolve(); });
    expect(qc.getQueryData(asManager)).toBeUndefined();
    expect(qc.getQueryCache().findAll({ queryKey: ["desk", "owner", "server", "club", "club-a", "manager"] })).toHaveLength(0);
    expect(deskKey(seen!, "reports", "week")[5]).toBe("receptionist");     // a new read, at the new rank (the server decides)
    qc.clear();
  });
  it("I13 an answer or a mutation result arriving AFTER the demotion under the old rank is removed the moment it lands", async () => {
    mockAuto = { owner: [row("club-a", "manager", 2)] };
    const qc = client();
    await render(tree(qc));
    await waitFor(() => expect(seen!.club?.rank).toBe("manager"));
    const oldKey = deskKey(seen!, "money", "totals");                         // captured by a request started before
    mockAuto = { owner: [row("club-a", "receptionist", 1)] };
    await act(async () => { seen!.onRefusal({ message: "forbidden" }); });
    await waitFor(() => expect(seen!.club?.rank).toBe("receptionist"));
    await act(async () => { qc.setQueryData(oldKey, "late manager answer"); await Promise.resolve(); await Promise.resolve(); });
    expect(qc.getQueryData(oldKey)).toBeUndefined();
    const nowKey = deskKey(seen!, "money", "today");
    await act(async () => { qc.setQueryData(nowKey, "receptionist day"); await Promise.resolve(); });
    expect(qc.getQueryData(nowKey)).toBe("receptionist day");               // what the current rank reads stays
    qc.clear();
  });
  it("I14 a rank-gated screen (reports) open during a demotion goes back to the workspace entry", async () => {
    mockAuto = { owner: [row("club-a", "manager", 2)] };
    const qc = client();
    const Reports = requireClub(() => <Text>reports-screen</Text>, "reports");
    await render(tree(qc, <Reports />));
    await waitFor(() => expect(screen.getByText("reports-screen")).toBeTruthy());
    mockAuto = { owner: [row("club-a", "receptionist", 1)] };
    await act(async () => { seen!.onRefusal({ message: "forbidden" }); });
    await waitFor(() => expect(screen.getByText("redirect:/desk")).toBeTruthy());
    expect(screen.queryByText("reports-screen")).toBeNull();
    qc.clear();
  });

  // 13 Dec (Paul item 1): closing or suspended staff, as the server's club list now reports them (Main's club-list fix)
  it("I15 after revocation, going BACK to a club screen (still in the navigation stack) renders nothing of the club", async () => {
    mockAuto = { owner: [row("club-a", "receptionist", 1)] };
    const Customers = requireClub(() => <Text>customer phones</Text>);
    const qc = client();
    const r = await render(tree(qc, <Customers />));
    await waitFor(() => expect(seen!.club?.club_id).toBe("club-a"));
    expect(screen.getByText("customer phones")).toBeTruthy();
    qc.setQueryData(deskKey(seen!, "customers", ""), ["+961 70 000 001"]);
    mockAuto = { owner: [] };                                                // barred: no longer listed
    await act(async () => { seen!.onRefusal({ message: "forbidden" }); });
    await waitFor(() => expect(seen!.club).toBeNull());
    expect(screen.queryByText("customer phones")).toBeNull();
    r.rerender(tree(qc, <Customers />));                                     // the screen shown again by "back"
    expect(screen.queryByText("customer phones")).toBeNull();
    expect(qc.getQueryCache().findAll({ queryKey: ["desk", "owner", "server", "club", "club-a"] })).toHaveLength(0);
  });

  it("I16 access restored on the server: the club opens normally again, with fresh reads only", async () => {
    mockAuto = { owner: [row("club-a", "receptionist", 1)] };
    const qc = client();
    await render(tree(qc));
    await waitFor(() => expect(seen!.club?.club_id).toBe("club-a"));
    mockAuto = { owner: [] };
    await act(async () => { seen!.onRefusal({ message: "forbidden" }); });
    await waitFor(() => expect(seen!.club).toBeNull());
    mockAuto = { owner: [row("club-a", "receptionist", 1)] };                // suspension lifted / closure cancelled
    await act(async () => { await qc.invalidateQueries({ queryKey: ["desk"] }); });
    await waitFor(() => expect(seen!.club?.club_id).toBe("club-a"));
    expect(seen!.club?.rank).toBe("receptionist");
  });

  it("I17 back from the background: memberships re-read at once, and a club barred meanwhile closes", async () => {
    const { AppState } = jest.requireActual("react-native");
    const listeners: ((s: string) => void)[] = [];
    const prev = AppState.addEventListener;                                  // swapped, then put back as it was
    AppState.addEventListener = ((_e: string, cb: (s: string) => void) => { listeners.push(cb); return { remove: () => {} }; }) as never;
    let r: Awaited<ReturnType<typeof render>> | null = null;
    try {
      mockAuto = { owner: [row("club-a", "manager", 2)] };
      const qc = client();
      r = await render(tree(qc));
      await waitFor(() => expect(seen!.club?.club_id).toBe("club-a"));
      qc.setQueryData(deskKey(seen!, "money", "today"), "today's money");
      mockAuto = { owner: [] };                                              // barred while the phone was locked
      await act(async () => { listeners.forEach((l) => l("background")); });
      await act(async () => { listeners.forEach((l) => l("active")); });
      await waitFor(() => expect(seen!.club).toBeNull());
      expect(qc.getQueryCache().findAll({ queryKey: ["desk", "owner", "server", "club", "club-a"] })).toHaveLength(0);
    } finally { if (r) await r.unmount(); AppState.addEventListener = prev; }
  });

  it("I18 offline: the open club is not closed by a failed read (no verdict from silence); back online, the barred club closes", async () => {
    mockAuto = { owner: [row("club-a", "receptionist", 1)] };
    const qc = client();
    await render(tree(qc));
    await waitFor(() => expect(seen!.club?.club_id).toBe("club-a"));
    mockOffline = true;
    await act(async () => { seen!.onRefusal({ message: "forbidden" }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    mockAuto = { owner: [] }; mockOffline = false;                           // barred meanwhile; the network returns
    await act(async () => { await qc.invalidateQueries({ queryKey: ["desk"] }); });   // React Query refetches on reconnect
    await waitFor(() => expect(seen!.club).toBeNull());
  });

  it("I9 app restart with club mode open: a new provider shows no club until the server answers again", async () => {
    mockAuto = null;
    const qc = client();
    await render(tree(qc));
    expect(screen.getByText(/^none:/)).toBeTruthy();         // nothing remembered from a previous run
    await answer(0, [row("club-a", "owner", 3)]);
    await waitFor(() => expect(screen.getByText("club:club-a:owner")).toBeTruthy());
  });

  it("I10 role changed on the server (owner → receptionist): the next read shows the lower rank, never the remembered one", async () => {
    mockAuto = { owner: [row("club-a", "owner", 3)] };
    const qc = client();
    await render(tree(qc));
    await waitFor(() => expect(screen.getByText("club:club-a:owner")).toBeTruthy());
    mockAuto = { owner: [row("club-a", "receptionist", 1)] };
    await act(async () => { seen!.onRefusal({ message: "forbidden" }); });
    await waitFor(() => expect(screen.getByText("club:club-a:receptionist")).toBeTruthy());
  });
});
