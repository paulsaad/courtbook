/**
 * P0 price acceptance (7 Dec) on the REAL local database: the app's own reservation code (lib/reserve.ts) with the
 * price the player accepted. With Main's contract (proposal 0130, stage 080c4p) the database checks it INSIDE the
 * reservation transaction; on a server without it (080c4 and older) the app reads the price again just before
 * sending (checkedBy "quote"). Either way: no booking at a price the player did not accept, and the database's rows
 * prove it. Own club (seed-avail.sql), its own courts and hours per story, players E3–E5 (none booked there).
 */
import { randomUUID } from "node:crypto";
import { jwt, realFetch, supabase } from "./localSupabase";
import { dbRows, serviceInsert, serviceUpdate } from "./fixtures";
import { reserve, type ReserveResult } from "../../lib/reserve";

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
const book = (who: string, court: string, start: Date, price: number, tok = randomUUID()) =>
  reserve({ token: tok, mode: "at_desk", clubId: CLUB, courtId: court, start, end: new Date(start.getTime() + 3600_000), expected: { price, fee: null } }, { auth: { token: token(who) }, waitMs: () => 50 });
const live = (court: string, start: Date) => dbRows<{ player_id: string; price_usd: number }>(`bookings?court_id=eq.${court}&start_at=eq.${encodeURIComponent(start.toISOString())}&status=neq.cancelled&select=player_id,price_usd`);
const changedTo = (r: ReserveResult) => (r.kind === "price_changed" ? r.now.price : null);
const fault = (f: object) => realFetch(`${env.API_URL}/__fault`, { method: "POST", body: JSON.stringify(f) });

test("PA-1 increase: shown $25, now $40 → refused with $40 named, NOTHING booked; accepted at $40 → booked at $40", async () => {
  const start = at(9, 9);
  expect(await quote(K1, start)).toBe(25);
  await setPrice("PA-1", K1, 9, 40);
  const r = await book(E(3), K1, start, 25);
  expect(changedTo(r)).toBe(40);
  expect(await live(K1, start)).toEqual([]);
  const ok = await book(E(3), K1, start, 40);
  expect(ok.kind).toBe("reserved");
  expect((await live(K1, start)).map((b) => [b.player_id, Number(b.price_usd)])).toEqual([[E(3), 40]]);
});

test("PA-2 decrease: shown $25, now $18 → refused with $18 named (a lower price is still asked), nothing booked", async () => {
  const start = at(9, 11);
  await setPrice("PA-2", K1, 11, 18);
  expect(changedTo(await book(E(3), K1, start, 25))).toBe(18);
  expect(await live(K1, start)).toEqual([]);
});

test("PA-3 the price changes again while the player accepts the first change: asked again; booked only at the third, accepted, price", async () => {
  const start = at(9, 13);
  await setPrice("PA-3", K1, 13, 40);
  expect(changedTo(await book(E(4), K1, start, 25))).toBe(40);
  await setPrice("PA-3", K1, 13, 45);                         // the club edits again while the question is on screen
  expect(changedTo(await book(E(4), K1, start, 40))).toBe(45);
  expect(await live(K1, start)).toEqual([]);
  expect((await book(E(4), K1, start, 45)).kind).toBe("reserved");
  expect((await live(K1, start)).map((b) => Number(b.price_usd))).toEqual([45]);
});

test("PA-4 a lost answer on the accepted attempt: the retry (same token, same price) returns the booking made; one booking", async () => {
  const start = at(9, 15);
  const tok = randomUUID();
  await fault({ match: "rpc/book_at_desk", mode: "lose_response", count: 1 });
  const r = await book(E(4), K2, start, 25, tok);
  expect(r.kind).toBe("reserved");                             // already = true when the lost call was the booking itself
  expect((await live(K2, start)).map((b) => [b.player_id, Number(b.price_usd)])).toEqual([[E(4), 25]]);
});

test("PA-5 the confirmation sent twice at once (a double tap, same token): one booking", async () => {
  const start = at(9, 17);
  const tok = randomUUID();
  const [a, b] = await Promise.all([book(E(5), K2, start, 25, tok), book(E(5), K2, start, 25, tok)]);
  expect([a.kind, b.kind]).toEqual(["reserved", "reserved"]);
  expect((await live(K2, start))).toHaveLength(1);
});

test("PA-6 the court is taken while the player considers the new price: accepting is refused (slot taken); nothing of theirs is booked", async () => {
  const start = at(9, 19);
  await setPrice("PA-6", K2, 19, 30);
  expect(changedTo(await book(E(5), K2, start, 25))).toBe(30);
  expect((await book(E(3), K2, start, 30)).kind).toBe("reserved");     // someone else, at the new price
  const late = await book(E(5), K2, start, 30);
  expect(late).toMatchObject({ kind: "refused", failure: { reason: "slot_taken" } });
  expect((await live(K2, start)).map((b) => b.player_id)).toEqual([E(3)]);
});

test("PA-7 the price check is the database's on a 0130 server (checkedBy database), the app's own re-read otherwise", async () => {
  const start = at(10, 21);
  await setPrice("PA-7", K1, 21, 33);
  const r = await book(E(5), K1, start, 25);
  expect(r.kind).toBe("price_changed");
  expect(["database", "quote"]).toContain((r as { checkedBy: string }).checkedBy);
  console.log(`PA-7: price checked by ${(r as { checkedBy: string }).checkedBy}`);
});
