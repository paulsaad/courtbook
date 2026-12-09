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
jest.mock("../lib/testBuild", () => ({ TEST_BUILD: false }));
const mockMemberships: Record<string, { club_id: string; slug: string; name: string; rank: string }[]> = {
  alice: [{ club_id: "club-a", slug: "a", name: "A", rank: "owner" }],
  bob: [{ club_id: "club-b", slug: "b", name: "B", rank: "receptionist" }],
};
const mockCalls: string[] = [];
jest.mock("../lib/supabase", () => ({
  supabase: {
    rpc: async (fn: string) => {
      mockCalls.push(`${fn}:${mockUser}`);
      if (fn === "my_club_memberships") return { data: mockUser ? mockMemberships[mockUser] ?? [] : [], error: null };
      return { data: null, error: { message: "forbidden" } };
    },
  },
}));

import { DeskProvider, deskKV, useDesk } from "../lib/desk/context";
import { beginWalkIn, pendingWalkIns } from "../lib/desk/walkIn";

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
    expect(mockCalls).toEqual(expect.arrayContaining(["my_club_memberships:alice", "my_club_memberships:bob"]));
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

  it("a refusal re-reads the memberships; a club the account lost closes", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const r = await render(tree(qc));
    await waitFor(() => expect(screen.getByText("club-a")).toBeTruthy());
    mockMemberships.alice = [];                       // removed from the club while the app is open
    await act(async () => { seen!.onRefusal({ message: "forbidden" }); });
    await waitFor(() => expect(screen.getByText("none")).toBeTruthy());
    mockMemberships.alice = [{ club_id: "club-a", slug: "a", name: "A", rank: "owner" }];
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
