// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

/**
 * The Courts list on a 0129 database (campaign WS2): pages of clubs from club_day_summary, a club's courts and other
 * times from club_slots only on a tap, a keyset cursor for "Show more clubs", the whole list for Near me.
 */
type Call = [string, Record<string, unknown>?];
const sent: Call[] = [];
const db = { clubs: [] as Record<string, unknown>[], slots: {} as Record<string, { court_id: string; start_at: string; free_minutes: number }[]>, summaryMissing: false, dupAtBoundary: false,
  order: null as string[] | null, hidden: new Set<string>() };
vi.mock("next/link", () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      sent.push([fn, args]);
      if (fn === "club_day_summary") {
        if (db.summaryMissing) return { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
        const i = args.p_after ? db.clubs.findIndex((c) => c.club_id === args.p_after) + 1 : 0;
        const from = db.dupAtBoundary && i > 0 ? i - 1 : i;   // a club published meanwhile shifted the list by one
        return { data: db.clubs.slice(from, from + Number(args.p_limit)).map((c) => ({ ...c, total_clubs: db.clubs.length })), error: null };
      }
      if (fn === "club_day_order") return db.order ? { data: [{ ids: db.order, total: db.order.length, as_of: "now" }], error: null } : { data: null, error: { code: "PGRST202", message: "missing" } };
      if (fn === "club_day_summary_for") {   // the rows of those ids that are still listed, in the order asked, with today's names
        const ids = args.p_ids as string[];
        return { data: ids.filter((i) => !db.hidden.has(i)).map((i) => db.clubs.find((c) => c.club_id === i)).filter(Boolean), error: null };
      }
      if (fn === "club_slots") return { data: db.slots[String(args.p_club)] ?? [], error: null };
      if (fn === "club_day_slots") return { data: [], error: null };
      if (fn === "quote_price") return { data: 25, error: null };
      return { data: null, error: { code: "PGRST202", message: "missing" } };
    },
    from: (t: string) => ({ select: () => ({ eq: (_c: string, v: unknown) => {
      sent.push(["from", { t, v }]);
      const res = t === "clubs" && _c === "active" ? { data: db.clubs.map((c, i) => ({ id: c.club_id, lat: 33.9 + i * 0.01, lng: 35.5 })), error: null }
        : t === "clubs" ? { data: { payment_mode: "at_desk", is_demo: false }, error: null }
        : { data: [{ id: `${v}-c1`, name: "Court A" }, { id: `${v}-c2`, name: "Court B" }], error: null };
      return { then: (ok: (r: unknown) => void) => ok(res), single: async () => res, maybeSingle: async () => res };
    } }) }),
  }),
}));
const CourtsDay = (await import("./CourtsDay")).default;
const { PAGE_SIZE } = await import("./availability");

const T = (h: number, m = 0) => `2026-12-08T${String(h - 2).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+00:00`;   // Beirut = UTC+2
const club = (n: number, over: Record<string, unknown> = {}) => ({
  club_id: `club-${String(n).padStart(3, "0")}`, club_name: `Club ${String(n).padStart(3, "0")}`, slug: `c${n}`, town: null, district: null, price_from: 20, sports: ["padel"],
  slot_minutes: 30, min_minutes: 60, max_minutes: 120, service_fee_usd: 1, hold_minutes: 10, cancel_cutoff_hours: 6, timezone: "Asia/Beirut", is_demo: false,
  free_starts: 9, courts_free: 2, first_free_at: T(8), longest_free_minutes: 120, total_clubs: 0,
  first_starts: [T(8), T(8, 30), T(9), T(9, 30), T(10), T(10, 30)], start_times: 9, ...over });
const page = () => ({ clubs: db.clubs.slice(0, PAGE_SIZE).map((c) => ({ ...c, total_clubs: db.clubs.length })) as never[], total: db.clubs.length, slots: null });
const mount = () => render(<CourtsDay areas={[]} sports={[{ code: "padel", name_en: "Padel", name_ar: "", sort_order: 1, active: true }]} today="2026-12-08" date="2026-12-08" query=""
  initial={page()} initialError={false} signedIn={false} resume={null} />);
const calls = (fn: string) => sent.filter((c) => c[0] === fn);
const cards = () => screen.queryAllByRole("article");

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  sent.length = 0; localStorage.clear(); window.history.replaceState(null, "", "/courts");
  db.clubs = [club(1), club(2, { start_times: 0, free_starts: 0, first_starts: [], first_free_at: null })]; db.slots = {}; db.summaryMissing = false; db.dupAtBoundary = false; db.order = null; db.hidden = new Set();
  db.slots["club-001"] = [{ court_id: "club-001-c1", start_at: T(8), free_minutes: 120 }, { court_id: "club-001-c2", start_at: T(8), free_minutes: 60 },
    ...[8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12].map((h) => ({ court_id: "club-001-c1", start_at: T(Math.floor(h), (h % 1) * 60), free_minutes: 60 }))];
});
afterEach(cleanup);

describe("Courts list with club_day_summary (0129)", () => {
  it("the first page renders each club's first three times (§5) without reading any slots", async () => {
    mount();
    expect(await screen.findByText("Club 001")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^\d\d:\d\d$/ }).map((b) => b.textContent)).toEqual(["08:00", "08:30", "09:00"]);
    expect(screen.getByRole("button", { name: "6 more times" })).toBeTruthy();
    expect(calls("club_slots")).toHaveLength(0);
    expect(calls("club_day_slots")).toHaveLength(0);
  });
  it("a club with nothing free that day is listed, and says so", async () => {
    mount();
    const empty = (await screen.findByText("Club 002")).closest("article")!;
    expect(empty.textContent).toContain("No free times this day.");
  });
  it("a time tapped reads that club's slots once and opens the panel with the courts free then", async () => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "08:00" }));
    await waitFor(() => expect(calls("club_slots")).toHaveLength(1));
    expect(calls("club_slots")[0][1]).toMatchObject({ p_club: "club-001", p_date: "2026-12-08", p_sport: null });
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("dialog").textContent).toMatch(/Court A/);
  });
  it("a time taken since the list was read: says so, opens nothing, and the club's times are refreshed", async () => {
    db.slots["club-001"] = db.slots["club-001"].filter((s) => s.start_at !== T(9));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "09:00" }));
    expect(await screen.findByText(/That time at Club 001 was just taken/)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(screen.queryByRole("button", { name: "09:00" })).toBeNull());
  });
  it("'more times' reads the club's slots and shows every time", async () => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "6 more times" }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: /^\d\d:\d\d$/ })).toHaveLength(9));
    expect(calls("club_slots")).toHaveLength(1);
  });
  it("'Show more clubs' asks for the page after the last club shown (keyset), and a club seen before is never listed twice", async () => {
    db.clubs = Array.from({ length: 120 }, (_, i) => club(i + 1));
    db.dupAtBoundary = true;
    mount();
    await screen.findByText("Club 001");
    expect(cards()).toHaveLength(50);
    fireEvent.click(screen.getByRole("button", { name: "Show more clubs (50 of 120)" }));
    await waitFor(() => expect(cards()).toHaveLength(99));   // 50 + a page of 50 starting one back: 49 new
    expect(calls("club_day_summary").at(-1)![1]).toMatchObject({ p_after: "club-050", p_limit: 50 });
    const names = cards().map((a) => a.querySelector(".text-\\[17px\\]")?.textContent);
    expect(new Set(names).size).toBe(names.length);
  });
  it("Near me reads every remaining page before sorting (the whole list, not one page)", async () => {
    db.clubs = Array.from({ length: 120 }, (_, i) => club(i + 1));
    Object.defineProperty(navigator, "geolocation", { value: { getCurrentPosition: (ok: (p: unknown) => void) => ok({ coords: { latitude: 35.0, longitude: 35.5 } }) }, configurable: true });
    mount();
    await screen.findByText("Club 001");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Near me" })); });
    await waitFor(() => expect(cards()).toHaveLength(120));
    expect(cards()[0].textContent).toContain("Club 111");           // the club nearest the player is on the third page
    expect(screen.queryByRole("button", { name: /Show more clubs/ })).toBeNull();
  });
  it("a database before 0129 (no club_day_summary): the old call, unchanged", async () => {
    db.summaryMissing = true;
    mount();
    await screen.findByText("Club 001");
    fireEvent.click(screen.getByRole("button", { name: "Padel" }));
    await waitFor(() => expect(calls("club_day_slots")).toHaveLength(1));
    expect(calls("club_day_slots")[0][1]).toMatchObject({ p_date: "2026-12-08", p_sport: "padel" });
  });
});

describe("Courts list read as one frozen listing (club_day_order, §5 7 Dec)", () => {
  it("pages follow the listing's order; clubs renamed, unpublished or added meanwhile never make one appear twice or go missing", async () => {
    db.clubs = Array.from({ length: 120 }, (_, i) => club(i + 1));
    db.order = db.clubs.map((c) => String(c.club_id));
    const { fetchDayPage } = await import("./availability");
    const first = await fetchDayPage({ rpc: async (fn: string, a: Record<string, unknown>) => (await import("@/lib/supabase/client")).createClient().rpc(fn, a) } as never,
      { date: "2026-12-08", sport: null, gov: null, district: null, query: "" });
    render(<CourtsDay areas={[]} sports={[]} today="2026-12-08" date="2026-12-08" query="" initial={first!} initialError={false} signedIn={false} resume={null} />);
    await screen.findByText("Club 001");
    expect(cards()).toHaveLength(50);
    // meanwhile: club 060 renamed to sort first, club 050 (the last shown) renamed to sort last, club 070 unpublished, a new club added
    db.clubs.find((c) => c.club_id === "club-060")!.club_name = "AAA Renamed";
    db.clubs.find((c) => c.club_id === "club-050")!.club_name = "ZZZ Renamed";
    db.hidden.add("club-070"); db.clubs.unshift(club(999, { club_name: "AAA New" }));
    fireEvent.click(screen.getByRole("button", { name: /Show more clubs/ }));
    await waitFor(() => expect(cards()).toHaveLength(99));
    fireEvent.click(screen.getByRole("button", { name: /Show more clubs/ }));
    await waitFor(() => expect(cards()).toHaveLength(119));
    const shown = cards().map((a) => a.querySelector(".text-\\[17px\\]")?.textContent);
    expect(new Set(shown).size).toBe(119);                       // no repeats
    expect(shown).toContain("AAA Renamed");                      // the renamed club, once, in its listed place
    expect(shown.indexOf("AAA Renamed")).toBe(59);                 // where club 060 was in the listing
    expect(shown).not.toContain("Club 070");                    // unpublished: left out
    expect(shown).not.toContain("AAA New");                     // added after the listing was read: the next listing
    expect(screen.queryByRole("button", { name: /Show more clubs/ })).toBeNull();
    expect(calls("club_day_summary_for").map((c) => (c[1]!.p_ids as string[]).length)).toEqual([50, 50, 20]);
    expect(calls("club_day_summary")).toHaveLength(0);
  });
});

describe("club_day_order answers exactly one listing (fail closed)", () => {
  it("two rows, or ids that are not text, are a failed read (shown as such), never a partial list", async () => {
    const { fetchDayPage } = await import("./availability");
    const f = { date: "2026-12-08", sport: null, gov: null, district: null, query: "" };
    const two = { rpc: async () => ({ data: [{ ids: ["a"] }, { ids: ["b"] }], error: null }) } as never;
    const bad = { rpc: async () => ({ data: [{ ids: [1, 2] }], error: null }) } as never;
    expect(await fetchDayPage(two, f)).toBeNull();
    expect(await fetchDayPage(bad, f)).toBeNull();
  });
});
