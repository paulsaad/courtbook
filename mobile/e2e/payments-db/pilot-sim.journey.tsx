/**
 * Commercial pilot simulation (§5, 7 Dec): several days of MatchSlot use by many interacting accounts, against the
 * REAL local database, through the app's own calls (reserve, PayController and its HTTP request, the game and chat
 * calls the screens make, the counters), with the website's own payment engine and Main's fake gateway (server.ts).
 * Reproducible: one seed decides every choice (SIM_SEED, default 7); SIM_DAYS days (default 4). After every day the
 * database is checked against invariants; any break fails the run and names the day, the rule and the rows.
 *
 *   bash e2e/payments-db/run.sh 080c3 --testPathPatterns pilot-sim          (from mobile/)
 *   SIM_SEED=42 SIM_DAYS=7 bash e2e/payments-db/run.sh 080c3 --testPathPatterns pilot-sim
 *
 * Report: e2e/journeys/out/sim-<seed>.json (what happened each day, and every invariant's result).
 *
 * Stress, every day (P1, 7 Dec evening): a reservation whose answer is lost (the proxy drops it after the commit), a
 * price change between the quote and the reservation, simultaneous payment operations on one attempt, a payment that
 * arrives after the hold ended, two staff cancelling the same booking at once, players racing for a game's last place,
 * and the payment worker interrupted (one attempt per run, resumed). Invariants I8–I10 cover them.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { onlineManager } from "@tanstack/react-query";
import { createClient } from "@supabase/supabase-js";
import { jwt, signIn, supabase } from "../journeys/localSupabase";
import { dbRows, serviceUpdate } from "../journeys/fixtures";
import { reserve } from "../../lib/reserve";
import { PayController } from "../../lib/payController";
import { paymentPost } from "../../lib/payments";
import { rpcFor } from "../../lib/gameActions";
import { sweepOpenAttempts, verifyAndRecord } from "@/lib/payments/attempts";
import { admin, gw, startServer, stopServer } from "./server";

const SEED = Number(process.env.SIM_SEED ?? 7), DAYS = Number(process.env.SIM_DAYS ?? 4);
const OUT = join(__dirname, "..", "journeys", "out", `sim-${SEED}.json`);
// mulberry32: one seed, the same run every time
let st = SEED >>> 0;
const rnd = () => { st = (st + 0x6d2b79f5) >>> 0; let t = st; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)];
const chance = (p: number) => rnd() < p;

const DESK = "ce000000-0000-4000-8000-0000000000ce", FEE = "cf000000-0000-4000-8000-0000000000cf";
const DESK_COURTS = [1, 2, 3].map((n) => `ce${n}00000-0000-4000-8000-0000000000ce`);
const FEE_COURTS = [1, 2, 3, 4].map((n) => `cf${n}00000-0000-4000-8000-0000000000cf`);
const STAFF = "d9000000-0000-4000-8000-0000000000d9", STAFF2 = "db000000-0000-4000-8000-0000000000db";
const API = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const proxyFault = (f: Record<string, unknown>) => fetch(`${API}/__fault`, { method: "POST", body: JSON.stringify(f) });
/** Times a price change refused: nothing may be booked there by the player who was refused (I10). */
const refusedAtPrice: { who: string; court: string; start: string }[] = [];
const SIM = Array.from({ length: 20 }, (_, i) => `5e${(i + 1).toString(16).padStart(2, "0")}0000-0000-4000-8000-00000000005e`);
const tok = (id: string) => jwt({ sub: id, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] });
const as = (id: string) => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${tok(id)}` } } });
const service = () => admin();
type Log = Record<string, number | string[]>;
const report: { seed: number; days: { day: number; did: Log; checks: Record<string, string> }[] } = { seed: SEED, days: [] };

// each player's phone: its own PayController over its own storage
const phones = new Map<string, PayController>();
const phone = (who: string) => {
  if (!phones.has(who)) {
    const m = new Map<string, string>();
    phones.set(who, new PayController({
      storage: { getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => { m.set(k, v); }, removeItem: async (k) => { m.delete(k); } },
      post: paymentPost,
      session: async () => { const s = (await supabase.auth.getSession()).data.session; return s ? { userId: s.user.id, token: s.access_token } : null; },
      newKey: () => randomUUID(), isOnline: () => true, now: () => Date.now(),
    }));
  }
  return phones.get(who)!;
};
const beirutDate = (ahead: number) => new Date(Date.now() + 2 * 3600_000 + ahead * 86400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  onlineManager.setOnline(true);
  await startServer();
  // this file's gateway is a new instance: start its charge references past any earlier file's in the same database
  // (G-1 again would be a duplicate provider reference, which the database rightly refuses)
  (gw as unknown as { seq: number }).seq = 1_000_000;
  const { error } = await service().rpc("initialise_reconciliation_watermark", { p_provider: "whish", p_from: new Date(Date.now() - 3600_000).toISOString() });
  if (error && !/already/.test(error.message)) throw error;
});
afterAll(async () => {
  await stopServer();
  mkdirSync(join(OUT, ".."), { recursive: true });
  writeFileSync(OUT, JSON.stringify(report, null, 2));
});

const registered: string[] = [];
const simStart = new Date().toISOString();
const closed = new Set<string>();
const active = () => registered.filter((p) => !closed.has(p));

/** Registration in the app: the profile completed (name), age confirmed, rules accepted, a level for padel, a favourite. */
async function register(who: string, n: number) {
  const c = as(who);
  const steps = [
    await c.from("profiles").update({ name: `Synthetic Sim ${n}` }).eq("id", who),
    await c.rpc("confirm_age", { p_is_18_or_over: true, p_via: "app" }),
    await c.rpc("accept_community_rules"),
    await c.rpc("set_player_level", { p_sport: "padel", p_level: 1 + Math.floor(rnd() * 10) }),
    await c.rpc("set_club_favourite", { p_club: pick([DESK, FEE]), p_favourite: true }),
  ];
  const bad = steps.find((s) => s.error);
  if (bad) throw new Error(`registration ${who}: ${bad.error!.message}`);
  // the rules the booking path checks (rules_accepted_at, age) as the app's screens leave them
  registered.push(who);
}

/** A free start at a club for a day, as the app reads it (club_slots on 0129, else club_day_slots). */
async function freeStart(club: string, day: number): Promise<{ court: string; start: Date } | null> {
  const c = as(pick(active()));
  let rows: { court_id: string; start_at: string; free_minutes: number }[] = [];
  const r = await c.rpc("club_slots", { p_club: club, p_date: beirutDate(day), p_sport: "padel" });
  if (!r.error) rows = r.data as typeof rows;
  else {
    const o = await c.rpc("club_day_slots", { p_date: beirutDate(day), p_sport: "padel", p_governorate: null, p_district: null, p_query: null });
    rows = ((o.data ?? []) as (typeof rows[number] & { club_id: string })[]).filter((x) => x.club_id === club);
  }
  const ok = rows.filter((x) => x.free_minutes >= 60);
  if (!ok.length) return null;
  const x = pick(ok);
  return { court: x.court_id, start: new Date(x.start_at) };
}

async function day(d: number) {
  const did: Log = { registered: 0, reservations: 0, refused: 0, paid: 0, declined: 0, abandoned: 0, games: 0, privateGames: 0, joins: 0, joinRefused: 0,
    accepted: 0, declinedReq: 0, messages: 0, playerCancels: 0, clubCancels: 0, closedAccounts: 0, startRefusals: [], errors: [],
    lostRecovered: 0, priceRefused: 0, racedPayments: 0, latePayments: 0, staffRaces: 0, lastPlaceRaces: 0, workerSlices: 0 };
  const err = (s: string) => (did.errors as string[]).push(s);
  const inc = (k: string, n = 1) => { did[k] = (did[k] as number) + n; };

  // 1. new players complete registration (4 on the first day, 3 after)
  for (const who of SIM.filter((p) => !registered.includes(p)).slice(0, d === 1 ? 6 : 3)) { await register(who, SIM.indexOf(who) + 1); inc("registered"); }

  // 2. reservations: several players at once, some for the same time (contention is the point)
  const wanted: { who: string; club: string; at: { court: string; start: Date } }[] = [];
  for (let i = 0; i < 6; i++) {
    const club = pick([DESK, FEE]);
    const at = await freeStart(club, 1 + Math.floor(rnd() * 6));
    if (at) wanted.push({ who: pick(active()), club, at });
  }
  if (wanted.length > 1) wanted.push({ ...wanted[0], who: pick(active()) });       // a second player on the same time
  const results = await Promise.all(wanted.map((w) => reserve({ token: randomUUID(), mode: w.club === DESK ? "at_desk" : "fee_online", clubId: w.club, courtId: w.at.court, start: w.at.start, end: new Date(w.at.start.getTime() + 3600_000) }, { auth: { token: tok(w.who) } })));
  const confirmedDesk: { who: string; booking: string }[] = [];
  for (let i = 0; i < wanted.length; i++) {
    const r = results[i], w = wanted[i];
    if (r.kind !== "reserved") { inc("refused"); continue; }
    inc("reservations");
    if (w.club === DESK) { confirmedDesk.push({ who: w.who, booking: r.value.bookingId }); continue; }
    // the fee: pay (most), decline, or walk away (the hold then runs out)
    signIn(w.who);
    const s = await phone(w.who).start(w.who, r.value.bookingId, r.value.paymentId!);
    if (s.kind === "refused") { (did.startRefusals as string[]).push(s.error); continue; }   // a named answer (e.g. a newer hold of the same player replaced this one)
    if (s.kind !== "redirect") { err(`start ${s.kind}`); continue; }
    const att = (s as { url: string }).url.split("/").pop()!;
    const roll = rnd();
    if (roll < 0.75) { gw.pay(att); if (chance(0.5)) await verifyAndRecord(service(), gw, att); inc("paid"); }
    else if (roll < 0.87) { gw.decline(att); inc("declined"); }
    else { await serviceUpdate("bookings", `id=eq.${r.value.bookingId}`, { hold_expires_at: new Date(Date.now() - 60_000).toISOString() }); inc("abandoned"); }
    const chk = await phone(w.who).check(w.who, r.value.paymentId!);           // the app's own check on return
    if (chk.kind !== "status") err(`check ${chk.kind}`);
  }
  signIn(null);

  // 3. games: on some confirmed bookings, and some without a court; one in four made private (closed)
  const games: { id: string; owner: string; mode: string }[] = [];
  for (const b of confirmedDesk.slice(0, 2)) {
    const mode = pick(["open", "approval"]);
    const { data, error } = await as(b.who).rpc("post_match", { p_club: null, p_sport: "padel", p_start: null, p_end: null, p_booking: b.booking, p_level_min: null, p_level_max: null, p_players_needed: 1 + Math.floor(rnd() * 3), p_note: `Sim day ${d}`, p_join_mode: mode });
    if (error) { err(`post booking: ${error.message}`); continue; }
    games.push({ id: data as string, owner: b.who, mode }); inc("games");
  }
  {
    const who = pick(active()), mode = pick(["open", "approval"]);
    const at = await freeStart(DESK, 2 + Math.floor(rnd() * 4));
    if (at) {
      const { data, error } = await as(who).rpc("post_match", { p_club: DESK, p_sport: "padel", p_start: at.start.toISOString(), p_end: new Date(at.start.getTime() + 5400_000).toISOString(), p_booking: null, p_level_min: null, p_level_max: null, p_players_needed: 2, p_note: `Sim no court ${d}`, p_join_mode: mode });
      if (error) err(`post no court: ${error.message}`); else { games.push({ id: data as string, owner: who, mode }); inc("games"); }
    }
  }
  // 4. joins, decisions, a full game refusing more, a private game
  for (const g of games) {
    const joiners = active().filter((p) => p !== g.owner).sort(() => rnd() - 0.5).slice(0, 4);
    for (const j of joiners) {
      const a = rpcFor(g.id, { kind: "join" });
      const { error } = await as(j).rpc(a.fn, a.args);
      if (error) inc("joinRefused"); else inc("joins");
    }
    if (g.mode === "approval") {
      const pending = await dbRows<{ profile_id: string }>(`match_players?match_id=eq.${g.id}&status=eq.pending&select=profile_id`);
      for (const p of pending) {
        const accept = chance(0.6);
        const a = rpcFor(g.id, { kind: "decide", profileId: p.profile_id, accept });
        const { error } = await as(g.owner).rpc(a.fn, a.args);
        if (!error) inc(accept ? "accepted" : "declinedReq");
      }
    }
    if (chance(0.25)) {
      const a = rpcFor(g.id, { kind: "status", status: "closed" });
      const { error } = await as(g.owner).rpc(a.fn, a.args);
      if (!error) inc("privateGames");
    }
    // 5. chat among the people in the game
    const members = [g.owner, ...(await dbRows<{ profile_id: string }>(`match_players?match_id=eq.${g.id}&status=eq.accepted&select=profile_id`)).map((x) => x.profile_id)];
    for (let k = 0; k < 3; k++) {
      const who = pick(members);
      const { error } = await as(who).from("match_messages").insert({ id: randomUUID(), match_id: g.id, profile_id: who, body: `day ${d} message ${k}` });
      if (error) err(`message: ${error.message}`); else inc("messages");
    }
    if (chance(0.5)) await as(pick(members)).rpc("mark_conversation_read", { p_match: g.id });
  }

  // 6. cancellations: a player cancels one of theirs; the club cancels another (a paid fee one when there is)
  const upcoming = await dbRows<{ id: string; player_id: string; club_id: string }>(`bookings?status=eq.confirmed&start_at=gt.${encodeURIComponent(new Date().toISOString())}&player_id=not.is.null&select=id,player_id,club_id&order=created_at.desc&limit=20`);
  const mine = upcoming.filter((b) => b.club_id === DESK);
  if (mine.length) { const b = pick(mine); const { error } = await as(b.player_id).rpc("cancel_booking", { p_booking: b.id }); if (!error) inc("playerCancels"); else err(`cancel: ${error.message}`); }
  const fees = upcoming.filter((b) => b.club_id === FEE);
  if (fees.length && chance(0.7)) { const b = pick(fees); const { error } = await as(STAFF).rpc("club_cancel_booking", { p_booking: b.id, p_club_caused: true }); if (!error) inc("clubCancels"); else err(`club cancel: ${error.message}`); }
  // the sweep the scheduler runs: every unresolved payment asked about
  await sweepOpenAttempts(service(), gw, { minAgeSeconds: 0, maxAgeHours: 24, limit: 100 });

  await stress(d, did, inc, err);

  // 7. on the last day, one player closes their account in the app
  if (d === DAYS) {
    await service().rpc("record_deletion_worker_run", { p_counts: null });
    const who = active().find((p) => p !== STAFF)!;
    const { error } = await as(who).rpc("close_my_account", { p_via: "app" });
    if (error) err(`close: ${error.message}`); else { closed.add(who); inc("closedAccounts"); }
  }
  return did;
}

// ------------------------------------------------------------------------------------------------- stress
async function stress(d: number, did: Log, inc: (k: string, n?: number) => void, err: (s: string) => void) {
  const end = (t: Date) => new Date(t.getTime() + 3600_000);
  // S1 a lost answer: the reservation commits, the answer is dropped; the app retries with the same token → one booking
  {
    const who = pick(active()), at = await freeStart(DESK, 1 + Math.floor(rnd() * 6));
    if (at) {
      await proxyFault({ match: "rpc/book_at_desk", mode: "lose_response", count: 1 });
      const token = randomUUID();
      const r = await reserve({ token, mode: "at_desk", clubId: DESK, courtId: at.court, start: at.start, end: end(at.start) }, { auth: { token: tok(who) } });
      await proxyFault({ clear: true });
      const rows = await dbRows(`bookings?client_token=eq.${token}&select=id`);
      if (r.kind === "reserved" && rows.length === 1) inc("lostRecovered");
      else if (r.kind !== "reserved" && rows.length === 0) inc("refused");
      else err(`S1 lost answer: ${r.kind}, ${rows.length} bookings for one token`);
    }
  }
  // S2 the price changes between the quote the player saw and the reservation: nothing is booked, the new price is said
  {
    const who = pick(active()), club = pick([DESK, FEE]), at = await freeStart(club, 2 + Math.floor(rnd() * 5));
    if (at) {
      const c = as(who);
      const { data: q } = await c.rpc("quote_price", { p_court: at.court, p_start: at.start.toISOString(), p_end: end(at.start).toISOString() });
      const { data: fee } = await c.from("clubs").select("service_fee_usd").eq("id", club).single();
      const beirut = new Date(at.start.getTime() + 2 * 3600_000).toISOString().slice(11, 16);
      const { data: rule, error: re } = await service().from("price_rules").insert({ club_id: club, court_id: at.court, start_time: beirut, end_time: new Date(at.start.getTime() + 2 * 3600_000 + 3600_000).toISOString().slice(11, 16), price_usd: Number(q) + 7, label: `Sim change ${d}` }).select("id").single();
      if (re) err(`S2 rule: ${re.message}`);
      else {
        const r = await reserve({ token: randomUUID(), mode: club === DESK ? "at_desk" : "fee_online", clubId: club, courtId: at.court, start: at.start, end: end(at.start),
          expected: { price: Number(q), fee: club === FEE ? Number((fee as { service_fee_usd: number }).service_fee_usd) : null } }, { auth: { token: tok(who) } });
        if (r.kind === "price_changed" && r.now.price === Number(q) + 7) { inc("priceRefused"); refusedAtPrice.push({ who, court: at.court, start: at.start.toISOString() }); }
        else if (r.kind !== "refused") err(`S2 price change: ${r.kind}`);
        await service().from("price_rules").delete().eq("id", (rule as { id: string }).id);
      }
    }
  }
  // S3 simultaneous payment operations on one attempt: the return check, the callback and the sweep at the same moment
  // S4 a payment that arrives after the hold ended (the player came back late): refund owed, booking not confirmed
  for (const late of [false, true]) {
    const who = pick(active()), at = await freeStart(FEE, 1 + Math.floor(rnd() * 6));
    if (!at) continue;
    const r = await reserve({ token: randomUUID(), mode: "fee_online", clubId: FEE, courtId: at.court, start: at.start, end: end(at.start) }, { auth: { token: tok(who) } });
    if (r.kind !== "reserved") { inc("refused"); continue; }
    signIn(who);
    const s = await phone(who).start(who, r.value.bookingId, r.value.paymentId!);
    signIn(null);
    if (s.kind !== "redirect") { (did.startRefusals as string[]).push(s.kind === "refused" ? s.error : s.kind); continue; }
    const att = (s as { url: string }).url.split("/").pop()!;
    if (late) {
      await serviceUpdate("bookings", `id=eq.${r.value.bookingId}`, { hold_expires_at: new Date(Date.now() - 60_000).toISOString() });
      await service().rpc("expire_stale_holds", { p_court: at.court });
      gw.pay(att);
      await sweepOpenAttempts(service(), gw, { minAgeSeconds: 0, maxAgeHours: 24, limit: 100 });
      const [b] = await dbRows<{ status: string }>(`bookings?id=eq.${r.value.bookingId}&select=status`);
      if (b.status === "confirmed") err(`S4 late payment confirmed ${r.value.bookingId}`); else inc("latePayments");
    } else {
      gw.pay(att);
      const all = await Promise.allSettled([verifyAndRecord(service(), gw, att), verifyAndRecord(service(), gw, att),
        sweepOpenAttempts(service(), gw, { minAgeSeconds: 0, maxAgeHours: 24, limit: 100 })]);
      if (all.some((x) => x.status === "rejected")) err(`S3 raced payment: ${all.map((x) => x.status === "rejected" ? String(x.reason) : "ok").join(" | ")}`);
      else inc("racedPayments");
    }
  }
  // S5 two members of staff cancel the same booking at the same moment: it is cancelled once
  {
    const [b] = await dbRows<{ id: string }>(`bookings?status=eq.confirmed&club_id=eq.${DESK}&start_at=gt.${encodeURIComponent(new Date().toISOString())}&select=id&order=created_at.desc&limit=1`);
    if (b) {
      const both = await Promise.all([as(STAFF).rpc("club_cancel_booking", { p_booking: b.id, p_club_caused: true }), as(STAFF2).rpc("club_cancel_booking", { p_booking: b.id, p_club_caused: false })]);
      const [row] = await dbRows<{ status: string }>(`bookings?id=eq.${b.id}&select=status`);
      if (row.status !== "cancelled") err(`S5 staff race: ${row.status}; ${both.map((x) => x.error?.message ?? "ok").join(" | ")}`);
      else { inc("staffRaces"); inc("clubCancels"); }
    }
  }
  // S6 four players race for an open game's last place
  {
    const owner = pick(active()), at = await freeStart(DESK, 2 + Math.floor(rnd() * 4));
    if (at) {
      const { data: g, error } = await as(owner).rpc("post_match", { p_club: DESK, p_sport: "padel", p_start: at.start.toISOString(), p_end: new Date(at.start.getTime() + 5400_000).toISOString(), p_booking: null, p_level_min: null, p_level_max: null, p_players_needed: 1, p_note: `Sim race ${d}`, p_join_mode: "open" });
      if (error) err(`S6 post: ${error.message}`);
      else {
        const racers = active().filter((p) => p !== owner).sort(() => rnd() - 0.5).slice(0, 4);
        const a = rpcFor(g as string, { kind: "join" });
        await Promise.all(racers.map((j) => as(j).rpc(a.fn, a.args)));
        const acc = await dbRows(`match_players?match_id=eq.${g}&status=eq.accepted&select=profile_id`);
        if (acc.length !== 1) err(`S6 last place: ${acc.length} accepted for 1`); else inc("lastPlaceRaces");
      }
    }
  }
  // S7 the payment worker interrupted: one attempt per run (as if stopped after each), resumed until nothing is open
  for (let i = 0; i < 10; i++) {
    const open = await dbRows(`payment_attempts?status=in.(starting,open)&select=id`);
    if (!open.length) break;
    await sweepOpenAttempts(service(), gw, { minAgeSeconds: 0, maxAgeHours: 24, limit: 1 });
    inc("workerSlices");
  }
}

// ---------------------------------------------------------------------------------------------- invariants
type Check = [string, () => Promise<string | null>];
const CHECKS: Check[] = [
  ["I1 no two live bookings overlap on a court", async () => {
    const rows = await dbRows<{ id: string; court_id: string; start_at: string; end_at: string; status: string; hold_expires_at: string | null }>(`bookings?or=(status.eq.confirmed,and(status.eq.pending,hold_expires_at.gt.${encodeURIComponent(new Date().toISOString())}))&court_id=not.is.null&select=id,court_id,start_at,end_at,status,hold_expires_at`);
    for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i], b = rows[j];
      if (a.court_id === b.court_id && Date.parse(a.start_at) < Date.parse(b.end_at) && Date.parse(b.start_at) < Date.parse(a.end_at)) return `${a.id} overlaps ${b.id}`;
    }
    return null;
  }],
  ["I2 every confirmed fee booking is paid, with exactly one kept charge", async () => {
    type Pay = { id: string; status: string };
    const rows = await dbRows<{ id: string; payments: Pay[] | Pay | null }>(`bookings?club_id=eq.${FEE}&status=eq.confirmed&select=id,payments(id,status)`);
    for (const b of rows) {
      const p = Array.isArray(b.payments) ? b.payments[0] : b.payments;   // one payment per booking: PostgREST embeds it as an object
      if (!p || p.status !== "paid") return `booking ${b.id}: payment ${p?.status ?? "none"}`;
      const kept = await dbRows(`fee_charges?payment_id=eq.${p.id}&disposition=eq.kept&select=id`);
      if (kept.length !== 1) return `booking ${b.id}: ${kept.length} kept charges`;
    }
    return null;
  }],
  ["I3 every charge the provider took is recorded once; money owed back only on bookings that are not confirmed", async () => {
    const taken = [...gw.pages.values()].flatMap((p) => p.charges).map((c) => c.providerRef);
    const recorded = await dbRows<{ provider_ref: string; disposition: string; payment_id: string }>(`fee_charges?select=provider_ref,disposition,payment_id`);
    const refs = recorded.map((r) => r.provider_ref);
    for (const t of taken) if (refs.filter((r) => r === t).length !== 1) return `provider charge ${t} recorded ${refs.filter((r) => r === t).length} times`;
    for (const r of recorded.filter((x) => x.disposition === "refund_due")) {
      const [b] = await dbRows<{ bookings: { status: string } }>(`payments?id=eq.${r.payment_id}&select=bookings(status)`);
      if (b?.bookings?.status === "confirmed") return `refund owed on a confirmed booking (payment ${r.payment_id})`;
    }
    return null;
  }],
  ["I4 no game has more accepted players than places", async () => {
    const games = await dbRows<{ id: string; players_needed: number; match_players: { status: string }[] }>(`matches?select=id,players_needed,match_players(status)`);
    for (const g of games) { const n = g.match_players.filter((p) => p.status === "accepted").length; if (n > g.players_needed) return `game ${g.id}: ${n} accepted for ${g.players_needed}`; }
    return null;
  }],
  ["I5 a private (closed) game is not offered to someone outside it", async () => {
    const priv = await dbRows<{ id: string; organizer_id: string }>(`matches?status=eq.closed&select=id,organizer_id`);
    for (const g of priv) {
      const inside = new Set([g.organizer_id, ...(await dbRows<{ profile_id: string }>(`match_players?match_id=eq.${g.id}&select=profile_id`)).map((x) => x.profile_id)]);
      const outsider = active().find((p) => !inside.has(p));
      if (!outsider) continue;
      const { data } = await as(outsider).rpc("open_matches", {});
      if (((data ?? []) as { id: string }[]).some((m) => m.id === g.id)) return `closed game ${g.id} offered to ${outsider}`;
    }
    return null;
  }],
  ["I6 counters: the Bell count is the unread notices; the Messages count is the unread conversations in the inbox", async () => {
    for (const p of active()) {
      const c = as(p);
      const { data: counts, error } = await c.rpc("unread_notice_counts");
      if (error) return `${p}: ${error.message}`;
      const k = (Array.isArray(counts) ? counts[0] : counts) as { notices: number; messages: number };
      const bell = await c.from("notifications").select("id", { count: "exact", head: true }).eq("profile_id", p).is("read_at", null).neq("kind", "match_message");
      if (bell.count !== k.notices) return `${p}: Bell ${k.notices}, unread notices ${bell.count}`;
      const inbox = await c.rpc("my_conversations", { p_limit: 100, p_before_at: null, p_before_match: null });
      const unread = ((inbox.data ?? []) as { unread: boolean }[]).filter((x) => x.unread).length;
      if (unread !== k.messages) return `${p}: Messages ${k.messages}, inbox unread ${unread}`;
    }
    return null;
  }],
  ["I8 every confirmed app booking has exactly one booking confirmation for its player (none lost, none doubled by a retry)", async () => {
    const rows = await dbRows<{ id: string; player_id: string }>(`bookings?status=eq.confirmed&source=eq.app&player_id=not.is.null&created_at=gt.${encodeURIComponent(simStart)}&select=id,player_id`);
    for (const b of rows) {
      const n = await dbRows(`notifications?booking_id=eq.${b.id}&kind=eq.booking_confirmed&profile_id=eq.${b.player_id}&select=id`);
      if (n.length !== 1) return `booking ${b.id}: ${n.length} confirmations`;
    }
    return null;
  }],
  ["I9 after the worker's runs, an attempt is open only while the provider still says pending; no payment is both paid and owed back", async () => {
    const open = await dbRows<{ id: string }>(`payment_attempts?status=in.(starting,open)&created_at=gt.${encodeURIComponent(simStart)}&select=id`);
    for (const a of open) {
      const st = await gw.attemptStatus(a.id);
      if ((st as { state: string }).state !== "pending") return `attempt ${a.id} still open, the provider says ${JSON.stringify(st)}`;
    }
    const both = await dbRows<{ id: string }>(`payments?status=eq.paid&select=id,fee_charges!inner(disposition)&fee_charges.disposition=eq.refund_due`);
    return both.length ? `payment ${both[0].id} is paid and owed back` : null;
  }],
  ["I10 a player refused for a price change was not booked at that time anyway", async () => {
    for (const x of refusedAtPrice) {
      const rows = await dbRows(`bookings?player_id=eq.${x.who}&court_id=eq.${x.court}&start_at=eq.${encodeURIComponent(x.start)}&status=in.(confirmed,pending)&select=id`);
      if (rows.length) return `${x.who} booked ${x.court} at ${x.start} after a refusal`;
    }
    return null;
  }],
  ["I7 a closed account starts nothing new", async () => {
    for (const p of closed) {
      const at = await freeStart(DESK, 5);
      if (!at) continue;
      const r = await reserve({ token: randomUUID(), mode: "at_desk", clubId: DESK, courtId: at.court, start: at.start, end: new Date(at.start.getTime() + 3600_000) }, { auth: { token: tok(p) } });
      if (r.kind === "reserved") return `closed account ${p} booked ${r.value.bookingId}`;
    }
    return null;
  }],
];

test(`pilot simulation: ${DAYS} days, seed ${SEED}; every invariant holds after every day`, async () => {
  const broken: string[] = [];
  for (let d = 1; d <= DAYS; d++) {
    const did = await day(d);
    const checks: Record<string, string> = {};
    for (const [name, run] of CHECKS) { const r = await run(); checks[name] = r ?? "ok"; if (r) broken.push(`day ${d}: ${name}: ${r}`); }
    report.days.push({ day: d, did, checks });
    console.log(`SIM day ${d}: ${JSON.stringify(did)}`);
  }
  const totals = report.days.reduce((t: Record<string, number>, x) => { for (const [k, v] of Object.entries(x.did)) if (typeof v === "number") t[k] = (t[k] ?? 0) + v; return t; }, {});
  console.log(`SIM totals: ${JSON.stringify(totals)}`);
  // the simulation must actually exercise what it claims (a run where nothing happened proves nothing)
  for (const k of ["registered", "reservations", "paid", "games", "joins", "messages", "playerCancels", "lostRecovered", "priceRefused", "racedPayments", "latePayments", "staffRaces", "lastPlaceRaces"])
    expect([k, totals[k] > 0]).toEqual([k, true]);
  expect(report.days.flatMap((x) => x.did.errors as string[])).toEqual([]);
  expect(broken).toEqual([]);
}, 600_000);
