/**
 * WS4 (overnight 7→8 Dec): booking-safety STRESS on the REAL local database (Main's #357 at stage 080i8), through the
 * app's own reservation and payment code, with the website's real payment engine (server.ts) and Main's fake gateway.
 *
 * Deterministic: every random choice (players, courts, times, durations, which race happens first) comes from one
 * seeded generator (STRESS_SEED, default 7; the release runs 7, 42 and 1001). STRESS_ITER sets iterations per scenario
 * (default 4). A failing seed and scenario are written to e2e/journeys/out/stress-failing-seeds.json for reproduction:
 *   STRESS_SEED=<seed> bash e2e/payments-db/run.sh 080i8 --testPathPatterns stress
 *
 * After EVERY scenario iteration the database itself is audited (audit()), independently of what the scenario expected:
 *   I1 no two active (pending or confirmed) bookings overlap on one court
 *   I2 at most one booking per client request token
 *   I3 payments only on bookings of a club that takes money online; at most one per booking; at most one unresolved
 *      attempt per payment; every succeeded attempt has exactly one charge
 *   I4 every booking made by a stress reservation is at exactly the amounts the player accepted
 *   I5 a kept charge only on a confirmed booking; a charge on a booking that is not confirmed is refund_due or refunded
 *   I6 every charge belongs to an existing payment (no orphaned obligation)
 *   I7 another player's token lookup and booking read return nothing of this player's
 * The suite prints: seed, scenarios, iterations, audits, invariant checks.
 */
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { onlineManager } from "@tanstack/react-query";
import { jwt, realFetch, signIn } from "../journeys/localSupabase";
import { dbRows } from "../journeys/fixtures";
import { findByToken, reserve, type ReserveResult } from "../../lib/reserve";
import { fetchQuote, type Quote } from "../../lib/quote";
import { PayController } from "../../lib/payController";
import { paymentPost } from "../../lib/payments";
import { when } from "../journeys/caps";
import { admin, gw, startServer, stopServer } from "./server";
import { verifyAndRecord } from "@/lib/payments/attempts";

const SEED = Number(process.env.STRESS_SEED ?? 7);
const ITER = Number(process.env.STRESS_ITER ?? 4);
const DESK = "dd000000-0000-4000-8000-0000000000dd";
const DCOURT = (n: number) => `dd${n}00000-0000-4000-8000-0000000000dd`;
const FEE = "cf000000-0000-4000-8000-0000000000cf";
const FCOURT = (n: number) => `cf${n}00000-0000-4000-8000-0000000000cf`;
const STAFF = "d9000000-0000-4000-8000-0000000000d9";
const S = (n: number) => `cc0000${String(n).padStart(2, "0")}-0000-4000-8000-0000000000cc`;
const env = (globalThis as unknown as { __journeyEnv: Record<string, string> }).__journeyEnv;

// ---------------------------------------------------------------- deterministic randomness (mulberry32)
let state = SEED >>> 0;
const rnd = () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
const shuffle = <T,>(xs: T[]) => xs.map((x) => [rnd(), x] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

// ---------------------------------------------------------------- slots: each iteration its own hour, never reused
let slotNo = 0;
/** A fresh window that no other story of this run touches: its own court (k = 1–4), day (2–28 ahead) and 4-hour block
 *  (09:00, 13:00 or 17:00 Beirut; the clubs open 08:00–23:00; the longest story, ST-02, spans 3.5 h). 324 windows. */
function freshSlot(minutes = 60) {
  const n = slotNo++;
  const k = 1 + (n % 4), day = 2 + Math.floor(n / 4) % 27, hh = 9 + 4 * (Math.floor(n / 108) % 3);
  const d = new Date(Date.now() + 2 * 3600_000 + day * 86400_000).toISOString().slice(0, 10);
  const start = new Date(`${d}T${String(hh).padStart(2, "0")}:00:00+02:00`);
  return { start, end: new Date(start.getTime() + minutes * 60_000), k };
}
/** Another window on the same court as `w` (skips windows of other courts; they stay unused). */
function sameCourtSlot(w: { k: number }, minutes = 60) { for (;;) { const x = freshSlot(minutes); if (x.k === w.k) return x; } }

const sessionOf = (id: string) => ({ userId: id, token: jwt({ sub: id, role: "authenticated", session_id: randomUUID(), amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] }) });
const clientFor = (token: string) => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createClient } = require("@supabase/supabase-js");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
};
function payPhone(id: string) {
  const s = sessionOf(id), store = new Map<string, string>();
  return new PayController({
    storage: { getItem: async (k) => store.get(k) ?? null, setItem: async (k, v) => { store.set(k, v); }, removeItem: async (k) => { store.delete(k); } },
    post: paymentPost, session: async () => s, newKey: () => randomUUID(), isOnline: () => onlineManager.isOnline(), now: () => Date.now(),
  });
}
async function quote(court: string, start: Date, end: Date): Promise<Quote | null> {
  const q = await fetchQuote(court, start, end);
  return q.kind === "ok" ? q.quote : null;
}
/** Every reservation the suite sends: token → who, the accepted quote (I4). */
const sent = new Map<string, { who: string; quote: Quote }>();
async function book(who: string, club: string, court: string, start: Date, end: Date, q: Quote | null, tok = randomUUID(), mode = "at_desk"): Promise<ReserveResult> {
  if (!q) return { kind: "refused", failure: { kind: "refused", message: "no quote", reason: "no_quote" } } as unknown as ReserveResult;
  sent.set(tok, { who, quote: q });
  return logRefusal(await reserve({ token: tok, mode, clubId: club, courtId: court, start, end, quote: q }, { auth: { token: sessionOf(who).token }, attempts: 1, waitMs: () => 0 }));
}
/** Refusals are expected in races; their reasons are counted so a fixture problem (closed hours, no price) shows. */
const refusals = new Map<string, number>();
function logRefusal(r: ReserveResult): ReserveResult {
  if (r.kind === "refused") { const k = (r as { failure?: { reason?: string } }).failure?.reason ?? "?"; refusals.set(k, (refusals.get(k) ?? 0) + 1); }
  return r;
}
const proxyFault = (f: Record<string, unknown>) => realFetch(`${env.API_URL}/__fault`, { method: "POST", body: JSON.stringify(f) });

// ---------------------------------------------------------------- the independent audit
let audits = 0, checks = 0;
type B = { id: string; club_id: string; court_id: string | null; player_id: string; status: string; start_at: string; end_at: string; price_usd: number; fee_usd: number | null; client_token: string | null };
async function audit(where: string) {
  audits++;
  const fail: string[] = [];
  const bookings = await dbRows<B>(`bookings?club_id=in.(${DESK},${FEE})&select=id,club_id,court_id,player_id,status,start_at,end_at,price_usd,fee_usd,client_token`);
  // I1
  const act = bookings.filter((b) => b.court_id && (b.status === "pending" || b.status === "confirmed"));
  const byCourt = new Map<string, B[]>();
  for (const b of act) byCourt.set(b.court_id!, [...(byCourt.get(b.court_id!) ?? []), b]);
  for (const [court, bs] of byCourt) {
    const sorted = bs.sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at));
    for (let i = 1; i < sorted.length; i++) { checks++; if (Date.parse(sorted[i].start_at) < Date.parse(sorted[i - 1].end_at)) fail.push(`I1 overlap on ${court}: ${sorted[i - 1].id} / ${sorted[i].id}`); }
  }
  // I2
  const byTok = new Map<string, number>();
  for (const b of bookings) if (b.client_token) byTok.set(b.client_token, (byTok.get(b.client_token) ?? 0) + 1);
  for (const [t, n] of byTok) { checks++; if (n > 1) fail.push(`I2 ${n} bookings for token ${t}`); }
  // I3
  const pays = await dbRows<{ id: string; booking_id: string; club_id: string }>(`payments?club_id=in.(${DESK},${FEE})&select=id,booking_id,club_id`);
  const perBooking = new Map<string, number>();
  for (const p of pays) {
    checks++; if (p.club_id === DESK) fail.push(`I3 payment ${p.id} at a pay-at-club club`);
    perBooking.set(p.booking_id, (perBooking.get(p.booking_id) ?? 0) + 1);
  }
  for (const [b, n] of perBooking) { checks++; if (n > 1) fail.push(`I3 ${n} payments on booking ${b}`); }
  const atts = await dbRows<{ id: string; payment_id: string; status: string; provider_final_at: string | null; outcome: string | null }>(`payment_attempts?club_id=eq.${FEE}&select=id,payment_id,status,provider_final_at,outcome`);
  const unresolved = new Map<string, number>();
  for (const a of atts) if (a.provider_final_at === null) unresolved.set(a.payment_id, (unresolved.get(a.payment_id) ?? 0) + 1);
  for (const [p, n] of unresolved) { checks++; if (n > 1) fail.push(`I3 ${n} unresolved attempts on payment ${p}`); }
  const charges = await dbRows<{ id: string; payment_id: string | null; attempt_id: string | null; disposition: string; reason: string | null }>(`fee_charges?club_id=eq.${FEE}&select=id,payment_id,attempt_id,disposition,reason`);
  // one charge per succeeded attempt (an extra charge found later by reconciliation is a separate, owed-back row)
  for (const a of atts.filter((x) => x.status === "succeeded")) { checks++; const n = charges.filter((c) => c.attempt_id === a.id && c.reason !== "extra_charge").length; if (n !== 1) fail.push(`I3 succeeded attempt ${a.id} has ${n} charges`); }
  // I4
  for (const b of bookings) {
    if (!b.client_token || !sent.has(b.client_token)) continue;
    const s = sent.get(b.client_token)!;
    checks++;
    if (Math.round(Number(b.price_usd) * 100) !== Math.round(s.quote.court_price * 100) || Math.round(Number(b.fee_usd ?? 0) * 100) !== Math.round(s.quote.platform_fee * 100))
      fail.push(`I4 booking ${b.id} at ${b.price_usd}+${b.fee_usd}, accepted ${s.quote.court_price}+${s.quote.platform_fee}`);
    checks++; if (b.player_id !== s.who) fail.push(`I4 booking ${b.id} belongs to ${b.player_id}, sent by ${s.who}`);
  }
  // I5, I6
  const payIds = new Set(pays.map((p) => p.id));
  const bookingOfPay = new Map(pays.map((p) => [p.id, p.booking_id]));
  const statusOf = new Map(bookings.map((b) => [b.id, b.status]));
  for (const c of charges) {
    checks++;
    if (c.reason === "unmatched") { if (c.disposition === "kept") fail.push(`I6 unmatched charge ${c.id} kept`); continue; }   // owed back, nobody's booking
    if (!c.payment_id || !payIds.has(c.payment_id)) { fail.push(`I6 charge ${c.id} without payment`); continue; }
    const st = statusOf.get(bookingOfPay.get(c.payment_id)!);
    checks++;
    // a fee is KEPT only for the success that confirmed the booking (outcome 'confirmed'); afterwards the booking may be
    // played, missed, or cancelled by the PLAYER (the fee is kept, as the terms say; a club's cancellation turns it into
    // refund_due). A kept charge on a booking that never confirmed (pending, expired), or from a late or duplicate
    // success, is retained incorrectly.
    const att = atts.find((a) => a.id === c.attempt_id);
    if (c.disposition === "kept" && (att?.outcome !== "confirmed" || st === "pending" || st === "expired")) fail.push(`I5 kept charge ${c.id} (attempt outcome ${att?.outcome}) on a ${st} booking`);
    if (!["refund_due", "refunded", "kept"].includes(c.disposition)) fail.push(`I5 charge ${c.id} has disposition ${c.disposition}`);
  }
  // I7 (a sample: three bookings, read by another stress player)
  for (const b of shuffle(bookings.filter((x) => x.client_token && x.club_id === DESK)).slice(0, 3)) {
    const other = S(1 + ((Number.parseInt(b.player_id.slice(4, 6), 10) || 1) % 24));
    if (other === b.player_id) continue;
    checks++;
    const look = await findByToken(b.client_token!, sessionOf(other));
    if (look.kind === "found") fail.push(`I7 ${other} found ${b.player_id}'s booking by its token`);
    const { data } = await clientFor(sessionOf(other).token).rpc("my_booking", { p_booking: b.id });
    checks++; if (Array.isArray(data) && data.length) fail.push(`I7 ${other} read ${b.player_id}'s booking`);
  }
  if (fail.length) {
    const out = path.join(__dirname, "../journeys/out/stress-failing-seeds.json");
    const prev = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : [];
    prev.push({ seed: SEED, iterations: ITER, where, failures: fail.slice(0, 20), at: new Date().toISOString() });
    fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(prev, null, 2));
  }
  expect(fail).toEqual([]);
}

let scenarios = 0, iterations = 0;
/** A scenario: ITER iterations, each with fresh slots and players, each followed by the full audit. */
const scenario = (name: string, body: (i: number) => Promise<void>) =>
  when("0132")(`${name} (seed ${SEED}, ${ITER} iterations)`, async () => {
    scenarios++;
    for (let i = 0; i < ITER; i++) { iterations++; await body(i); await audit(`${name} #${i}`); }
  }, 600_000);

beforeAll(async () => {
  await startServer();
  (gw as unknown as { seq: number }).seq = 4_000_000 + SEED * 10_000;   // unique provider references per file and seed
  signIn(STAFF);
});
afterAll(async () => {
  console.log(`STRESS seed=${SEED} scenarios=${scenarios} iterations=${iterations} audits=${audits} invariant-checks=${checks} refusals=${JSON.stringify(Object.fromEntries(refusals))}`);
  await stopServer();
});
beforeEach(() => { onlineManager.setOnline(true); });

const players = () => shuffle(Array.from({ length: 24 }, (_, i) => S(i + 1)));
const live = (court: string, start: Date, end: Date) => dbRows<{ id: string; player_id: string }>(`bookings?court_id=eq.${court}&status=in.(pending,confirmed)&start_at=lt.${encodeURIComponent(end.toISOString())}&end_at=gt.${encodeURIComponent(start.toISOString())}&select=id,player_id`);

scenario("ST-01 many players race for one court and time", async () => {
  const sl = freshSlot(), { start, end } = sl, court = DCOURT(sl.k), q = await quote(court, start, end);
  const who = players().slice(0, 6 + Math.floor(rnd() * 6));
  const rs = await Promise.all(who.map((p) => book(p, DESK, court, start, end, q)));
  expect(rs.filter((r) => r.kind === "reserved").length).toBe(1);
  expect(await live(court, start, end)).toHaveLength(1);
});

scenario("ST-02 overlapping reservations of different durations", async () => {
  const base = freshSlot(120), court = DCOURT(base.k);
  const offsets = shuffle([0, 30, 60, 90]), durs = [60, 90, 120];
  const tries = await Promise.all(offsets.map(async (o, k) => {
    const start = new Date(base.start.getTime() + o * 60_000), end = new Date(start.getTime() + pick(durs) * 60_000);
    return book(players()[k], DESK, court, start, end, await quote(court, start, end));
  }));
  expect(tries.some((r) => r.kind === "reserved")).toBe(true);
});

scenario("ST-03 adjacent, non-overlapping reservations all succeed", async () => {
  const base = freshSlot(), court = DCOURT(base.k);
  const slots = [0, 60].map((o) => ({ start: new Date(base.start.getTime() + o * 60_000), end: new Date(base.start.getTime() + (o + 60) * 60_000) }));
  const who = players();
  const rs = await Promise.all(slots.map(async (s, k) => book(who[k], DESK, court, s.start, s.end, await quote(court, s.start, s.end))));
  expect(rs.map((r) => r.kind)).toEqual(["reserved", "reserved"]);
});

scenario("ST-04 a cancellation and a new reservation of the same slot at the same moment", async () => {
  const sl = freshSlot(), { start, end } = sl, court = DCOURT(sl.k), q = await quote(court, start, end);
  const [a, b] = players();
  const first = await book(a, DESK, court, start, end, q);
  expect(first.kind).toBe("reserved");
  const id = (first as Extract<ReserveResult, { kind: "reserved" }>).value.bookingId;
  await Promise.all([clientFor(sessionOf(a).token).rpc("cancel_booking", { p_booking: id }), book(b, DESK, court, start, end, q)]);
});

scenario("ST-05 a reservation while staff blocks the court", async () => {
  const sl = freshSlot(), { start, end } = sl, court = DCOURT(sl.k), q = await quote(court, start, end);
  const [blk, r] = await Promise.all([
    clientFor(sessionOf(STAFF).token).rpc("staff_block", { p_club: DESK, p_court: court, p_start: start.toISOString(), p_end: end.toISOString(), p_reason: "stress" }),
    book(players()[0], DESK, court, start, end, q),
  ]);
  const blocks = await dbRows(`blocks?court_id=eq.${court}&start_at=lt.${encodeURIComponent(end.toISOString())}&end_at=gt.${encodeURIComponent(start.toISOString())}&select=id`);
  // never both a live booking and a block on the same time
  expect(blocks.length > 0 && (await live(court, start, end)).length > 0).toBe(false);
  void blk; void r;
});

scenario("ST-06 a reservation while staff creates a walk-in", async () => {
  const sl = freshSlot(), { start, end } = sl, court = DCOURT(sl.k), q = await quote(court, start, end);
  const [w, r] = await Promise.all([
    clientFor(sessionOf(STAFF).token).rpc("staff_book_req", { p_club: DESK, p_court: court, p_start: start.toISOString(), p_end: end.toISOString(), p_name: "Walk-in", p_phone: "+96171999999", p_request: randomUUID() }),
    book(players()[0], DESK, court, start, end, q),
  ]);
  expect((w.error ? 0 : 1) + (r.kind === "reserved" ? 1 : 0)).toBe(1);
});

scenario("ST-07 the price changes while the reservation is sent: booked at the accepted price, or asked again; never another amount", async () => {
  const sl = freshSlot(), { start, end } = sl, court = DCOURT(sl.k), q = await quote(court, start, end);
  const label = `stress-${SEED}-${slotNo}`, hh = new Date(start.getTime() + 2 * 3600_000).toISOString().slice(11, 16), he = new Date(end.getTime() + 2 * 3600_000).toISOString().slice(11, 16);
  const [r] = await Promise.all([
    book(players()[0], DESK, court, start, end, q),
    admin().from("price_rules").insert({ club_id: DESK, court_id: court, start_time: hh, end_time: he, price_usd: 30 + 1 + Math.floor(rnd() * 20), label }),
  ]);
  expect(["reserved", "price_changed"]).toContain(r.kind);
  await admin().from("price_rules").delete().eq("label", label);
});

scenario("ST-08 a price rule deleted while the reservation is sent", async () => {
  const sl = freshSlot(), { start, end } = sl, court = DCOURT(sl.k);
  const label = `stress-del-${SEED}-${slotNo}`, hh = new Date(start.getTime() + 2 * 3600_000).toISOString().slice(11, 16), he = new Date(end.getTime() + 2 * 3600_000).toISOString().slice(11, 16);
  await admin().from("price_rules").insert({ club_id: DESK, court_id: court, start_time: hh, end_time: he, price_usd: 44, label });
  const q = await quote(court, start, end);
  const [r] = await Promise.all([book(players()[0], DESK, court, start, end, q), admin().from("price_rules").delete().eq("label", label)]);
  expect(["reserved", "price_changed"]).toContain(r.kind);
});

scenario("ST-09 availability changes between display and confirmation", async () => {
  const sl = freshSlot(), { start, end } = sl, court = DCOURT(sl.k), q = await quote(court, start, end);
  const [a, b] = players();
  expect((await book(b, DESK, court, start, end, q)).kind).toBe("reserved");   // someone else, after the display
  expect(await book(a, DESK, court, start, end, q)).toMatchObject({ kind: "refused", failure: { reason: "slot_taken" } });
});

scenario("ST-10 Reserve tapped repeatedly (same request token, concurrently)", async () => {
  const sl = freshSlot(), { start, end } = sl, court = DCOURT(sl.k), q = await quote(court, start, end), tok = randomUUID(), p = players()[0];
  const rs = await Promise.all(Array.from({ length: 3 + Math.floor(rnd() * 4) }, () => book(p, DESK, court, start, end, q, tok)));
  expect(new Set(rs.filter((r) => r.kind === "reserved").map((r) => (r as Extract<ReserveResult, { kind: "reserved" }>).value.bookingId)).size).toBe(1);
});

scenario("ST-11 the same token reused for another slot or another player: never a second booking, never another player's", async () => {
  const s1 = freshSlot(), s2 = sameCourtSlot(s1), court = DCOURT(s1.k), tok = randomUUID(), [a, b] = players();
  expect((await book(a, DESK, court, s1.start, s1.end, await quote(court, s1.start, s1.end), tok)).kind).toBe("reserved");
  const other = await reserve({ token: tok, mode: "at_desk", clubId: DESK, courtId: court, start: s2.start, end: s2.end, quote: (await quote(court, s2.start, s2.end))! }, { auth: { token: sessionOf(a).token }, attempts: 1, waitMs: () => 0 });
  expect(other.kind).not.toBe("reserved");
  const theirs = await reserve({ token: tok, mode: "at_desk", clubId: DESK, courtId: court, start: s1.start, end: s1.end, quote: (await quote(court, s1.start, s1.end))! }, { auth: { token: sessionOf(b).token }, attempts: 1, waitMs: () => 0 });
  expect(theirs.kind).not.toBe("reserved");
});

scenario("ST-12 the answer is lost after the commit (also: the app killed right after sending): the token finds the one booking", async () => {
  const sl = freshSlot(), { start, end } = sl, court = DCOURT(sl.k), q = await quote(court, start, end), tok = randomUUID(), p = players()[0];
  await proxyFault({ match: "rpc/reserve_quoted", mode: "lose_response", count: 1 });
  const r = await book(p, DESK, court, start, end, q, tok);
  expect(r.kind).not.toBe("refused");
  const found = await findByToken(tok, sessionOf(p), { clubId: DESK, courtId: court, start: start.toISOString(), end: end.toISOString(), quote: q });
  expect(found).toMatchObject({ kind: "found", status: "confirmed" });
  const again = await book(p, DESK, court, start, end, q, tok);              // relaunched: the same request again
  expect(again).toMatchObject({ kind: "reserved", value: { already: true } });
});

scenario("ST-13 Pay tapped repeatedly on one held fee booking, from two phones: one attempt", async () => {
  const sl = freshSlot(), { start, end } = sl, court = FCOURT(sl.k), q = await quote(court, start, end), p = players()[0];
  const r = await book(p, FEE, court, start, end, q, randomUUID(), "fee_online");
  if (r.kind !== "reserved") return;                                       // another stress player holds it: audited anyway
  const { bookingId, paymentId } = r.value as { bookingId: string; paymentId: string };
  const a = payPhone(p), b = payPhone(p);
  await Promise.all([a.start(p, bookingId, paymentId), a.start(p, bookingId, paymentId), b.start(p, bookingId, paymentId), b.start(p, bookingId, paymentId)]);
  expect((await dbRows(`payment_attempts?payment_id=eq.${paymentId}&select=id`)).length).toBe(1);
  // settle it (paid or declined) so this player's later fee holds are not blocked by rule P
  const att = (await dbRows<{ id: string }>(`payment_attempts?payment_id=eq.${paymentId}&select=id`))[0].id;
  if (rnd() < 0.5) gw.pay(att); else gw.decline(att);
  await verifyAndRecord(admin(), gw, att);
});

scenario("ST-14 the hold ends while the player is on the way to Pay: no attempt, no charge", async () => {
  const sl = freshSlot(), { start, end } = sl, court = FCOURT(sl.k), q = await quote(court, start, end), p = players()[1];
  const r = await book(p, FEE, court, start, end, q, randomUUID(), "fee_online");
  if (r.kind !== "reserved") return;
  const { bookingId, paymentId } = r.value as { bookingId: string; paymentId: string };
  await admin().from("bookings").update({ hold_expires_at: new Date(Date.now() - 1000).toISOString() }).eq("id", bookingId);
  const out = await payPhone(p).start(p, bookingId, paymentId);
  expect(out.kind).not.toBe("redirect");
  expect(await dbRows(`payment_attempts?payment_id=eq.${paymentId}&select=id`)).toEqual([]);
});

scenario("ST-15 the price changed after the player saw it and before they confirmed (no race): never booked at an amount the player did not accept", async () => {
  const sl = freshSlot(), { start, end } = sl, court = DCOURT(sl.k), q = await quote(court, start, end);
  const label = `stress-stale-${SEED}-${slotNo}`, hh = new Date(start.getTime() + 2 * 3600_000).toISOString().slice(11, 16), he = new Date(end.getTime() + 2 * 3600_000).toISOString().slice(11, 16);
  const up = rnd() < 0.5;
  await admin().from("price_rules").insert({ club_id: DESK, court_id: court, start_time: hh, end_time: he, price_usd: up ? 30 + 5 + Math.floor(rnd() * 30) : 5 + Math.floor(rnd() * 20), label });
  const r = await book(players()[0], DESK, court, start, end, q);
  expect(r.kind).toBe("price_changed");
  await admin().from("price_rules").delete().eq("label", label);
});
