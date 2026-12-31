jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
/**
 * M1 (security defect, 0.8.0): personal booking and payment reads go through owner-only server functions, and every
 * answer is checked against the signed-in account. A forged or mis-shaped answer with another player's row is refused
 * as a whole, never shown in part; a missing function fails closed (no table fallback).
 */
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { fetchMyBooking, fetchMyBookingByToken, fetchMyBookingsMoney, fetchMyPayment, fetchMyPostable, MONEY_IDS_MAX, myKeys, OwnerReadError } from "../lib/myBookings";

const ME = "u-me", OTHER = "u-other";
// each fetcher gets its function already bound (a literal call site in the app); the mock records the arguments
const answer = (data: unknown, error: unknown = null) => jest.fn(async (_args: Record<string, unknown>) => ({ data, error }));
// CONTRACT-080 §1 (flattened rows, a list of 0 or 1) plus the owner column requested on #292
const club = { club_name: "Batroun", club_slug: "batroun", club_timezone: "Asia/Beirut", club_cancel_cutoff_hours: 24, club_location_url: null, club_payment_mode: "at_desk", club_lat: null, club_lng: null };
const booking = (owner: string) => ({ id: "b1", player_id: owner, club_id: "c1", status: "confirmed", start_at: "2026-12-10T16:00:00Z",
  end_at: "2026-12-10T17:30:00Z", hold_expires_at: null, price_usd: 30, fee_usd: "2.00", ...club, court_name: "Court 1", court_sport: "padel" });
const missing = { code: "PGRST202", message: "Could not find the function public.my_booking" };

describe("my_booking", () => {
  it("calls only my_booking with the id; own booking shown", async () => {
    const rpc = answer([booking(ME)]);
    const b = await fetchMyBooking(rpc, ME, "b1");
    expect(rpc).toHaveBeenCalledWith({ p_booking: "b1" });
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
    expect(rpc).toHaveBeenCalledWith({ p_booking: "b1" });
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
    end_at: new Date(Date.parse(start) + 90 * 60_000).toISOString(), club_name: "Batroun", club_timezone: "Asia/Beirut", court_name: "Court 1", court_sport: "padel", game_id: null as string | null });
  it("own bookings, ordered by start, with the live game", async () => {
    const rpc = answer([row(ME, "b2", "2026-12-11T16:00:00Z"), { ...row(ME), game_id: "g1" }]);
    const out = await fetchMyPostable(rpc, ME);
    expect(rpc).toHaveBeenCalledWith({});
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
    expect(rpc).toHaveBeenCalledWith({ p_ids: ["b1", "b2"] });
  });
  it("no payment (both null) → paid at the club", async () => {
    expect((await fetchMyBookingsMoney(answer([{ ...row(ME), payment_kind: null, payment_status: null }]), ME, ["b1"]))[0].payment).toBeNull();
  });
  it("at most 200 distinct ids are sent", async () => {
    const rpc = answer([]);
    await fetchMyBookingsMoney(rpc, ME, [...Array(250).keys()].map((i) => `b${i}`).concat(["b1"]));
    expect((rpc.mock.calls[0][0] as { p_ids: string[] }).p_ids).toHaveLength(MONEY_IDS_MAX);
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
    const B1 = "00000000-0000-4000-8000-0000000000b1";
    const rpc = answer([{ id: B1, status: "confirmed", player_id: ME }]);
    expect(await fetchMyBookingByToken(rpc, ME, "t1")).toEqual({ id: B1, status: "confirmed" });
    expect(rpc).toHaveBeenCalledWith({ p_token: "t1" });
  });
  it("WS3 (overnight 7→8 Dec): an id that is not a UUID is a malformed answer (unreadable), never a booking", async () => {
    await expect(fetchMyBookingByToken(answer([{ id: "b1", status: "confirmed", player_id: ME }]), ME, "t1")).rejects.toThrow(/unreadable/);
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
  it("the app never calls the staff and admin functions (website only, CONTRACT-080 §1), except club mode (0.9.0)", () => {
    // 0.9.0 club workspace (Main's native contract 08-NATIVE-CONTRACT §2): ONLY lib/desk and app/desk call the desk
    // functions, which re-check staff rights on every call. Every player screen and library is still held to 0.8.0's rule.
    const clubMode = (f: string) => /[\\/](lib|app)[\\/]desk[\\/]/.test(f);
    // lib/crash.ts only LISTS the names so crash paths keep them (ROUTE/API allowlists); it calls nothing
    const namesOnly = (f: string) => /[\\/]lib[\\/]crash\.ts$/.test(f);
    for (const f of files.filter((x) => !clubMode(x) && !namesOnly(x))) expect(readFileSync(f, "utf8")).not.toMatch(/club_cancel_booking|["'`]desk_|admin_booking_summary/);
    expect(files.some(clubMode)).toBe(true);
    for (const f of files.filter(clubMode)) expect(readFileSync(f, "utf8")).not.toMatch(/admin_booking_summary/);
  });
  it("personal booking caches carry the account: every useQuery in bookings.ts / postGame.ts personal hooks uses myKeys", () => {
    const b = readFileSync(join(__dirname, "..", "lib/bookings.ts"), "utf8");
    const pg = readFileSync(join(__dirname, "..", "lib/postGame.ts"), "utf8");
    for (const hook of ["useBooking", "usePayment", "useCourtTerms"]) {
      const body = b.slice(b.indexOf(`export function ${hook}(`), b.indexOf("\n}\n", b.indexOf(`export function ${hook}(`)));
      expect(body).toMatch(/queryKey: myKeys\./);
    }
    const post = pg.slice(pg.indexOf("export function usePostBookings("), pg.indexOf("\n}\n", pg.indexOf("export function usePostBookings(")));
    expect(post).toMatch(/queryKey: myKeys\.postable/);
    for (const k of Object.values(myKeys)) expect(k("x", "acc" as never).length).toBeGreaterThan(1);
  });
  it("no logging in the personal booking modules; refusal errors name only the function and the reason (no ids)", async () => {
    for (const f of ["lib/myBookings.ts", "lib/bookings.ts", "lib/cancel.ts", "components/NotYourBooking.tsx"]) {
      expect(readFileSync(join(__dirname, "..", f), "utf8")).not.toMatch(/console\.|captureException|addBreadcrumb/);
    }
    const e = await fetchMyBooking(answer([{ ...booking(OTHER), id: "b1" }]), ME, "b1").catch((x: Error) => x);
    expect((e as Error).message).toBe("my_booking: not_owner");
  });
  it("cancel_booking is only ever sent with p_club_caused: false", () => {
    for (const f of files) {
      const s = readFileSync(f, "utf8");
      for (const m of s.matchAll(/rpc\("cancel_booking",\s*\{[^}]*\}/g)) expect(m[0]).toMatch(/p_club_caused:\s*false/);
    }
  });
});

describe("overnight review §3.3: valid ownership, invalid business data → unreadable (never shown, nothing invented)", () => {
  const b = (o: Record<string, unknown>) => [{ ...booking(ME), ...o }];
  it.each([
    ["missing cancellation cutoff (before: 0 h, inventing a free cancellation until the start)", { club_cancel_cutoff_hours: undefined }],
    ["null cancellation cutoff", { club_cancel_cutoff_hours: null }],
    ["fractional or negative cutoff", { club_cancel_cutoff_hours: -1 }],
    ["cutoff as text", { club_cancel_cutoff_hours: "six" }],
    ["NaN price (before: NaN passed through)", { price_usd: "abc" }],
    ["negative price", { price_usd: -5 }],
    ["infinite fee", { fee_usd: Infinity }],
    ["negative fee", { fee_usd: "-1" }],
    ["an unreadable start time", { start_at: "tomorrow" }],
    ["an end before the start", { end_at: "2026-12-10T15:00:00Z" }],
    ["an unreadable hold expiry", { hold_expires_at: "soon" }],
    ["missing time zone (before: Beirut assumed)", { club_timezone: undefined }],
    ["an unknown time zone", { club_timezone: "Mars/Olympus" }],
    ["missing club", { club_id: undefined }],
    ["empty status", { status: "" }],
  ])("my_booking: %s", async (_l, o) => {
    await expect(fetchMyBooking(answer(b(o)), ME, "b1")).rejects.toMatchObject({ reason: "unreadable" });
  });
  it("legitimate nulls stay null: no price set, no fee, no hold", async () => {
    const r = await fetchMyBooking(answer(b({ price_usd: null, fee_usd: null, hold_expires_at: null })), ME, "b1");
    expect(r).toMatchObject({ price_usd: null, fee_usd: null, hold_expires_at: null });
  });
  it("an unknown booking status is kept as a word (the screens offer actions only for exact known statuses)", async () => {
    expect((await fetchMyBooking(answer(b({ status: "rescheduled" })), ME, "b1"))!.status).toBe("rescheduled");
  });

  const pay = (o: Record<string, unknown>) => [{ id: "p1", booking_id: "b1", profile_id: ME, status: "paid", total_usd: 2, kind: "fee_only", provider: "simulated", ...o }];
  it.each([
    ["an unknown payment model (before: shown as paid in the app)", { kind: "crypto" }],
    ["a negative total", { total_usd: -2 }],
    ["a NaN total", { total_usd: "two" }],
    ["another currency (never shown with $)", { currency: "LBP" }],
  ])("my_booking_payment: %s", async (_l, o) => {
    await expect(fetchMyPayment(answer(pay(o)), ME, "b1")).rejects.toMatchObject({ reason: "unreadable" });
  });
  it("an unknown payment STATUS is kept (the payment line never says Paid for it); USD and a missing kind are fine", async () => {
    expect(await fetchMyPayment(answer(pay({ status: "chargeback", currency: "USD", kind: undefined })), ME, "b1")).toMatchObject({ status: "chargeback", kind: "court_and_fee" });
  });

  const money = (o: Record<string, unknown>, id = "b1") => ({ id, player_id: ME, price_usd: 30, fee_usd: 2, cancel_cutoff_hours: 24, payment_kind: "fee_only", payment_status: "paid", ...o });
  it.each([
    ["a duplicate row (before: the last one won)", [money({}), money({ price_usd: 99 })]],
    ["a missing cutoff (before: 0 h)", [money({ cancel_cutoff_hours: undefined })]],
    ["an unknown payment model (before: 'paid in the app')", [money({ payment_kind: "crypto" })]],
    ["a payment without a status", [money({ payment_status: null })]],
    ["a NaN fee", [money({ fee_usd: "x" })]],
  ])("my_bookings_money: %s", async (_l, rows) => {
    await expect(fetchMyBookingsMoney(answer(rows), ME, ["b1"])).rejects.toMatchObject({ reason: "unreadable" });
  });

  it.each([
    ["a duplicate booking", (r: Record<string, unknown>) => [r, r]],
    ["an end before the start", (r: Record<string, unknown>) => [{ ...r, end_at: "2026-12-10T15:00:00Z" }]],
    ["an unknown time zone", (r: Record<string, unknown>) => [{ ...r, club_timezone: "Nowhere/City" }]],
    ["a game id that is not text", (r: Record<string, unknown>) => [{ ...r, game_id: 42 }]],
  ])("my_postable_bookings: %s", async (_l, make) => {
    const r = { id: "b1", player_id: ME, club_id: "c1", start_at: "2026-12-10T16:00:00Z", end_at: "2026-12-10T17:30:00Z", club_name: "Batroun", club_timezone: "Asia/Beirut", court_name: "Court 1", court_sport: "padel", game_id: null };
    await expect(fetchMyPostable(answer(make(r)), ME)).rejects.toMatchObject({ reason: "unreadable" });
  });
});
