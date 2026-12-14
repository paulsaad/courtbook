/**
 * B9 (club access lifecycle): the club workspace never carries one account's club, cached desk data or unconfirmed
 * walk-ins (guest names and phones) over to another account, and a refusal re-reads the memberships so a club the
 * account no longer has closes. Rendered with the real DeskProvider; the session and the server are stand-ins.
 */
import { act, render, screen, waitFor } from "@testing-library/react-native";
import { Text } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let mockUser: string | null = "alice";
jest.mock("../lib/session", () => ({
  useSession: () => (mockUser ? { status: "signed-in", session: { user: { id: mockUser } } } : { status: "signed-out" }),
}));
// the phone's secure storage, in memory (the real module is native): what is written stays until deleted
const mockSecure = new Map<string, string>();
jest.mock("../lib/secureStorage", () => ({
  ChunkedSecureStore: {
    getItem: async (k: string) => mockSecure.get(k) ?? null,
    setItem: async (k: string, v: string) => { mockSecure.set(k, v); },
    removeItem: async (k: string) => { mockSecure.delete(k); },
  },
}));
const mockKeystore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => mockKeystore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => { mockKeystore.set(k, v); },
  deleteItemAsync: async (k: string) => { mockKeystore.delete(k); },
}));
jest.mock("../lib/testBuild", () => ({ TEST_BUILD: false }));
const row = (club_id: string, role: string, rank: number) => ({ club_id, slug: club_id, name: club_id, role, rank, timezone: "Asia/Beirut", payment_mode: "at_desk", published: true, is_demo: true });
const mockMemberships: Record<string, ReturnType<typeof row>[]> = {
  alice: [row("club-a", "owner", 3)],
  bob: [row("club-b", "receptionist", 1)],
};
const mockCalls: string[] = [];
jest.mock("../lib/supabase", () => ({
  supabase: {
    rpc: async (fn: string) => {
      mockCalls.push(`${fn}:${mockUser}`);
      if (fn === "my_clubs") return { data: mockUser ? mockMemberships[mockUser] ?? [] : [], error: null };
      return { data: null, error: { message: "forbidden" } };
    },
  },
}));

import { DeskProvider, deskKV, paymentKV, useDesk } from "../lib/desk/context";
import { beginWalkIn, pendingWalkIns } from "../lib/desk/walkIn";
import { pendingPayments, recordPayment } from "../lib/desk/payments";

let seen: ReturnType<typeof useDesk> | null = null;
function Probe() { seen = useDesk(); return <Text>{seen.club?.club_id ?? "none"}</Text>; }
const tree = (qc: QueryClient) => <QueryClientProvider client={qc}><DeskProvider><Probe /></DeskProvider></QueryClientProvider>;

describe("club workspace across accounts (B9)", () => {
  beforeEach(() => { mockUser = "alice"; mockCalls.length = 0; seen = null; });

  it("memberships come from the server for THIS account; another account sees only its own club", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const r = await render(tree(qc));
    await waitFor(() => expect(screen.getByText("club-a")).toBeTruthy());
    expect(seen!.club?.rank).toBe("owner");
    mockUser = "bob";
    await act(async () => { await r.rerender(tree(qc)); });
    await waitFor(() => expect(screen.getByText("club-b")).toBeTruthy());
    expect(seen!.club?.rank).toBe("receptionist");
    expect(mockCalls).toEqual(expect.arrayContaining(["my_clubs:alice", "my_clubs:bob"]));
  });

  it("signing out shows no club, and every unconfirmed walk-in (guest name, phone) on the phone is forgotten", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await beginWalkIn(deskKV, "alice.club-a", { club: "club-a", court: "k", start: "s", end: "e", name: "Guest", phone: "+961 3 000 000" }, () => "req-1");
    const r = await render(tree(qc));
    await waitFor(() => expect(screen.getByText("club-a")).toBeTruthy());
    mockUser = null;
    await act(async () => { await r.rerender(tree(qc)); });
    await waitFor(() => expect(screen.getByText("none")).toBeTruthy());
    await waitFor(async () => expect((await pendingWalkIns(deskKV, "alice.club-a")).live).toHaveLength(0));
    expect(qc.getQueryCache().findAll({ queryKey: ["desk", "alice"] })).toHaveLength(0);
  });

  it("an unconfirmed PAYMENT outlives sign-out for its own account (no personal data in it) and is never visible to another", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const lost = async () => ({ networkLost: true, error: { message: "Network request failed" } });
    expect((await recordPayment(paymentKV, "alice.club-a", { booking: "b1", cents: 4800, method: "cash", seen: 4800, rev: 0 }, "pay-1", lost)).kind).toBe("uncertain");
    const r = await render(tree(qc));
    await waitFor(() => expect(screen.getByText("club-a")).toBeTruthy());
    mockUser = "bob";
    await act(async () => { await r.rerender(tree(qc)); });
    await waitFor(() => expect(screen.getByText("club-b")).toBeTruthy());
    expect(await pendingPayments(paymentKV, "bob.club-b")).toEqual({ kind: "ok", list: [] });
    expect(await pendingPayments(paymentKV, "alice.club-a")).toEqual({ kind: "ok", list: [expect.objectContaining({ id: "pay-1", booking: "b1" })] });
  });

  it("a refusal re-reads the memberships; a club the account lost closes", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const r = await render(tree(qc));
    await waitFor(() => expect(screen.getByText("club-a")).toBeTruthy());
    mockMemberships.alice = [];                       // removed from the club while the app is open
    await act(async () => { seen!.onRefusal({ message: "forbidden" }); });
    await waitFor(() => expect(screen.getByText("none")).toBeTruthy());
    mockMemberships.alice = [row("club-a", "owner", 3)];
  });

  it("a refusal that is not about access (slot_taken) does not re-read", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const r = await render(tree(qc));
    await waitFor(() => expect(screen.getByText("club-a")).toBeTruthy());
    const before = mockCalls.length;
    await act(async () => { seen!.onRefusal({ message: "slot_taken" }); });
    expect(mockCalls.length).toBe(before);
  });

  it("the sample club is never offered outside test builds", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(tree(qc));
    await waitFor(() => expect(seen).not.toBeNull());
    await act(async () => { seen!.setUseSample(true); });
    expect(seen!.source.origin).toBe("server");
  });
});
