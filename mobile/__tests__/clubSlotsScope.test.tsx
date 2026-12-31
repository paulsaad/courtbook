/** Perf campaign (7 Dec): a club's page reads only its own club's slots once the club's name is known (lib/queries.ts). */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
import { clubSlotsSearch } from "../lib/queries";
import { clubsFromSlots, tilesFor, type DaySlot } from "../lib/courts";

const info = (o: Partial<Parameters<typeof clubSlotsSearch>[0]>) => ({ isFetched: false, isError: false, ...o });
describe("clubSlotsSearch", () => {
  it("narrows by the club's name as read from the server", () => {
    expect(clubSlotsSearch(info({ isFetched: true, data: { club: { name: "  Beirut Padel 50% " } } }))).toEqual({ search: "Beirut Padel 50%", ready: true });
  });
  it("waits for the club's details; then, if there is no name (unknown club, failed read), reads every club as before", () => {
    expect(clubSlotsSearch(info({}))).toEqual({ search: null, ready: false });
    expect(clubSlotsSearch(info({ isFetched: true, data: { club: null } }))).toEqual({ search: null, ready: true });
    expect(clubSlotsSearch(info({ isError: true }))).toEqual({ search: null, ready: true });
    expect(clubSlotsSearch(info({ isPaused: true }))).toEqual({ search: null, ready: true });
  });
  it("a name holding the pattern escape character is never used as a search", () => {
    expect(clubSlotsSearch(info({ isFetched: true, data: { club: { name: "A\\B" } } }))).toEqual({ search: null, ready: true });
  });
  it("the page's tiles are the same from the narrowed answer as from every club's answer (other clubs' rows are ignored by id)", () => {
    const row = (club: string, court: string, start: string, free = 90): DaySlot => ({ club_id: club, club_name: club, slug: club, town: null, district: null, price_from: 30, sports: ["padel"], slot_minutes: 30, min_minutes: 60, max_minutes: 120, service_fee_usd: 0, hold_minutes: 10, cancel_cutoff_hours: 6, timezone: "Asia/Beirut", court_id: court, court_name: court, court_sport: "padel", start_at: start, free_minutes: free, is_demo: false } as unknown as DaySlot);
    const mine = [row("k1", "c1", "2026-12-08T16:00:00Z"), row("k1", "c2", "2026-12-08T16:30:00Z", 60)];
    const all = [...mine, row("k2", "x1", "2026-12-08T16:00:00Z"), row("k3", "x2", "2026-12-08T17:00:00Z")];
    const narrowed = [...mine, row("k2", "x1", "2026-12-08T16:00:00Z")];   // a second club whose name contains this one's
    expect(tilesFor(narrowed, "k1", 60)).toEqual(tilesFor(all, "k1", 60));
    expect(clubsFromSlots(narrowed).find((c) => c.id === "k1")).toEqual(clubsFromSlots(all).find((c) => c.id === "k1"));
  });
});
