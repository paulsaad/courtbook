jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
/**
 * M1 (security defect, 0.8.0): personal booking and payment reads go through owner-only server functions, and every
 * answer is checked against the signed-in account. A forged or mis-shaped answer with another player's row is refused
 * as a whole, never shown in part; a missing function fails closed (no table fallback).
 */
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { fetchMyBooking, fetchMyBookingByToken, fetchMyBookingsMoney, fetchMyPayment, fetchMyPostable, MONEY_IDS_MAX, myKeys, OwnerReadError, type Rpc } from "../lib/myBookings";

const ME = "u-me", OTHER = "u-other";
const answer = (data: unknown, error: unknown = null): jest.MockedFunction<Rpc> => jest.fn(async (_fn: string, _args?: Record<string, unknown>) => ({ data, error }));
// CONTRACT-080 §1 (flattened rows, a list of 0 or 1) plus the owner column requested on #292
const club = { club_name: "Batroun", club_slug: "batroun", club_timezone: "Asia/Beirut", club_cancel_cutoff_hours: 24, club_location_url: null, club_payment_mode: "at_desk", club_lat: null, club_lng: null };
const booking = (owner: string) => ({ id: "b1", player_id: owner, club_id: "c1", status: "confirmed", start_at: "2026-12-10T16:00:00Z",
  end_at: "2026-12-10T17:30:00Z", hold_expires_at: null, price_usd: 30, fee_usd: "2.00", ...club, court_name: "Court 1", court_sport: "padel" });
const missing = { code: "PGRST202", message: "Could not find the function public.my_booking" };

describe("my_booking", () => {
  it("calls only my_booking with the id; own booking shown", async () => {
    const rpc = answer([booking(ME)]);
    const b = await fetchMyBooking(rpc, ME, "b1");
    expect(rpc).toHaveBeenCalledWith("my_booking", { p_booking: "b1" });
    expect(b).toMatchObject({ id: "b1", status: "confirmed", price_usd: 30, fee_usd: 2, club: { name: "Batroun", cancel_cutoff_hours: 24 }, court: { sport: "padel" } });
  });
  it("more than one row is unreadable", async () => {
    await expect(fetchMyBooking(answer([booking(ME), booking(ME)]), ME, "b1")).rejects.toMatchObject({ reason: "unreadable" });
  });
  it("not yours or no such booking (no row) → null, the refusal screen", async () => {
    expect(await fetchMyBooking(answer([]), ME, "b1")).toBeNull();
    expect(await fetchMyBooking(answer(null), ME, "b1")).toBeNull();
  });
  it("a forged answer naming another player is refused (not_owner), never returned", async () => {
    await expect(fetchMyBooking(answer(booking(OTHER)), ME, "b1")).rejects.toMatchObject({ reason: "not_owner" });
  });
  it("an answer without an owner, or for another booking id, is unreadable", async () => {
    const { player_id: _p, ...noOwner } = booking(ME);
    await expect(fetchMyBooking(answer(noOwner), ME, "b1")).rejects.toMatchObject({ reason: "unreadable" });
    await expect(fetchMyBooking(answer({ ...booking(ME), id: "b2" }), ME, "b1")).rejects.toMatchObject({ reason: "unreadable" });
  });
  it("the function missing (database before M1-expand) fails closed: no table read", async () => {
    const rpc = answer(null, missing);
    await expect(fetchMyBooking(rpc, ME, "b1")).rejects.toBeInstanceOf(OwnerReadError);
    await expect(fetchMyBooking(rpc, ME, "b1")).rejects.toMatchObject({ reason: "unavailable" });
  });
  it("other errors are passed on unchanged (the screen's normal error handling)", async () => {
    const e = { code: "PGRST301", message: "JWT expired" };
    await expect(fetchMyBooking(answer(null, e), ME, "b1")).rejects.toBe(e);
  });
});

describe("my_booking_payment", () => {
  const pay = (owner: string) => ({ id: "p1", booking_id: "b1", profile_id: owner, status: "paid", total_usd: 2, kind: "fee_only", provider: "simulated" });
  it("own payment", async () => {
    const rpc = answer([pay(ME)]);
    expect(await fetchMyPayment(rpc, ME, "b1")).toEqual({ id: "p1", status: "paid", total_usd: 2, kind: "fee_only", provider: "simulated" });
    expect(rpc).toHaveBeenCalledWith("my_booking_payment", { p_booking: "b1" });
  });
  it("none → null (paid at the club)", async () => { expect(await fetchMyPayment(answer(null), ME, "b1")).toBeNull(); });
  it("another player's payment refused", async () => {
    await expect(fetchMyPayment(answer(pay(OTHER)), ME, "b1")).rejects.toMatchObject({ reason: "not_owner" });
  });
  it("a payment of another booking refused", async () => {
    await expect(fetchMyPayment(answer({ ...pay(ME), booking_id: "b9" }), ME, "b1")).rejects.toMatchObject({ reason: "unreadable" });
  });
  it("kind missing → court_and_fee (as before 0105)", async () => {
    const { kind: _k, ...old } = pay(ME);
    expect((await fetchMyPayment(answer(old), ME, "b1"))!.kind).toBe("court_and_fee");
  });
});

describe("my_postable_bookings (the Post a game picker)", () => {
  const row = (owner: string, id = "b1", start = "2026-12-10T16:00:00Z") => ({ id, player_id: owner, club_id: "c1", start_at: start,
    end_at: "2026-12-10T17:30:00Z", club_name: "Batroun", club_timezone: "Asia/Beirut", court_name: "Court 1", court_sport: "padel", game_id: null as string | null });
  it("own bookings, ordered by start, with the live game", async () => {
    const rpc = answer([row(ME, "b2", "2026-12-11T16:00:00Z"), { ...row(ME), game_id: "g1" }]);
    const out = await fetchMyPostable(rpc, ME);
    expect(rpc).toHaveBeenCalledWith("my_postable_bookings", undefined);
    expect(out.map((b) => [b.id, b.gameId])).toEqual([["b1", "g1"], ["b2", null]]);
  });
  it("one row of another player (staff of the club, admin): the whole answer is refused, nothing listed", async () => {
    await expect(fetchMyPostable(answer([row(ME), row(OTHER, "b2")]), ME)).rejects.toMatchObject({ reason: "not_owner" });
  });
  it("a booking without a sport is not offered (as before)", async () => {
    expect(await fetchMyPostable(answer([{ ...row(ME), court_name: null, court_sport: null }]), ME)).toEqual([]);
  });
  it("not a list → unreadable", async () => {
    await expect(fetchMyPostable(answer({ id: "b1" }), ME)).rejects.toMatchObject({ reason: "unreadable" });
  });
});

describe("my_bookings_money (court terms on Bookings)", () => {
  const row = (owner: string, id = "b1") => ({ id, player_id: owner, price_usd: 30, fee_usd: 2, cancel_cutoff_hours: 24, payment_kind: "fee_only" as string | null, payment_status: "paid" as string | null });
  it("own rows only, asked by id", async () => {
    const rpc = answer([row(ME)]);
    expect(await fetchMyBookingsMoney(rpc, ME, ["b1", "b2"])).toEqual([{ id: "b1", price_usd: 30, fee_usd: 2, cancel_cutoff_hours: 24, payment: { kind: "fee_only", paid: true } }]);
    expect(rpc).toHaveBeenCalledWith("my_bookings_money", { p_ids: ["b1", "b2"] });
  });
  it("no payment (both null) → paid at the club", async () => {
    expect((await fetchMyBookingsMoney(answer([{ ...row(ME), payment_kind: null, payment_status: null }]), ME, ["b1"]))[0].payment).toBeNull();
  });
  it("at most 200 distinct ids are sent", async () => {
    const rpc = answer([]);
    await fetchMyBookingsMoney(rpc, ME, [...Array(250).keys()].map((i) => `b${i}`).concat(["b1"]));
    expect((rpc.mock.calls[0][1] as { p_ids: string[] }).p_ids).toHaveLength(MONEY_IDS_MAX);
  });
  it("another player's row refused", async () => {
    await expect(fetchMyBookingsMoney(answer([row(OTHER)]), ME, ["b1"])).rejects.toMatchObject({ reason: "not_owner" });
  });
  it("a row that was not asked for refused", async () => {
    await expect(fetchMyBookingsMoney(answer([row(ME, "b9")]), ME, ["b1"])).rejects.toMatchObject({ reason: "unreadable" });
  });
});

describe("my_booking_by_token (the lost-answer recovery of a reservation)", () => {
  it("own row", async () => {
    const rpc = answer([{ id: "b1", status: "confirmed", player_id: ME }]);
    expect(await fetchMyBookingByToken(rpc, ME, "t1")).toEqual({ id: "b1", status: "confirmed" });
    expect(rpc).toHaveBeenCalledWith("my_booking_by_token", { p_token: "t1" });
  });
  it("none → null; another player's → refused", async () => {
    expect(await fetchMyBookingByToken(answer([]), ME, "t1")).toBeNull();
    await expect(fetchMyBookingByToken(answer([{ id: "b1", status: "confirmed", player_id: OTHER }]), ME, "t1")).rejects.toMatchObject({ reason: "not_owner" });
  });
});

describe("query keys carry the account", () => {
  it("booking, payment, picker and court terms differ per account and keep their old prefixes", () => {
    expect(myKeys.booking("b1", ME)).not.toEqual(myKeys.booking("b1", OTHER));
    expect(myKeys.booking("b1", ME).slice(0, 2)).toEqual(["booking", "b1"]);
    expect(myKeys.payment("b1", ME).slice(0, 2)).toEqual(["payment", "b1"]);
    expect(myKeys.postable(ME)[0]).toBe("post-bookings");
    expect(myKeys.courtTerms("b1", ME).slice(0, 2)).toEqual(["my-agenda", "court-terms"]);
  });
});

describe("static guard: no direct reads of bookings or payments in the app", () => {
  // none allowed: even reserve.ts's recovery read goes through my_booking_by_token (CONTRACT-080 §1)
  const ALLOWED = new Set<string>();
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(n)) files.push(p);
    }
  };
  for (const d of ["app", "lib", "components"]) walk(join(__dirname, "..", d));
  it("finds the source files", () => expect(files.length).toBeGreaterThan(50));
  it.each(["bookings", "payments"])(".from(\"%s\") only where allowed", (table) => {
    const re = new RegExp(`\\.from\\(\\s*["'\`]${table}["'\`]`);
    const hits = files.filter((f) => re.test(readFileSync(f, "utf8"))).map((f) => f.slice(join(__dirname, "..").length + 1));
    expect(hits.filter((h) => !ALLOWED.has(h))).toEqual([]);
  });
  it("the app never calls the staff and admin functions (website only, CONTRACT-080 §1)", () => {
    for (const f of files) expect(readFileSync(f, "utf8")).not.toMatch(/club_cancel_booking|["'`]desk_|admin_booking_summary/);
  });
  it("cancel_booking is only ever sent with p_club_caused: false", () => {
    for (const f of files) {
      const s = readFileSync(f, "utf8");
      for (const m of s.matchAll(/rpc\("cancel_booking",\s*\{[^}]*\}/g)) expect(m[0]).toMatch(/p_club_caused:\s*false/);
    }
  });
});
