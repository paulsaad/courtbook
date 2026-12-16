/**
 * Round 2, WS2 (16 Dec, Paul): sustained booking endurance against a REAL local database (this tree's schema 0.9.0 +
 * club090 fixture), through the app's own code: players (fetchQuote → reserve → findByToken; cancel_booking as the
 * booking screen sends it) and the desk (serverSource walkIn / checkRequest / withdraw, cancel, closeCourt /
 * reopenCourt, desk payments through lib/desk/payments recordPayment/checkPending with the money screen's own
 * seen-balance and ledger revision, voids). LOCAL ONLY; skipped unless LOCAL_DB is set.
 *   ROUND=contention|network|mixed DURATION_MIN=30 SEED=n LOCAL_DB=club090_aux npx jest localdbEndurance
 * Network model per call: dropped before the database, answer lost after commit, and DELAYS before and after the
 * database (random, so answers come back out of order relative to the order the calls were made).
 * Invariants are checked by SQL every CHECK_MIN minutes and at the end (independent of what the app concluded):
 *   B1 no two active bookings overlap on a court;   B2 one booking at most per reservation token / walk-in request;
 *   B3 ownership: a token booking belongs to the player who sent it; a walk-in belongs to no player;
 *   B4 cancellation state: cancelled ⇔ cancelled_at set; an active booking has no cancelled_at;
 *   B5 no booking made inside a closure that existed before it (closures are checked against later bookings);
 *   P1 per booking: payments − voids ≥ 0 and never above the booking's price;
 *   P2 a void reverses exactly one payment of the same booking, at most once, same amount;
 *   P3 a cash entry belongs to an open-at-the-time drawer of the person who recorded it; card entries have none;
 *   P4 one ledger entry per request id;
 *   A1 what the app concluded matches the database: reserved/booked/recorded ⇒ present; refused ⇒ absent;
 *      uncertain ⇒ the app's own reconciliation (findByToken / checkRequest / checkPending) tells the truth.
 * Output: /tmp/campaign/r2/WS2-<round>-<seed>.json — duration, seed, operation counts by kind and outcome, latency
 * percentiles per operation, checks run and violations (each with the evidence).
 */
import { randomUUID } from "node:crypto";
import { CED, LocalDb, PEOPLE, dbName, rng, supabaseLike, type Cut } from "./fixtures/localdb/pgrest";
import { serverSource, type RpcClient } from "../lib/desk/source";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
const ROUND = (process.env.ROUND ?? "mixed") as "contention" | "network" | "mixed";
const DURATION_MS = Number(process.env.DURATION_MIN ?? 1) * 60_000;
const CHECK_MS = Number(process.env.CHECK_MIN ?? 2) * 60_000;
const SEED = Number(process.env.SEED ?? 1);
jest.setTimeout(DURATION_MS + 15 * 60_000);

const mockState: { sb: ReturnType<typeof supabaseLike> | null } = { sb: null };
jest.mock("../lib/supabase", () => ({ get supabase() { return mockState.sb; } }));
jest.mock("expo-crypto", () => ({ randomUUID: () => (require("node:crypto") as typeof import("node:crypto")).randomUUID() }));
// eslint-disable-next-line import/first
import { fetchQuote } from "../lib/quote";
// eslint-disable-next-line import/first
import { findByToken, newAttempt, reserve } from "../lib/reserve";
// eslint-disable-next-line import/first
import { recordPayment, checkPending, pendingFor } from "../lib/desk/payments";

const SCRATCH = `aux_ws2_${ROUND}`;
const PLAYERS = Array.from({ length: 120 }, (_, i) => `c2000000-0000-4000-8000-00000000${String(i + 1).padStart(4, "0")}`);
const STAFF = [PEOPLE.owner, PEOPLE.manager, PEOPLE.receptionist];
let db: LocalDb;
const r = rng(SEED * 104729 + ROUND.length);
// network model per round
const MODEL = {
  contention: { workers: 16, drop: 0.02, lost: 0.02, delay: 150, playerShare: 0.5, slots: 18 },
  network: { workers: 10, drop: 0.12, lost: 0.12, delay: 2500, playerShare: 0.5, slots: 40 },
  mixed: { workers: 12, drop: 0.06, lost: 0.06, delay: 800, playerShare: 0.45, slots: 30 },
}[ROUND];
const cut = (): Cut => { const x = r.next(); return x < MODEL.drop ? "before" : x < MODEL.drop + MODEL.lost ? "after" : "none"; };
const delays = (): [number, number] => [r.int(MODEL.delay), r.int(MODEL.delay)];
const deskAs = (sub: string, clean = false) => serverSource({
  rpc: (fn: string, a?: Record<string, unknown>) => db.client(sub, clean ? { cut: "none", calls: 0 } : { cut: cut(), calls: 0, delay: delays() }).rpc(fn, a ?? {}),
  from: (t: string) => db.client(sub, clean ? { cut: "none", calls: 0 } : { cut: "none", calls: 0, delay: delays() }).from(t),
} as unknown as RpcClient);

type Rec = { kind: string; outcome: string; ms: number; id?: string; ok?: boolean };
const recs: Rec[] = [];
const truth: { tokens: Map<string, { player: string; outcome: string; found?: string; booking?: string }>; walkins: Map<string, { outcome: string; settled?: string }>; payments: Map<string, { outcome: string; booking: string; cents: number }> } = { tokens: new Map(), walkins: new Map(), payments: new Map() };
const violations: { at: string; rule: string; detail: unknown }[] = [];
let checks = 0;
const kv = new Map<string, string>();
const KV = { get: async (k: string) => kv.get(k) ?? null, set: async (k: string, v: string) => { kv.set(k, v); }, del: async (k: string) => { kv.delete(k); } };

let window: { day: number; courts: string[] };
async function slotsFor(): Promise<{ court: string; start: Date; end: Date }[]> {
  const base = await db.sql<{ t: Date }>(`select (((now() at time zone 'Asia/Beirut')::date + $1::int + time '15:00') at time zone 'Asia/Beirut') as t`, [window.day]);
  const t0 = base[0].t.getTime(); const out: { court: string; start: Date; end: Date }[] = [];
  for (const court of window.courts) for (let k = 0; k < MODEL.slots / window.courts.length; k++) for (const len of [60, 90]) out.push({ court, start: new Date(t0 + k * 30 * 60_000), end: new Date(t0 + (k * 30 + len) * 60_000) });
  return out;
}
let SLOTS: { court: string; start: Date; end: Date }[] = [];
const time = async <T>(kind: string, f: () => Promise<T>, label: (x: T) => string): Promise<T> => {
  const t = Date.now(); const x = await f(); recs.push({ kind, outcome: label(x), ms: Date.now() - t }); return x;
};

async function playerReserve() {
  const p = r.pick(PLAYERS), s = r.pick(SLOTS);
  const q = await fetchQuote(s.court, s.start, s.end, p);
  if (q.kind !== "ok") { recs.push({ kind: "quote", outcome: q.kind, ms: 0 }); return; }
  const a = newAttempt({ mode: q.quote.payment_mode, clubId: CED, courtId: s.court, start: s.start, end: s.end, quote: q.quote });
  const res = await time("reserve", () => reserve(a, { auth: { token: p }, waitMs: () => r.int(400) }), (x) => x.kind === "refused" ? `refused/${x.failure.reason}` : x.kind);
  const rec: { player: string; outcome: string; found?: string; booking?: string } = { player: p, outcome: res.kind, booking: res.kind === "reserved" ? res.value.bookingId : undefined };
  if (res.kind === "uncertain") { const f = await findByToken(a.token, { userId: p, token: p }); rec.found = f.kind; }
  truth.tokens.set(a.token, rec);
  // sometimes the player cancels straight away (the booking screen's own call), concurrently with everyone else
  if (res.kind === "reserved" && r.chance(0.3)) {
    await time("player-cancel", () => db.client(p, { cut: cut(), calls: 0, delay: delays() }).rpc("cancel_booking", { p_booking: res.value.bookingId, p_club_caused: false }).catch((e) => ({ data: null, error: { message: String(e) } })), (x) => (x.error ? `error/${(x.error.message ?? "").slice(0, 30)}` : "ok"));
  }
}
async function deskWalkIn() {
  const s = r.pick(SLOTS), staff = r.pick(STAFF), req = randomUUID();
  const w = { club: CED, court: s.court, start: s.start.toISOString(), end: s.end.toISOString(), name: `Endure ${req.slice(0, 4)}`, phone: `+96171${String(r.int(999999)).padStart(6, "0")}` };
  const out = await time("walk-in", () => deskAs(staff).walkIn(w, req), (x) => x.kind === "refused" ? `refused/${x.code}` : x.kind);
  const rec: { outcome: string; settled?: string } = { outcome: out.kind };
  if (out.kind === "uncertain") {
    const c = r.chance(0.5) ? await deskAs(staff, true).checkRequest(CED, req) : await deskAs(staff, true).withdraw(CED, req);
    rec.settled = c.kind === "ok" ? (c.value === "landed" ? "landed" : "not_received") : "unknown";
  }
  truth.walkins.set(req, rec);
}
async function deskCancel() {
  const rows = await db.sql<{ id: string }>(`select id from bookings where club_id = $1 and status = 'confirmed' and court_id = any($2::uuid[]) and start_at > now() order by random() limit 1`, [CED, window.courts]);
  if (!rows.length) return;
  await time("desk-cancel", () => deskAs(r.pick(STAFF)).cancel(rows[0].id, r.chance(0.3)), (x) => x.kind === "error" ? `error/${x.message.slice(0, 30)}` : x.kind);
}
async function deskClosure() {
  const s = r.pick(SLOTS), staff = r.pick(STAFF);
  const out = await time("close-court", () => deskAs(staff).closeCourt(CED, s.court, s.start.toISOString(), s.end.toISOString(), "endurance"), (x) => x.kind === "error" ? `error/${x.message.slice(0, 30)}` : x.kind);
  if (out.kind === "ok" && r.chance(0.6)) await time("reopen-court", () => deskAs(staff).reopenCourt(CED, out.value), (x) => x.kind === "error" ? `error/${x.message.slice(0, 30)}` : x.kind === "ok" ? String(x.value) : x.kind);
}
async function deskPayment() {
  const staff = r.pick(STAFF);
  const day = (await db.sql<{ d: string }>(`select to_char((now() at time zone 'Asia/Beirut')::date + $1::int, 'YYYY-MM-DD') d`, [window.day]))[0].d;
  const m = await deskAs(staff, true).moneyDay(CED, day);
  if (m.kind !== "ok") { recs.push({ kind: "money-read", outcome: m.kind, ms: 0 }); return; }
  const owing = m.value.filter((x) => x.outstanding_cents > 0 && x.status === "confirmed");
  if (!owing.length) return;
  const row = r.pick(owing);
  const cents = Math.max(1, Math.min(row.outstanding_cents, r.chance(0.5) ? row.outstanding_cents : 100 * (1 + r.int(20))));
  const scope = `${staff}.${CED}`;
  const pend = await pendingFor(KV, scope, row.booking_id);
  const send = (b: string, c: number, me: "cash" | "card", id: string, seen: number, rev: number | null) => deskAs(staff).recordPayment(b, c, me, id, seen, rev);
  const draft = randomUUID();
  const out = pend
    ? await time("payment-recheck", () => checkPending(KV, scope, pend, send), (x) => x.kind === "refused" ? `refused/${x.code}` : x.kind)
    : await time("payment", () => recordPayment(KV, scope, { booking: row.booking_id, cents, method: "card", seen: row.outstanding_cents, rev: row.ledger_rev }, draft, send), (x) => x.kind === "refused" ? `refused/${x.code}` : x.kind);
  const id = pend ? pend.id : draft;
  truth.payments.set(id, { outcome: out.kind, booking: row.booking_id, cents });
}
async function deskVoid() {
  const staff = r.pick(STAFF);
  const e = await db.sql<{ id: string; booking_id: string }>(`select l.id::text, l.booking_id from club_ledger l where l.club_id = $1 and l.kind = 'payment' and l.recorded_by = $2
      and l.recorded_at > now() - interval '1 hour' and not exists (select 1 from club_ledger v where v.voids_id = l.id) order by random() limit 1`, [CED, staff]);
  if (!e.length) return;
  await time("void", () => deskAs(staff).voidPayment(Number(e[0].id), "endurance check", randomUUID()), (x) => x.kind === "error" ? `error/${x.message.slice(0, 30)}` : x.kind);
}

async function check(label: string) {
  checks++;
  const v = (rule: string, detail: unknown) => violations.push({ at: label, rule, detail });
  const q = (s: string, p: unknown[] = []) => db.sql(s, p);
  const o = await q(`select a.id a, b.id b from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id and a.status in ('pending','confirmed') and b.status in ('pending','confirmed') and a.period && b.period limit 5`);
  if (o.length) v("B1 overlap", o);
  const t = await q(`select client_token, count(*) n from bookings where client_token is not null group by 1 having count(*) > 1 limit 5`);
  if (t.length) v("B2 token twice", t);
  const wr = await q(`select request_id, count(*) n from staff_book_requests where club_id = $1 group by 1 having count(*) > 1 limit 5`, [CED]);
  if (wr.length) v("B2 walk-in request twice", wr);
  const tokSnap = [...truth.tokens], walkSnap = [...truth.walkins], paySnap = [...truth.payments];
  const own = await q(`select b.id, b.player_id, b.client_token from bookings b where b.client_token = any($1::uuid[])`, [tokSnap.map(([k]) => k)]);
  for (const b of own as { id: string; player_id: string; client_token: string }[]) if (new Map(tokSnap).get(b.client_token)?.player !== b.player_id) v("B3 token booking owned by another player", b);
  const wo = await q(`select b.id from staff_book_requests q join bookings b on b.id = q.booking_id where q.club_id = $1 and b.player_id is not null limit 3`, [CED]);
  if (wo.length) v("B3 walk-in with a player", wo);
  const cs = await q(`select id, status, cancelled_at from bookings where club_id = $1 and ((status = 'cancelled') <> (cancelled_at is not null)) limit 5`, [CED]);
  if (cs.length) v("B4 cancellation state", cs);
  const inside = await q(`select b.id, k.id k from bookings b join blocks k on k.court_id = b.court_id and tstzrange(k.start_at, k.end_at) && b.period and k.created_at < b.created_at
      where b.status in ('pending','confirmed') and b.club_id = $1 and b.court_id = any($2::uuid[]) limit 3`, [CED, window.courts]);
  if (inside.length) v("B5 booked inside an earlier closure", inside);
  const p1 = await q(`select l.booking_id, sum(l.amount_cents) net, round(b.price_usd * 100) price from club_ledger l join bookings b on b.id = l.booking_id
      where l.club_id = $1 and l.kind in ('payment','void') group by l.booking_id, b.price_usd having sum(l.amount_cents) < 0 or sum(l.amount_cents) > round(b.price_usd * 100) limit 5`, [CED]);
  if (p1.length) v("P1 paid below zero or above price", p1);
  const p2 = await q(`select v.id, v.voids_id, p.kind pk, p.booking_id = v.booking_id same_booking, p.amount_cents + v.amount_cents sum, (select count(*) from club_ledger x where x.voids_id = v.voids_id) n
      from club_ledger v left join club_ledger p on p.id = v.voids_id where v.kind = 'void' and v.club_id = $1
      and (p.id is null or p.kind <> 'payment' or p.booking_id <> v.booking_id or p.amount_cents + v.amount_cents <> 0 or (select count(*) from club_ledger x where x.voids_id = v.voids_id) > 1) limit 5`, [CED]);
  if (p2.length) v("P2 void not a single reversal of a payment", p2);
  const p3 = await q(`select l.id, l.method, l.session_id, s.opened_by, l.recorded_by from club_ledger l left join cash_sessions s on s.id = l.session_id
      where l.club_id = $1 and l.recorded_at > now() - interval '2 hours' and ((l.method = 'cash' and (s.id is null or s.opened_by <> l.recorded_by or l.recorded_at < s.opened_at or (s.closed_at is not null and l.recorded_at > s.closed_at)))
      or (l.method = 'card' and l.session_id is not null)) limit 5`, [CED]);
  if (p3.length) v("P3 drawer attribution", p3);
  const p4 = await q(`select request_id, count(*) n from club_ledger where request_id is not null group by 1 having count(*) > 1 limit 5`);
  if (p4.length) v("P4 ledger request twice", p4);
  // A1: what the app concluded, against the database. The workers keep running while this check reads: the outcomes are
  // SNAPSHOTTED before each read, so an operation that finishes during the read is checked next time, not now (the first
  // 30-minute contention run, 16 Dec 01:46Z, reported 7 "absent" that were operations finishing during the read — the
  // diagnostic run, seed 111, showed the "absent" walk-in present with its booking: a harness race, fixed here)
  const booked = new Set(((await q(`select client_token::text t from bookings where client_token = any($1::uuid[])`, [tokSnap.map(([k]) => k)])) as { t: string }[]).map((x) => x.t));
  for (const [tok, x] of tokSnap) {
    if (x.outcome === "reserved" && !booked.has(tok)) v("A1 reserved but absent", { tok, x, row: x.booking ? await q(`select id, status, client_token::text, profile_id, created_at, start_at, court_id from bookings where id = $1`, [x.booking]) : null });
    if ((x.outcome === "refused" || x.outcome === "price_changed") && booked.has(tok)) v("A1 refused but present", tok);
    if (x.outcome === "uncertain" && x.found && x.found !== "unreachable" && (x.found === "found") !== booked.has(tok)) v("A1 reconciliation wrong", { tok, x });
  }
  const landed = new Set(((await q(`select request_id::text r from staff_book_requests where club_id = $1 and booking_id is not null and request_id = any($2::uuid[])`, [CED, walkSnap.map(([k]) => k)])) as { r: string }[]).map((x) => x.r));
  for (const [req, x] of walkSnap) {
    if (x.outcome === "booked" && !landed.has(req)) v("A1 walk-in booked but absent", { req, x, row: await q(`select * from staff_book_requests where request_id = $1`, [req]) });
    if ((x.outcome === "refused" || x.outcome === "withdrawn") && landed.has(req)) v("A1 walk-in refused but present", req);
    if (x.outcome === "uncertain" && x.settled && x.settled !== "unknown" && (x.settled === "landed") !== landed.has(req)) v("A1 walk-in settled wrong", { req, x });
  }
  const paid = new Set(((await q(`select request_id::text r from club_ledger where request_id = any($1::uuid[]) and kind = 'payment'`, [paySnap.map(([k]) => k)])) as { r: string }[]).map((x) => x.r));
  for (const [id, x] of paySnap) {
    if (x.outcome === "recorded" && !paid.has(id)) v("A1 payment recorded but absent", id);
    if (x.outcome === "refused" && paid.has(id)) v("A1 payment refused but present", id);
  }
}

beforeAll(async () => {
  if (!TEMPLATE) return;
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  mockState.sb = supabaseLike(db, () => cut());
  // delays for the player path too (supabaseLike runs each call with its own net settings)
  const base = mockState.sb.rpc.bind(mockState.sb);
  mockState.sb.rpc = (fn: string, args: Record<string, unknown> = {}) => {
    const b = base(fn, args) as unknown as { then: (a: unknown, c: unknown) => unknown };
    const then = b.then.bind(b);
    (b as { then: unknown }).then = (ok: unknown, bad: unknown) => new Promise((res) => setTimeout(res, r.int(MODEL.delay))).then(() => then(ok, bad));
    return b as never;
  };
  await db.sql(`insert into auth.users (id, email) select unnest($1::uuid[]), 'ws2.' || generate_series(1, 120) || '@club090.test' on conflict do nothing`, [PLAYERS]);
  await db.sql(`update profiles set name = 'WS2 Player ' || right(id::text, 3), phone = '+961717' || right(id::text, 5), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = any($1::uuid[])`, [PLAYERS]);
  const courts = (await db.sql<{ id: string }>(`select id from courts where club_id = $1 and active order by sort limit 3`, [CED])).map((c) => c.id);
  window = { day: 5, courts };
  await db.sql(`update bookings set status = 'cancelled', cancelled_at = now() where club_id = $1 and status in ('pending','confirmed') and court_id = any($2::uuid[])
                 and (start_at at time zone 'Asia/Beirut')::date = (now() at time zone 'Asia/Beirut')::date + 5`, [CED, courts]);
  await db.sql(`delete from blocks where court_id = any($1::uuid[]) and (start_at at time zone 'Asia/Beirut')::date = (now() at time zone 'Asia/Beirut')::date + 5`, [courts]);
  SLOTS = await slotsFor();
});
afterAll(async () => {
  if (!TEMPLATE) return;
  await db.end(); await LocalDb.drop(SCRATCH);
});

d(`WS2 endurance round '${ROUND}' (seed ${SEED})`, () => {
  it(`runs ${DURATION_MS / 60_000} min; every invariant holds at every check`, async () => {
    const started = Date.now(); const deadline = started + DURATION_MS; let nextCheck = started + CHECK_MS; let rotations = 0;
    const one = async () => {
      const x = r.next();
      if (x < MODEL.playerShare) return playerReserve();
      if (x < MODEL.playerShare + 0.25) return deskWalkIn();
      if (ROUND === "contention") return x < 0.9 ? deskCancel() : deskPayment();
      if (x < 0.82) return deskPayment();
      if (x < 0.9) return deskCancel();
      if (x < 0.96) return deskClosure();
      return deskVoid();
    };
    const worker = async () => { while (Date.now() < deadline) { try { await one(); } catch (e) { recs.push({ kind: "harness", outcome: String((e as Error).message).slice(0, 60), ms: 0 }); } } };
    const checker = async () => {
      while (Date.now() < deadline) {
        await new Promise((res) => setTimeout(res, 5_000));
        if (Date.now() >= nextCheck) {
          nextCheck += CHECK_MS;
          await check(`t+${Math.round((Date.now() - started) / 60_000)}min`);
          // keep contention alive: when the window has filled, free it (as days go by in reality) and move on
          const free = await db.sql<{ n: number }>(`select count(*)::int n from bookings where club_id = $1 and status in ('pending','confirmed') and court_id = any($2::uuid[])
            and (start_at at time zone 'Asia/Beirut')::date = (now() at time zone 'Asia/Beirut')::date + $3::int`, [CED, window.courts, window.day]);
          if (free[0].n > SLOTS.length / 3) { window.day = window.day >= 12 ? 4 : window.day + 1; rotations++; SLOTS = await slotsFor(); }
        }
      }
    };
    await Promise.all([...Array.from({ length: MODEL.workers }, worker), checker()]);
    await check("end");
    const by: Record<string, Record<string, number>> = {}; const lat: Record<string, number[]> = {};
    for (const x of recs) { (by[x.kind] ??= {})[x.outcome] = (by[x.kind][x.outcome] ?? 0) + 1; (lat[x.kind] ??= []).push(x.ms); }
    const pct = (a: number[], p: number) => { const s = [...a].sort((u, v) => u - v); return s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0; };
    const latency = Object.fromEntries(Object.entries(lat).filter(([, a]) => a.some((m) => m > 0)).map(([k, a]) => [k, { n: a.length, p50: pct(a, 0.5), p95: pct(a, 0.95), max: Math.max(...a) }]));
    const sb = mockState.sb!;
    const out = { round: ROUND, seed: SEED, model: MODEL, durationMin: Math.round((Date.now() - started) / 6000) / 10, operations: recs.length, byKind: by, latencyMs: latency,
      playerCalls: sb.counts, checks, windowRotations: rotations, violations };
    const fs = require("node:fs") as typeof import("node:fs");
    fs.mkdirSync("/tmp/campaign/r2", { recursive: true });
    fs.writeFileSync(`/tmp/campaign/r2/WS2-${ROUND}-${SEED}.json`, JSON.stringify(out, null, 1));
    expect(violations).toEqual([]);
  });
});
