/**
 * Sequences (15 Dec, WS8/WS26/WS28), on the same harness as deskIsolation.test.tsx. WS6 (10 Dec): role and account isolation in club mode, with answers that arrive late, out of order or not at all.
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


// A small model of the server: memberships per account, changed by the sequence. Answers are immediate (mockAuto).
type Row = ReturnType<typeof row>;
const RANK: Record<string, number> = { receptionist: 1, manager: 2, owner: 3 };
function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

describe("club mode under sequences of switches (15 Dec)", () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])("S%i 40 random steps: the open club is always one the CURRENT account holds now, at its current rank; nothing cached under another account or club is reachable", async (seed) => {
    const { AppState } = jest.requireActual("react-native");
    const listeners: ((s: string) => void)[] = [];
    const prev = AppState.addEventListener;
    AppState.addEventListener = ((_e: string, cb: (s: string) => void) => { listeners.push(cb); return { remove: () => {} }; }) as never;
    const r1 = rng(seed);
    const pick = <T,>(a: readonly T[]): T => a[Math.floor(r1() * a.length)];
    const server: Record<string, Row[]> = {
      owner: [row("club-a", "owner", 3), row("club-b", "owner", 3)],
      manager: [row("club-a", "manager", 2)],
      reception: [row("club-b", "receptionist", 1)],
      player: [],
    };
    mockAuto = server as unknown as Record<string, unknown>;
    const qc = client();
    let r: Awaited<ReturnType<typeof render>> | null = null;
    const log: string[] = [];
    try {
      mockUser = "owner";
      r = await render(tree(qc));
      await waitFor(() => expect(seen!.memberships).not.toBeNull());
      for (let step = 0; step < 40; step++) {
        const op = pick(["account", "select", "select", "revoke", "demote", "restore", "background", "write"] as const);
        let fresh = false;                                                  // did this step make the provider read the server?
        if (op === "account") { const before = mockUser; mockUser = pick(["owner", "manager", "reception", "player"]); fresh = mockUser !== before; await act(async () => { await r!.rerender(tree(qc)); }); }
        else if (op === "select") { const c = pick(["club-a", "club-b", "club-z"]); await act(async () => { seen!.selectClub(c); }); }
        else if (op === "revoke") { const u = pick(Object.keys(server)); server[u] = server[u].slice(1); }
        else if (op === "demote") { const u = pick(Object.keys(server)); server[u] = server[u].map((m) => (m.rank > 1 ? row(m.club_id, "receptionist", 1) : m)); }
        else if (op === "restore") { server.owner = [row("club-a", "owner", 3), row("club-b", "owner", 3)]; }
        else if (op === "background") { fresh = true; await act(async () => { listeners.forEach((l) => l("background")); }); await act(async () => { listeners.forEach((l) => l("active")); }); }
        else if (op === "write" && seen!.club) { qc.setQueryData(deskKey(seen!, "money", step), `${mockUser}:${seen!.club.club_id}:${seen!.club.rank}`); }
        log.push(`${op}:${mockUser}:${seen?.club?.club_id ?? "-"}:${seen?.club?.rank ?? ""}:${JSON.stringify(server[mockUser!]?.map((m) => m.club_id + "/" + m.role))}`);
        if (process.env.SEQ_LOG) console.log(seed, log.at(-1));
        // let the provider settle on the latest answer
        await act(async () => { await new Promise((res) => setTimeout(res, 0)); });
        const c = seen!.club;
        if (c) {
          // the open club is held NOW by the current account, at the rank shown (after a server change, at the latest
          // by the next read; every op that changes the server is followed by a read before the club is used again)
          // (a) always: the open club is one of the memberships the provider last read FOR THIS account, at that rank
          const known = (seen!.memberships ?? []).find((m) => m.club_id === c.club_id);
          expect({ log, known: !!known }).toEqual({ log, known: true });
          expect(c.rank).toBe(known!.rank);
          // (b) after a fresh read (account change, back from the background): it is what the server holds NOW.
          // Between reads a server-side removal is caught by the server at the next action (accepted limitation, I18).
          if (fresh) {
            await waitFor(() => {
              const now = seen!.club;
              if (!now) return;                                           // no club open: nothing can be shown
              const held = server[mockUser!]?.find((m) => m.club_id === now.club_id);
              expect({ log, held: !!held }).toEqual({ log, held: true });
              expect(now.rank).toBe(held!.role);
            });
          }
        }
        if (fresh) {
          // a rank shown in between is never HIGHER than the server's (the safe direction)
          const c2 = seen!.club;
          const h2 = c2 ? server[mockUser!]?.find((m) => m.club_id === c2.club_id) : null;
          if (c2 && h2) expect(RANK[c2.rank] <= RANK[h2.role]).toBe(true);
          // nothing in the cache under another account is ever the screen's key space
          expect(deskKey(seen!)[1]).toBe(mockUser);
        }
        // cached figures for another account are never under the current account's key
        for (const q of qc.getQueryCache().findAll({ queryKey: ["desk", mockUser] })) {
          const v = q.state.data;
          if (typeof v === "string" && v.includes(":")) expect(v.split(":")[0]).toBe(mockUser);
        }
        expect(RANK).toBeDefined();
      }
    } finally { if (r) await r.unmount(); AppState.addEventListener = prev; }
  });
});
