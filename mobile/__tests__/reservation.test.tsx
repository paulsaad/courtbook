let mockToken = 0;
jest.mock("expo-crypto", () => ({ randomUUID: () => `tok-${++mockToken}` }));
// rpc behaves like a supabase-js query: a promise with setHeader (the reservation sets its own Authorization header);
// the stored session is u1's, as after store.setUser("u1").
const mockRpcInner = jest.fn();
const mockLookup = jest.fn();   // my_booking_by_token (M1), the recovery read
const mockHeaders: string[] = [];
// my_booking: the recovered booking's own row, checked against the reservation it was sent for (WS2). By default it is
// the selection's booking (club, 14:30–16:00 UTC, $45, no fee); a test may give another.
const mockBookingRow: { current: ((id: string) => Record<string, unknown>) | null } = { current: null };
const mockMyBooking = (id: string) => ({ id, player_id: "u1", club_id: "club", court_id: "c0000000-0000-4000-8000-00000000c0c0", status: "confirmed", start_at: "2026-11-15T14:30:00.000Z", end_at: "2026-11-15T16:00:00.000Z",
  price_usd: 45, fee_usd: 0, club_name: "Batroun Padel", club_slug: "b", club_timezone: "Asia/Beirut", club_cancel_cutoff_hours: 6, ...(mockBookingRow.current?.(id) ?? {}) });
jest.mock("../lib/supabase", () => ({ supabase: {
  rpc: (...a: unknown[]) => {
    const p = Promise.resolve(a[0] === "my_booking_by_token" ? mockLookup(...a)
      : a[0] === "my_booking" ? { data: [mockMyBooking((a[1] as { p_booking: string }).p_booking)], error: null }
      : mockRpcInner(...a));
    return Object.assign(p, { setHeader(n: string, v: string) { mockHeaders.push(`${n}: ${v}`); return p; } });
  },
  from: jest.fn(),
  auth: { getSession: async () => ({ data: { session: { user: { id: "u1" }, access_token: "jwt-u1" } } }) },
} }));
jest.mock("../lib/secureStorage", () => ({ ChunkedSecureStore: {} }));
import { act, renderHook } from "@testing-library/react-native";
import { setNet } from "./fixtures/net";
import { connectivity } from "../lib/connectivityLive";
import { supabase } from "../lib/supabase";
import { MESSAGES, useReservation, type Selection } from "../lib/reservation";
import { PendingReservations, QUIET_MS, __useStoreForTests, realDeps, reservations } from "../lib/pendingReservation";

/** The club screen's hook, over the real store, the real reserve() and lookup, and a fake database. */
const rpc = mockRpcInner;
const from = supabase.from as jest.Mock;
const lost = () => Promise.resolve({ data: null, error: { message: "TypeError: Network request failed", code: "" } });
const lookup = (result: { data: { id: string; status: string } | null; error: unknown }) => {
  // the recovery read (M1: my_booking_by_token) sets the owner's Authorization header (#197 round 4); the row carries its owner
  mockLookup.mockReturnValueOnce({ data: result.data ? [{ ...result.data, player_id: "u1" }] : [], error: result.error });
};
void from;
const sel = (key = "court|16:30|90", clubId = "club"): Selection => ({
  key, mode: "at_desk", clubId, clubName: "Batroun Padel", timezone: "Asia/Beirut", courtId: "c0000000-0000-4000-8000-00000000c0c0", courtName: "Padel 1",
  date: "2026-11-15", start: "2026-11-15T14:30:00.000Z", minutes: 90, price: 45,
  quote: { v: 1, court_id: "c0000000-0000-4000-8000-00000000c0c0", start_at: "2026-11-15T14:30:00.000Z", end_at: "2026-11-15T16:00:00.000Z", payment_mode: "at_desk", currency: "USD",
    court_price: 45, platform_fee: 0, online_amount: 0, at_club_amount: 45, total: 45 },
});
/** reserve_quoted's answer for a booking (Main's 0130 shape); ids are uuids */
const U = (b: string) => `${b.padEnd(8, "0")}-0000-4000-8000-000000000000`;
const booked = (b: string) => ({ data: { result: "booked", booking_id: U(b), payment_id: null, hold_expires_at: null, replayed: false, status: "confirmed", quote: sel().quote }, error: null });
const flush = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });

let clock = 1_000_000;
const disk = new Map<string, string>();
beforeEach(async () => {
  rpc.mockReset();
  mockHeaders.length = 0;
  from.mockReset();
  mockToken = 0;
  clock = 1_000_000;
  disk.clear();
  setNet(true);
  const store = new PendingReservations({
    ...realDeps,
    storage: { getItem: async (k) => disk.get(k) ?? null, setItem: async (k, v) => { disk.set(k, v); }, removeItem: async (k) => { disk.delete(k); } },
    now: () => clock,
  });
  __useStoreForTests(store);
  await store.setUser("u1");
});

async function setup(clubId = "club") {
  const onReserved = jest.fn();
  const view = await renderHook(() => useReservation({ clubId, onReserved }));
  return { onReserved, view };
}

it("locks while the request is out: a second tap sends nothing", async () => {
  let release!: (v: unknown) => void;
  rpc.mockReturnValueOnce(new Promise((r) => { release = r; }));
  const { view, onReserved } = await setup();
  await act(async () => { void view.result.current.submit(sel(), "u1"); });
  await flush();
  expect(view.result.current.locked).toBe(true);
  expect(view.result.current.pending?.key).toBe(sel().key);
  await act(async () => { void view.result.current.submit(sel("other|17:00|60"), "u1"); });
  expect(rpc).toHaveBeenCalledTimes(1);
  await act(async () => { release(booked("b1")); });
  await flush();
  expect(onReserved).toHaveBeenCalledWith(U("b1"), "confirmed");
  expect(view.result.current.locked).toBe(false);
});

it("offline: sends nothing and says so", async () => {
  setNet(false);
  const { view } = await setup();
  await act(async () => { await view.result.current.submit(sel(), "u1"); });
  expect(rpc).not.toHaveBeenCalled();
  expect(view.result.current.problem).toBe(MESSAGES.offline);
  expect(view.result.current.locked).toBe(false);
});

it("returning from another app, unreachable while the display waits: still sends nothing (safeguard not delayed)", async () => {
  // iPhone 11, 3 Dec: the offline bar now waits a few seconds after a foreground before showing a reachability blip.
  // The reservation's own check reads the strict signal, so a tap in that window is held back exactly as before.
  connectivity.foreground();
  connectivity.report({ isConnected: true, isInternetReachable: false });
  expect(connectivity.shownOnline()).toBe(true);   // the bar is not shown yet
  const { view } = await setup();
  await act(async () => { await view.result.current.submit(sel(), "u1"); });
  expect(rpc).not.toHaveBeenCalled();
  expect(view.result.current.problem).toBe(MESSAGES.offline);
  setNet(true);
});

it("no answer, then back online: finds the booking by its token instead of assuming", async () => {
  rpc.mockImplementation(() => { setNet(false); return lost(); });
  const { view, onReserved } = await setup();
  await act(async () => { await view.result.current.submit(sel(), "u1"); });
  await flush();
  expect(view.result.current.phase).toBe("uncertain");
  expect(view.result.current.locked).toBe(true); // still showing exactly what was sent
  expect(view.result.current.problem).toBe(MESSAGES.uncertain);
  expect(onReserved).not.toHaveBeenCalled();
  lookup({ data: { id: U("b7"), status: "confirmed" }, error: null });
  mockHeaders.length = 0;
  await act(async () => { setNet(true); reservationsRecheck(); });
  await flush();
  expect(mockLookup).toHaveBeenCalledWith("my_booking_by_token", { p_token: "tok-1" });
  expect(mockHeaders).toContain("Authorization: Bearer jwt-u1");
  expect(onReserved).toHaveBeenCalledWith(U("b7"), "confirmed");
}, 15_000);

it("no answer, and later the database has no such booking: unlocks, and trying again reuses the token", async () => {
  rpc.mockImplementationOnce(lost).mockImplementationOnce(lost).mockImplementationOnce(lost);
  lookup({ data: null, error: null }); // too soon to believe
  const { view, onReserved } = await setup();
  await act(async () => { await view.result.current.submit(sel(), "u1"); });
  await flush();
  expect(view.result.current.phase).toBe("uncertain");
  expect(view.result.current.problem).toBe(MESSAGES.settling);
  clock += QUIET_MS;
  lookup({ data: null, error: null });
  await act(async () => { await view.result.current.check(); });
  expect(view.result.current.phase).toBe("idle");
  expect(view.result.current.problem).toBe(MESSAGES.absent);
  rpc.mockResolvedValueOnce(booked("b8"));
  await act(async () => { await view.result.current.submit(sel(), "u1"); });
  await flush();
  expect(new Set(rpc.mock.calls.map((c) => c[1].p_token))).toEqual(new Set(["tok-1"]));
  expect(onReserved).toHaveBeenCalledWith(U("b8"), "confirmed");
}, 15_000);

it("a refusal is final, unlocks, and a different selection gets a new token", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { message: "slot_taken", code: "P0001" } });
  const { view } = await setup();
  await act(async () => { await view.result.current.submit(sel(), "u1"); });
  expect(view.result.current.phase).toBe("idle");
  expect(view.result.current.problem).toBe("That slot was just taken.");
  expect(view.result.current.refused).toBe(true);   // the club screen re-reads its free times on this (D9)
  rpc.mockResolvedValueOnce(booked("b2"));
  await act(async () => { await view.result.current.submit(sel("court|17:00|90"), "u1"); });
  expect(rpc.mock.calls.map((c) => c[1].p_token)).toEqual(["tok-1", "tok-2"]);
});

it("another club's screen while one is unresolved: blocked, says why, sends nothing", async () => {
  rpc.mockImplementation(() => { setNet(false); return lost(); });
  const first = await setup("club");
  await act(async () => { await first.view.result.current.submit(sel(), "u1"); });
  await flush();
  await act(async () => { await first.view.unmount(); });
  rpc.mockReset();
  setNet(true);
  from.mockImplementation(() => { throw new Error("lookup must not decide here"); });
  const other = await setup("club-2");
  expect(other.view.result.current.blockedBy?.clubId).toBe("club");
  expect(other.view.result.current.locked).toBe(false);
  expect(other.view.result.current.problem).toBe(MESSAGES.blocked);
  await act(async () => { await other.view.result.current.submit(sel("court2|18:00|60", "club-2"), "u1"); });
  expect(rpc).not.toHaveBeenCalled();
}, 15_000);

// what the root watcher does when the connection returns
function reservationsRecheck() { reservations().recheckIfWaiting(); }

afterAll(() => reservations().dispose());

it("review of #197: every reservation call carries u1's own token, not whichever session is stored", async () => {
  const { view } = await setup();
  rpc.mockImplementation(lost);
  await act(async () => { await view.result.current.submit(sel(), "u1"); });
  await flush();
  expect(mockHeaders.length).toBeGreaterThan(0);
  expect(new Set(mockHeaders)).toEqual(new Set(["Authorization: Bearer jwt-u1"]));
});

describe("review of #353: a committed first call whose answer was lost, then a definitive-looking refusal", () => {
  it.each([
    ["the function missing (PGRST202)", { data: null, error: { code: "PGRST202", message: "Could not find the function public.reserve_quoted" } }],
    ["slot_taken (the original call took it)", { data: null, error: { code: "P0001", message: "slot_taken" } }],
  ])("%s: never 'not booked'; the token is reconciled and the committed booking is found", async (_n, refusal) => {
    rpc.mockImplementationOnce(lost).mockResolvedValueOnce(refusal);
    const { view, onReserved } = await setup();
    await act(async () => { await view.result.current.submit(sel(), "u1"); });
    await flush();
    expect(view.result.current.phase).toBe("uncertain");
    expect(view.result.current.problem).not.toBe("That slot was just taken.");
    expect(onReserved).not.toHaveBeenCalled();
    clock += QUIET_MS;
    lookup({ data: { id: U("b7"), status: "confirmed" }, error: null });
    await act(async () => { reservationsRecheck(); });
    await flush();
    expect(mockLookup).toHaveBeenCalledWith("my_booking_by_token", { p_token: "tok-1" });
    expect(onReserved).toHaveBeenCalledWith(U("b7"), "confirmed");
  }, 15_000);

  it("an unverifiable success (no recorded amounts) is not continued: recovered by token, then opened from the database's own row", async () => {
    rpc.mockResolvedValue({ data: { result: "held", booking_id: U("b9"), payment_id: U("a9"), hold_expires_at: "t", replayed: false, status: "pending", quote: { court_price: 1 } }, error: null });
    const { view, onReserved } = await setup();
    await act(async () => { await view.result.current.submit(sel(), "u1"); });
    await flush();
    expect(view.result.current.phase).toBe("uncertain");
    expect(onReserved).not.toHaveBeenCalled();                     // never "go and pay" on unverified amounts
    clock += QUIET_MS;
    lookup({ data: { id: U("b9"), status: "pending" }, error: null });
    await act(async () => { reservationsRecheck(); });
    await flush();
    expect(onReserved).toHaveBeenCalledWith(U("b9"), "pending");    // the payment screen then reads the server's own amounts
  }, 15_000);
});

describe("WS2: a recovered booking is checked against the reservation it was sent for", () => {
  afterEach(() => { mockBookingRow.current = null; });
  it.each([
    ["another start time", { start_at: "2026-11-15T15:00:00.000Z", end_at: "2026-11-15T16:30:00.000Z" }],
    ["another club", { club_id: "club-2" }],
    ["another court price", { price_usd: 40 }],
    ["a fee where none was accepted", { fee_usd: 2 }],
    // WS3 (overnight 7→8 Dec): club, times and price identical, but ANOTHER court of the same club (staff moved it, or a
    // second court with the same schedule): not the booking the player made
    ["another court of the same club, same times and price", { court_id: "c0000000-0000-4000-8000-00000000c0c1" }],
    ["no court on the booking", { court_id: null }],
    ["the club changed its payment model since the quote was accepted", { club_payment_mode: "fee_online" }],
    ["a negative recorded price", { price_usd: -45 }],
  ])("%s: opened on the booking screen as 'unverified' (never 'not booked', never the payment screen)", async (_n, diff) => {
    rpc.mockImplementation(lost);
    mockBookingRow.current = () => diff;
    const { view, onReserved } = await setup();
    await act(async () => { await view.result.current.submit(sel(), "u1"); });
    await flush();
    clock += QUIET_MS;
    lookup({ data: { id: U("b7"), status: "pending" }, error: null });
    await act(async () => { reservationsRecheck(); });
    await flush();
    expect(onReserved).toHaveBeenCalledWith(U("b7"), "unverified");
  }, 15_000);
  it("a malformed booking id from the token lookup: unreadable, so never 'not booked' and never opened or paid", async () => {
    rpc.mockImplementation(lost);
    const { view, onReserved } = await setup();
    await act(async () => { await view.result.current.submit(sel(), "u1"); });
    await flush();
    clock += QUIET_MS;
    lookup({ data: { id: "not-a-uuid", status: "pending" }, error: null });
    await act(async () => { reservationsRecheck(); });
    await flush();
    expect(onReserved).not.toHaveBeenCalled();
    expect(view.result.current.phase).toBe("uncertain");                    // still the open question, shown as such
  }, 15_000);
  it("the booking row cannot be read: still found (never 'not booked'), 'unverified'", async () => {
    rpc.mockImplementation(lost);
    mockBookingRow.current = () => ({ start_at: "garbage" });
    const { view, onReserved } = await setup();
    await act(async () => { await view.result.current.submit(sel(), "u1"); });
    await flush();
    clock += QUIET_MS;
    lookup({ data: { id: U("b8"), status: "confirmed" }, error: null });
    await act(async () => { reservationsRecheck(); });
    await flush();
    expect(onReserved).toHaveBeenCalledWith(U("b8"), "unverified");
  }, 15_000);
});
