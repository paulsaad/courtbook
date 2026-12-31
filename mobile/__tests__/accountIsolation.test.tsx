/**
 * Account isolation framework (overnight campaign §18). The SAME sequence runs against every personal feature, through
 * the REAL SessionProvider (which empties the cache and bumps the generation on an owner change) and each feature's
 * REAL hook; only the server (supabase.rpc) and Auth's events are driven by the test:
 *   1. A signed in; A's read is held (deferred)          2. switch to B (Auth event)
 *   3. B's read answers                                   4. A's held read answers LATE
 *   5. the screen and the cache show only B's data; nothing of A's is cached under any key
 * Also A → B → A: the second A session never receives the first A session's late answer (generation, not user id).
 */
jest.setTimeout(20_000);
type Held = { fn: string; who: string; resolve: (v: { data: unknown; error: null }) => void };
const mockHeld: Held[] = [];
let mockWho = "A";
const mockAuth = { cb: null as null | ((e: string, s: unknown) => void), session: null as unknown };
jest.mock("../lib/supabase", () => ({ supabase: {
  rpc: (fn: string) => { const who = mockWho; let resolve!: Held["resolve"]; const p = new Promise<{ data: unknown; error: null }>((r) => { resolve = r; }); mockHeld.push({ fn, who, resolve }); return Object.assign(p, { abortSignal: () => p, setHeader: () => p }); },
  from: () => { throw new Error("no table reads expected"); },
  auth: {
    getSession: async () => ({ data: { session: mockAuth.session } }),
    onAuthStateChange: (cb: (e: string, s: unknown) => void) => { mockAuth.cb = cb; return { data: { subscription: { unsubscribe: () => {} } } }; },
    signOut: async () => ({ error: null }),
  },
} }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() }, useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]) }));

import type React from "react";
import { act, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SessionProvider, useSession } from "../lib/session";
import { useFavouriteClubRows } from "../lib/favourites";
import { useMyLevels } from "../lib/games";
import { useBlockedPlayers, useRecentPlayers } from "../lib/safety";
import { useConversationList } from "../lib/conversations";
import { useAgenda } from "../lib/bookings";
import { useMyPhoto } from "../lib/playerPhoto";
import { useUnreadCounts } from "../lib/activity";

const session = (id: string) => ({ user: { id }, access_token: `t-${id}` });
const flush = () => act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); });

/** `leak`: what A's data looks like for this feature (default: the text markers of A); `old`: the first session's. */
type Feature = { name: string; fn: string; answer: (who: string) => unknown; Probe: () => React.ReactElement; leak?: RegExp; old?: RegExp };
const num = (who: string) => (who === "A" ? 4111 : who === "B" ? 4222 : 4999);   // 4999 = the first A session's
const show = (v: unknown) => <Text testID="shown">{JSON.stringify(v ?? null)}</Text>;
function me() { const s = useSession(); return s.status === "signed-in" ? s.session.user.id : null; }
const FEATURES: Feature[] = [
  { name: "favourite clubs", fn: "my_favourite_clubs", answer: (w) => [{ club_id: `club-of-${w}`, name: `Fav ${w}`, slug: w, town: null, cover_url: null }],
    Probe: () => { const id = me(); return show(useFavouriteClubRows(id, true).data); } },
  { name: "sport levels", fn: "my_levels", answer: (w) => [{ sport: "padel", level: w === "A" ? 2 : 5, note: `levels of ${w}` }],
    Probe: () => { const id = me(); return show(useMyLevels({ signedIn: !!id }).data); } },
  { name: "blocked players", fn: "my_blocked_players", answer: (w) => [{ profile_id: `blocked-by-${w}`, name: `Blocked by ${w}` }],
    Probe: () => { const id = me(); return show(useBlockedPlayers(!!id).data); } },
  { name: "recent players", fn: "my_recent_players", answer: (w) => [{ profile_id: `recent-of-${w}`, name: `Recent of ${w}` }],
    Probe: () => { const id = me(); return show(useRecentPlayers(!!id).data); } },
  { name: "conversations", fn: "my_conversations", answer: (w) => [{ match_id: `chat-of-${w}`, title: `Chat of ${w}`, last_at: "2026-12-07T10:00:00Z", unread: 1 }],
    Probe: () => { const id = me(); return show(useConversationList(!!id).rows); } },
  { name: "booking agenda", fn: "my_agenda", answer: (w) => [{ id: `booking-of-${w}`, kind: "booking", start_at: "2026-12-09T10:00:00Z", timezone: "Asia/Beirut" }],
    Probe: () => { const id = me(); return show(useAgenda(!!id).data); } },
  // added 7 Dec (campaign item 9): the player's own photo state, the Bell and Messages counts
  { name: "my photo", fn: "my_photo", answer: (w) => [{ state: "approved", approved_version: num(w), pending_version: null, declined_version: null }],
    Probe: () => { const id = me(); return show(useMyPhoto(id).data); }, leak: /4111/, old: /4999/ },
  { name: "unread counts", fn: "unread_notice_counts", answer: (w) => ({ notices: num(w), messages: num(w) + 1 }),
    Probe: () => { const id = me(); return show(useUnreadCounts({ signedIn: !!id }).data); }, leak: /4111|4112/, old: /4999|5000/ },
];
const LEAK = /of-A|by-A|Fav A|of A|by A/;

async function mount(Probe: () => React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(<QueryClientProvider client={qc}><SessionProvider><Probe /></SessionProvider></QueryClientProvider>);
  return qc;
}
const signInAs = async (id: string | null) => { mockWho = id ?? "-"; await act(async () => { mockAuth.cb?.(id ? "SIGNED_IN" : "SIGNED_OUT", id ? session(id) : null); }); await flush(); };
const answer = async (h: Held | undefined, f: Feature) => { if (!h) return; await act(async () => { h.resolve({ data: f.answer(h.who), error: null }); }); await flush(); };
const held = (f: Feature, who: string) => mockHeld.filter((h) => h.fn === f.fn && h.who === who);
/** Every cached value, as text, so "nothing of A anywhere" can be checked across all keys. */
const cacheText = (qc: QueryClient) => JSON.stringify(qc.getQueryCache().getAll().map((q) => q.state.data ?? null));

beforeEach(() => { mockHeld.length = 0; mockAuth.session = session("A"); mockWho = "A"; });

describe.each(FEATURES.map((f) => [f.name, f] as const))("%s", (_n, f) => {
  test("A → B with A's read answering late: only B's data is shown and cached", async () => {
    const qc = await mount(f.Probe); await flush();
    const aRead = held(f, "A")[0];
    expect(aRead).toBeDefined();                               // A's read is in flight
    await signInAs("B");
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); }); await flush();
    const bReads = held(f, "B");
    expect(bReads.length).toBeGreaterThan(0);                   // B's own read starts without any other trigger
    for (const h of bReads) await answer(h, f);                 // B's read answers
    await answer(aRead, f);                                     // A's answers late
    expect(screen.getByTestId("shown").props.children).not.toMatch(f.leak ?? LEAK);
    expect(cacheText(qc)).not.toMatch(f.leak ?? LEAK);
  });

  test("A → B → A: the second A session never receives the first session's late answer", async () => {
    const qc = await mount(f.Probe); await flush();
    const first = held(f, "A")[0];
    await signInAs("B");
    await signInAs("A");
    const second = held(f, "A").filter((h) => h !== first);
    expect(second.length).toBeGreaterThan(0);                   // the new session asked again
    // the first session's answer arrives late, carrying a marker the second session's answer doesn't have
    await act(async () => { first.resolve({ data: f.answer("A-OLD-SESSION"), error: null }); }); await flush();
    for (const h of second) await answer(h, f);
    expect(cacheText(qc)).not.toMatch(f.old ?? /A-OLD-SESSION/);
    expect(screen.getByTestId("shown").props.children).not.toMatch(f.old ?? /A-OLD-SESSION/);
  });

  test("sign-out with A's read in flight: nothing of A remains in the cache", async () => {
    const qc = await mount(f.Probe); await flush();
    const aRead = held(f, "A")[0];
    await signInAs(null);
    await answer(aRead, f);
    expect(cacheText(qc)).not.toMatch(f.leak ?? LEAK);
  });
});

describe("control: the framework detects a leak", () => {
  test("without SessionProvider's clear, a late answer for A lands where B reads (proves the checks can fail)", async () => {
    const f = FEATURES.find((x) => x.name === "conversations")!;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(<QueryClientProvider client={qc}><f.Probe /></QueryClientProvider>);   // no SessionProvider: signed-out probe
    // simulate a provider that switched owner WITHOUT clearing: write A's late answer into the shared key directly
    qc.setQueryData(["conversations"], { pages: [f.answer("A")], pageParams: [null] });
    expect(cacheText(qc)).toMatch(/of A|of-A/);
  });
});
