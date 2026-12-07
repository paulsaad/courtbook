/**
 * P0 price acceptance on the REAL local database with Main's final 0130 (#350 6371def7, stage 080c5): the app's own
 * code (lib/quote.ts fetchQuote → lib/reserve.ts reserve_quoted) with the quote the player accepted. The database
 * checks what it recorded against it inside the reservation transaction; the rows prove what was booked. On a server
 * without 0130 (080c4) the app books nothing at all ("booking is being updated"): no unquoted fallback (PA-0).
 * Own club (seed-avail.sql), its own courts and hours per story, players E3–E5 (none booked there).
 */
import { randomUUID } from "node:crypto";
import { jwt, realFetch, supabase } from "./localSupabase";
import { dbRows, serviceInsert, serviceUpdate } from "./fixtures";
import { reserve, type ReserveResult } from "../../lib/reserve";
import { fetchQuote, type Quote } from "../../lib/quote";

const CLUB = "c7000000-0000-4000-8000-0000000000c7";
const K1 = "c7100000-0000-4000-8000-0000000000c7", K2 = "c7200000-0000-4000-8000-0000000000c7";
const E = (n: number) => `e${n}000000-0000-4000-8000-0000000000e${n}`;
const token = (id: string) => jwt({ sub: id, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] });
const env = (globalThis as unknown as { __journeyEnv: Record<string, string> }).__journeyEnv;
const at = (ahead: number, hh: number) => { const d = new Date(Date.now() + 2 * 3600_000 + ahead * 86400_000).toISOString().slice(0, 10); return new Date(`${d}T${String(hh).padStart(2, "0")}:00:00+02:00`); };
const quote = async (court: string, start: Date) => Number((await supabase.rpc("quote_price", { p_court: court, p_start: start.toISOString(), p_end: new Date(start.getTime() + 3600_000).toISOString() })).data);
/** A court-specific price for one hour window of one court (the club's own rule is $25 all day). */
async function setPrice(label: string, court: string, hh: number, price: number) {
  const rows = await dbRows<{ id: string }>(`price_rules?label=eq.${encodeURIComponent(label)}&select=id`);
  const window = { start_time: `${String(hh).padStart(2, "0")}:00`, end_time: `${String(hh + 1).padStart(2, "0")}:00` };
  if (rows.length) await serviceUpdate("price_rules", `label=eq.${encodeURIComponent(label)}`, { price_usd: price });
  else await serviceInsert("price_rules", [{ club_id: CLUB, court_id: court, ...window, price_usd: price, label }]);
}
/** The quote the player was shown (booking_quote, read through the app's own code), or the one they accepted. */
async function shown(court: string, start: Date): Promise<Quote> {
  const q = await fetchQuote(court, start, new Date(start.getTime() + 3600_000));
  if (q.kind !== "ok") throw new Error(`quote: ${q.kind}`);
  return q.quote;
}
/** Shown at `price`: the real quote for the slot with the court price the player saw (what was on screen earlier). */
const at25 = async (court: string, start: Date, price: number): Promise<Quote> => {
  const q = await shown(court, start);
  return { ...q, court_price: price, at_club_amount: price, total: price + q.platform_fee };
};
const book = async (who: string, court: string, start: Date, price: number | Quote, tok = randomUUID()) =>
  reserve({ token: tok, mode: "at_desk", clubId: CLUB, courtId: court, start, end: new Date(start.getTime() + 3600_000),
    quote: typeof price === "number" ? await at25(court, start, price) : price }, { auth: { token: token(who) }, waitMs: () => 50 });
const live = (court: string, start: Date) => dbRows<{ player_id: string; price_usd: number }>(`bookings?court_id=eq.${court}&start_at=eq.${encodeURIComponent(start.toISOString())}&status=neq.cancelled&select=player_id,price_usd`);
const changedTo = (r: ReserveResult) => (r.kind === "price_changed" ? r.quote.court_price : null);
/** Whether this stage's server has 0130 (reserve_quoted). */
const has0130 = async () => (await supabase.rpc("booking_quote", { p_court: K1, p_start: at(9, 8).toISOString(), p_end: at(9, 9).toISOString() })).error?.code !== "PGRST202";
let modern = true;
beforeAll(async () => { modern = await has0130(); });
const onModern = (name: string, fn: () => Promise<void>) => test(name, async () => { if (!modern) return; await fn(); });
const fault = (f: object) => realFetch(`${env.API_URL}/__fault`, { method: "POST", body: JSON.stringify(f) });

test("PA-0 a server without 0130: nothing is booked, no unquoted fallback; the quote itself is unavailable", async () => {
  if (modern) return;
  const start = at(9, 7);
  const q = await fetchQuote(K1, start, new Date(start.getTime() + 3600_000));
  expect(q).toEqual({ kind: "unavailable" });
  const fake: Quote = { v: 1, court_id: K1, start_at: start.toISOString(), end_at: new Date(start.getTime() + 3600_000).toISOString(), payment_mode: "at_desk", currency: "USD",
    court_price: 25, platform_fee: 0, online_amount: 0, at_club_amount: 25, total: 25 };
  for (let i = 0; i < 2; i++) expect(await book(E(3), K1, start, fake)).toMatchObject({ kind: "refused", failure: { reason: "booking_unavailable" } });
  expect(await live(K1, start)).toEqual([]);
});

onModern("PA-1 increase: shown $25, now $40 → refused with $40 named, NOTHING booked; accepted at $40 → booked at $40", async () => {
  const start = at(9, 9);
  expect(await quote(K2, start)).toBe(25);
  await setPrice("PA-1", K2, 9, 40);
  const r = await book(E(3), K2, start, 25);
  expect(changedTo(r)).toBe(40);
  expect(await live(K2, start)).toEqual([]);
  const ok = await book(E(3), K2, start, (r as { quote: Quote }).quote);          // accepting the database's own quote
  expect(ok.kind).toBe("reserved");
  expect((await live(K2, start)).map((b) => [b.player_id, Number(b.price_usd)])).toEqual([[E(3), 40]]);
});

onModern("PA-2 decrease: shown $25, now $18 → refused with $18 named (a lower price is still asked), nothing booked", async () => {
  const start = at(9, 11);
  await setPrice("PA-2", K2, 11, 18);
  expect(changedTo(await book(E(3), K2, start, 25))).toBe(18);
  expect(await live(K2, start)).toEqual([]);
});

onModern("PA-3 the price changes again while the player accepts the first change: asked again; booked only at the third, accepted, price", async () => {
  const start = at(9, 13);
  await setPrice("PA-3", K1, 13, 40);
  expect(changedTo(await book(E(4), K1, start, 25))).toBe(40);
  await setPrice("PA-3", K1, 13, 45);                         // the club edits again while the question is on screen
  expect(changedTo(await book(E(4), K1, start, 40))).toBe(45);
  expect(await live(K1, start)).toEqual([]);
  expect((await book(E(4), K1, start, 45)).kind).toBe("reserved");
  expect((await live(K1, start)).map((b) => Number(b.price_usd))).toEqual([45]);
});

onModern("PA-4 a lost answer on the accepted attempt: the retry (same token, same price) returns the booking made; one booking", async () => {
  const start = at(9, 15);
  const tok = randomUUID();
  await fault({ match: "rpc/reserve_quoted", mode: "lose_response", count: 1 });
  const r = await book(E(4), K2, start, 25, tok);
  expect(r).toMatchObject({ kind: "reserved", value: { already: true } });   // the lost call committed; the retry got it back
  expect((await live(K2, start)).map((b) => [b.player_id, Number(b.price_usd)])).toEqual([[E(4), 25]]);
});

onModern("PA-5 the confirmation sent twice at once (a double tap, same token): one booking", async () => {
  const start = at(9, 17);
  const tok = randomUUID();
  const [a, b] = await Promise.all([book(E(5), K2, start, 25, tok), book(E(5), K2, start, 25, tok)]);
  expect([a.kind, b.kind]).toEqual(["reserved", "reserved"]);
  expect((await live(K2, start))).toHaveLength(1);
});

onModern("PA-6 the court is taken while the player considers the new price: accepting is refused (slot taken); nothing of theirs is booked", async () => {
  const start = at(9, 19);
  await setPrice("PA-6", K2, 19, 30);
  expect(changedTo(await book(E(5), K2, start, 25))).toBe(30);
  expect((await book(E(3), K2, start, 30)).kind).toBe("reserved");     // someone else, at the new price
  const late = await book(E(5), K2, start, 30);
  expect(late).toMatchObject({ kind: "refused", failure: { reason: "slot_taken" } });
  expect((await live(K2, start)).map((b) => b.player_id)).toEqual([E(3)]);
});

onModern("PA-7 a manipulated quote (amounts that add up, lower than the database's): price_changed with the real quote, nothing booked", async () => {
  const start = at(10, 21);
  const real = await shown(K1, start);
  const low = { ...real, court_price: 5, at_club_amount: 5, total: 5 };
  const r = await book(E(5), K1, start, low);
  expect(r).toMatchObject({ kind: "price_changed", quote: { court_price: real.court_price, total: real.total } });
  expect(await live(K1, start)).toEqual([]);
});

onModern("PA-8 an inconsistent or malformed quote is never sent (the app refuses it); one for another court the database refuses", async () => {
  const start = at(10, 19);
  const real = await shown(K1, start);
  expect(await book(E(5), K1, start, { ...real, total: real.total + 1 })).toMatchObject({ kind: "refused", failure: { reason: "quote_required" } });
  const other = await shown(K2, start);
  const r = await reserve({ token: randomUUID(), mode: "at_desk", clubId: CLUB, courtId: K1, start, end: new Date(start.getTime() + 3600_000), quote: { ...other, court_id: K1, start_at: new Date(start.getTime() + 1800_000).toISOString() } },
    { auth: { token: token(E(5)) }, waitMs: () => 50 });
  expect(r).toMatchObject({ kind: "refused", failure: { reason: "quote_mismatch" } });
  expect(await live(K1, start)).toEqual([]);
});
