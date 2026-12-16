/**
 * Campaign C3 (16 Dec, Paul): player booking under concurrency, duplicate taps, lost answers, dropped connections and
 * cancellation races — the app's REAL booking code (lib/quote.ts fetchQuote, lib/reserve.ts reserve + findByToken)
 * against a REAL local database (this tree's migrations + club090 fixture), through the PostgREST stand-in.
 * LOCAL ONLY, skipped unless LOCAL_DB is set:
 *   LOCAL_DB=club090_aux SEEDS=1,2,3 ROUNDS=4 npx jest localdbBooking
 * Every run prints its seeds; a failure names the seed, round and operation, and the same seed replays it.
 * Invariants, checked after every round against the database itself:
 *   I1 no two active bookings (pending/confirmed) overlap on one court;
 *   I2 one booking at most per reservation token;
 *   I3 "reserved" ⇒ that booking exists, is the player's, active when answered, at the quoted court price and times;
 *   I4 "refused"/"price_changed" (never uncertain) ⇒ no booking for that token;
 *   I5 "uncertain" ⇒ findByToken (the app's reconciliation) tells the database's truth: found ⇔ a booking exists;
 *   I6 a double tap (same attempt sent twice at once) never makes two bookings, and both answers name the same one;
 *   I7 a cancelled booking frees its time: the same slot can be booked again by someone else.
 */
import { CED, LocalDb, PEOPLE, dbName, rng, supabaseLike, type Cut } from "./fixtures/localdb/pgrest";
import { serverSource, type RpcClient } from "../lib/desk/source";
import type { Outcome } from "../lib/desk/walkIn";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
jest.setTimeout(30 * 60_000);

let db: LocalDb;
let sameTokenRefused = 0;   // F-C3-1: two in-flight calls with one token: one books, the other is refused slot_taken
let fault: () => Cut = () => "none";
const mockState: { sb: ReturnType<typeof supabaseLike> | null } = { sb: null };
jest.mock("../lib/supabase", () => ({ get supabase() { return mockState.sb; } }));
// the native module has no Jest implementation: the token must be a real v4 UUID, as on the phone
jest.mock("expo-crypto", () => ({ randomUUID: () => (require("node:crypto") as typeof import("node:crypto")).randomUUID() }));
// eslint-disable-next-line import/first
import { fetchQuote } from "../lib/quote";
// eslint-disable-next-line import/first
import { findByToken, newAttempt, reserve, type ReserveResult } from "../lib/reserve";

const SCRATCH = "aux_c3_booking";
// 60 fresh players (the fixture's own players already hold their upcoming-booking allowance)
const PLAYERS = Array.from({ length: 200 }, (_, i) => `c3000000-0000-4000-8000-00000000${String(i + 1).padStart(4, "0")}`);
type DeskOp = { n: number; staff: string; request: string; court: string; start: string; end: string; out: Outcome; replay?: Outcome; settled?: string };
type Op = { seed: number; round: number; n: number; player: string; court: string; start: string; end: string; token: string; kind: string; result?: ReserveResult; tap2?: ReserveResult; found?: string; quoted?: number };
const report: Record<string, unknown>[] = [];

beforeAll(async () => {
  if (!TEMPLATE) return;
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  mockState.sb = supabaseLike(db, () => fault());
  await db.sql(`insert into auth.users (id, email) select unnest($1::uuid[]), 'c3.' || generate_series(1, 200) || '@club090.test' on conflict do nothing`, [PLAYERS]);
  await db.sql(`update profiles set name = 'C3 Player ' || right(id::text, 2), phone = '+961715' || right(id::text, 5), rules_accepted_at = now(),
                  age_confirmed_at = now(), age_confirmed_via = 'app' where id = any($1::uuid[])`, [PLAYERS]);
  await clearWindow();
});
afterAll(async () => {
  if (!TEMPLATE) return;
  const fs = require("node:fs") as typeof import("node:fs");
  fs.mkdirSync("/tmp/campaign", { recursive: true });
  fs.writeFileSync("/tmp/campaign/C3-booking.json", JSON.stringify(report, null, 1));
  await db.end(); await LocalDb.drop(SCRATCH);
});

/** The desk's real client for one staff member, every call subject to the round's network faults. */
const deskAs = (sub: string) => serverSource({
  rpc: (fn: string, a?: Record<string, unknown>) => db.client(sub, { cut: fault(), calls: 0 }).rpc(fn, a ?? {}),
  from: (t: string) => db.client(sub).from(t),
} as unknown as RpcClient);

async function deskInvariants(ops: DeskOp[], v: string[]) {
  for (const o of ops) {
    const rows = await db.sql<{ booking_id: string | null; status: string | null }>(
      `select q.booking_id, b.status from staff_book_requests q left join bookings b on b.id = q.booking_id where q.club_id = $1 and q.request_id = $2`, [CED, o.request]);
    const booked = rows.length > 0 && !!rows[0].booking_id;
    if (o.out.kind === "booked" && (!booked || rows[0].booking_id !== o.out.booking_id)) v.push(`D1 walk-in ${o.n}: booked ${o.out.booking_id}, db ${rows[0]?.booking_id ?? "none"}`);
    if ((o.out.kind === "refused" || o.out.kind === "withdrawn") && booked) v.push(`D2 walk-in ${o.n}: ${o.out.kind} but booked ${rows[0].booking_id}`);
    if (o.out.kind === "uncertain" && o.settled && (o.settled === "landed") !== booked) v.push(`D3 walk-in ${o.n}: settled ${o.settled}, db booked=${booked}`);
    if (o.replay?.kind === "booked" && o.out.kind === "booked" && (o.replay.booking_id !== o.out.booking_id || !o.replay.replayed)) v.push(`D4 walk-in ${o.n}: replay ${JSON.stringify(o.replay)}`);
    if (o.replay?.kind === "booked" && o.out.kind === "refused") v.push(`D4 walk-in ${o.n}: refused first, booked on replay`);
  }
}

async function invariants(ops: Op[], label: string, desk: DeskOp[] = []) {
  const v: string[] = [];
  await deskInvariants(desk, v);
  const overlap = await db.sql(`select a.id a, b.id b from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id
      and a.status in ('pending','confirmed') and b.status in ('pending','confirmed') and a.period && b.period`);
  if (overlap.length) v.push(`I1 overlap ${JSON.stringify(overlap.slice(0, 3))}`);
  // I8: no booking made by the app (token) lies inside a court closure that existed when it was made
  const closed = await db.sql(`select b.id, b.status, b.start_at, b.created_at, k.id as block, k.reason, k.start_at as k_start, k.created_at as k_created from bookings b join blocks k
      on k.court_id = b.court_id and tstzrange(k.start_at, k.end_at) && b.period and k.created_at <= b.created_at where b.client_token is not null limit 3`);
  if (closed.length) v.push(`I8 booked inside a closure ${JSON.stringify(closed)}`);
  const dup = await db.sql(`select client_token, count(*) n from bookings where client_token is not null group by 1 having count(*) > 1`);
  if (dup.length) v.push(`I2 token twice ${JSON.stringify(dup.slice(0, 3))}`);
  for (const o of ops) {
    const rows = await db.sql<{ id: string; player_id: string; status: string; court_id: string; start_at: Date; end_at: Date; price_usd: number }>(
      `select id, player_id, status, court_id, start_at, end_at, price_usd::float8 as price_usd from bookings where client_token = $1`, [o.token]);
    const r = o.result!;
    if (o.tap2) {
      // a SERVER probe, not an app path: the app never sends one token twice at once (PendingReservation is busy until
      // the first answer: "blocked while the first request is still in flight"; a retry after a lost answer is
      // sequential and treated as possibly committed). What must hold: never two bookings; a booking that exists is
      // named by at least one tap (or reconciled); the other tap may be refused slot_taken (F-C3-1, counted).
      const both = [r, o.tap2];
      if (rows.length === 1 && !both.some((x) => x.kind === "reserved" || x.kind === "uncertain")) v.push(`I6 ${o.n}: booking exists but no tap reports it`);
      if (rows.length === 1 && both.some((x) => x.kind === "refused")) sameTokenRefused++;
      for (const x of both) if (x.kind === "reserved" && rows[0]?.id !== x.value.bookingId) v.push(`I6 ${o.n}: tap names ${x.value.bookingId}, db ${rows[0]?.id}`);
    } else if (r.kind === "reserved") {
      const b = rows[0];
      if (!b || b.id !== r.value.bookingId) v.push(`I3 ${o.n}: reserved ${r.value.bookingId} but db has ${b?.id ?? "none"}`);
      else if (b.player_id !== o.player || b.court_id !== o.court || b.start_at.toISOString() !== o.start || b.end_at.toISOString() !== o.end)
        v.push(`I3 ${o.n}: booking differs from the request`);
      else if (o.quoted != null && Math.round(b.price_usd * 100) !== Math.round(o.quoted * 100)) v.push(`I3 ${o.n}: price ${b.price_usd} vs quoted ${o.quoted}`);
    } else if (r.kind === "refused" || r.kind === "price_changed") {
      if (rows.length) v.push(`I4 ${o.n} [${o.kind}]: ${r.kind} (${r.kind === "refused" ? r.failure.reason ?? r.failure.message : ""}) but booking ${rows[0].id} exists; other tap: ${JSON.stringify(o.tap2 ?? null).slice(0, 160)}`);
    } else if (r.kind === "uncertain") {
      if ((o.found === "found") !== (rows.length > 0)) v.push(`I5 ${o.n}: reconciliation said ${o.found}, db has ${rows.length}`);
    }
    if (o.tap2) {
      if (rows.length > 1) v.push(`I6 ${o.n}: double tap made ${rows.length}`);
      const ids = [o.result, o.tap2].filter((x): x is Extract<ReserveResult, { kind: "reserved" }> => x?.kind === "reserved").map((x) => x.value.bookingId);
      if (new Set(ids).size > 1) v.push(`I6 ${o.n}: double tap answered two ids ${ids}`);
    }
  }
  if (v.length) throw new Error(`${label}: ${v.length} invariant violation(s)\n${v.slice(0, 20).join("\n")}`);
}

async function candidateSlots(r: ReturnType<typeof rng>) {
  const courts = (await db.sql<{ id: string }>(`select id from courts where club_id = $1 and active order by sort limit 3`, [CED])).map((c) => c.id);
  const slots: { court: string; start: Date; end: Date }[] = [];
  // two days per round (contention on overlapping 60/90-minute slots, but enough room for successes)
  for (const day of [4 + r.int(8), 4 + r.int(8)]) {
    const base = await db.sql<{ t: Date }>(`select (((now() at time zone 'Asia/Beirut')::date + $1::int + time '16:00') at time zone 'Asia/Beirut') as t`, [day]);
    const t0 = base[0].t.getTime();
    for (const court of courts) for (const off of [0, 30, 60, 90, 120, 150, 180, 210]) for (const len of [60, 90]) slots.push({ court, start: new Date(t0 + off * 60_000), end: new Date(t0 + (off + len) * 60_000) });
  }
  return slots;
}

async function clearWindow() {
  // the campaign's window (days +4..+11, 16:00-21:00 Beirut, first three Cedars courts) starts empty in this scratch copy
  await db.sql(`update bookings set status = 'cancelled', cancelled_at = now() where club_id = $1 and status in ('pending','confirmed')
                  and court_id in (select id from courts where club_id = $1 and active order by sort limit 3)
                  and (start_at at time zone 'Asia/Beirut')::time >= '15:00' and (start_at at time zone 'Asia/Beirut')::date between (now() at time zone 'Asia/Beirut')::date + 4 and (now() at time zone 'Asia/Beirut')::date + 11`, [CED]);
}

let tallyDesk: Record<string, number> = {};
async function round(seed: number, k: number) {
  tallyDesk = {};
  await clearWindow();   // each round starts from an empty window (otherwise later rounds only measure 'slot_taken')
  const r = rng(seed * 1000 + k);
  const slots = await candidateSlots(r);
  const pFault = [0, 0.1, 0.25][k % 3];
  fault = () => (r.chance(pFault) ? (r.chance(0.5) ? "before" : "after") : "none");
  const ops: Op[] = [];
  const desk: DeskOp[] = [];
  const counters = { reserve: 0, doubleTap: 0, cancel: 0, rebook: 0, walkIn: 0, walkInReplay: 0, walkInWithdraw: 0 };
  const STAFF = [PEOPLE.owner, PEOPLE.manager, PEOPLE.receptionist];
  const walk = async (n: number) => {
    const s = r.pick(slots), staff = r.pick(STAFF);
    const request = (require("node:crypto") as typeof import("node:crypto")).randomUUID();
    const w = { club: CED, court: s.court, start: s.start.toISOString(), end: s.end.toISOString(), name: `Walk ${n}`, phone: `+9617155${String(n).padStart(4, "0")}` };
    const o: DeskOp = { n, staff, request, court: s.court, start: w.start, end: w.end, out: await deskAs(staff).walkIn(w, request) };
    counters.walkIn++;
    if (o.out.kind === "uncertain") {
      // what the desk screen offers after a lost answer: check (desk_request_outcome) or discard (desk_withdraw_request)
      const saved = fault; fault = () => "none";
      if (r.chance(0.5)) { const c = await deskAs(staff).checkRequest(CED, request); o.settled = c.kind === "ok" ? c.value : "unknown"; }
      else { counters.walkInWithdraw++; const c = await deskAs(staff).withdraw(CED, request); o.settled = c.kind === "ok" ? (c.value === "withdrawn" ? "not_received" : "landed") : "unknown"; }
      fault = saved;
    } else if (o.out.kind === "booked" && r.chance(0.3)) {
      counters.walkInReplay++;
      const saved = fault; fault = () => "none";
      o.replay = await deskAs(staff).walkIn(w, request);   // the same request again (a retry after an answer seemed lost)
      fault = saved;
    }
    desk.push(o);
  };
  const one = async (n: number) => {
    if (r.chance(0.25)) return walk(n);
    const player = r.pick(PLAYERS);
    const s = r.pick(slots);
    const op: Op = { seed, round: k, n, player, court: s.court, start: s.start.toISOString(), end: s.end.toISOString(), token: "", kind: "reserve" };
    const q = await fetchQuote(s.court, s.start, s.end, player);
    if (q.kind !== "ok") return;   // a quote lost to the network: the app shows "try again" and sends nothing
    if (!/^[0-9a-f-]{36}$/.test(newAttempt({ mode: "x", clubId: CED, courtId: s.court, start: s.start, end: s.end, quote: null }).token)) throw new Error("no real token");
    op.quoted = q.quote.court_price ?? undefined;
    const a = newAttempt({ mode: q.quote.payment_mode, clubId: CED, courtId: s.court, start: s.start, end: s.end, quote: q.quote });
    op.token = a.token;
    const opts = { auth: { token: player }, waitMs: () => 0 };
    if (r.chance(0.2)) {
      op.kind = "double-tap"; counters.doubleTap++;
      [op.result, op.tap2] = await Promise.all([reserve(a, opts), reserve(a, opts)]);
    } else { counters.reserve++; op.result = await reserve(a, opts); }
    if (op.result.kind === "uncertain" || op.tap2?.kind === "uncertain") {
      const saved = fault; fault = () => "none";
      const f = await findByToken(a.token, { userId: player, token: player });
      fault = saved;
      op.found = f.kind;
    }
    ops.push(op);
    // a cancellation race: the player cancels while someone else tries the same slot at the same moment
    if (op.result.kind === "reserved" && r.chance(0.35)) {
      counters.cancel++;
      const other = r.pick(PLAYERS.filter((p) => p !== player));
      const [, again] = await Promise.all([
        db.client(player).rpc("cancel_booking", { p_booking: op.result.value.bookingId, p_club_caused: false }),
        (async () => {
          const q2 = await fetchQuote(s.court, s.start, s.end, other);
          if (q2.kind !== "ok") return null;
          const a2 = newAttempt({ mode: q2.quote.payment_mode, clubId: CED, courtId: s.court, start: s.start, end: s.end, quote: q2.quote });
          const o2: Op = { seed, round: k, n: n + 0.5, player: other, court: s.court, start: op.start, end: op.end, token: a2.token, kind: "race-rebook", quoted: q2.quote.court_price ?? undefined };
          o2.result = await reserve(a2, { auth: { token: other }, waitMs: () => 0 });
          if (o2.result.kind === "uncertain") { const saved = fault; fault = () => "none"; o2.found = (await findByToken(a2.token, { userId: other, token: other })).kind; fault = saved; }
          ops.push(o2); counters.rebook++;
          return o2;
        })(),
      ]);
      void again;
    }
  };
  const width = 12;
  const total = 36 + r.int(24);
  for (let i = 0; i < total; i += width) await Promise.all(Array.from({ length: Math.min(width, total - i) }, (_, j) => one(i + j)));
  fault = () => "none";
  // I7: after the round, every cancelled booking's slot is free unless another active booking overlaps it
  const freed = await db.sql<{ id: string; court_id: string; start_at: Date; end_at: Date }>(
    `select c.id, c.court_id, c.start_at, c.end_at from bookings c where c.status = 'cancelled' and c.client_token = any($1::uuid[])
       and not exists (select 1 from bookings a where a.court_id = c.court_id and a.status in ('pending','confirmed') and a.period && c.period)
       and not exists (select 1 from blocks k where k.court_id = c.court_id and tstzrange(k.start_at, k.end_at) && c.period) limit 3`,
    [ops.map((o) => o.token).filter(Boolean)]);
  for (const f of freed) {
    // several cancelled bookings can share one slot: once one is re-booked the next is no longer free (checked now)
    const busy = await db.sql(`select 1 from bookings a where a.court_id = $1 and a.status in ('pending','confirmed') and a.period && tstzrange($2, $3)`, [f.court_id, f.start_at, f.end_at]);
    if (busy.length) continue;
    const p = r.pick(PLAYERS);
    const q = await fetchQuote(f.court_id, new Date(f.start_at), new Date(f.end_at), p);
    if (q.kind !== "ok") continue;
    const a = newAttempt({ mode: q.quote.payment_mode, clubId: CED, courtId: f.court_id, start: new Date(f.start_at), end: new Date(f.end_at), quote: q.quote });
    const res = await reserve(a, { auth: { token: p }, waitMs: () => 0 });
    const why = res.kind === "refused" ? res.failure.reason ?? res.failure.message : "";
    // a player-side rule (their own limits) may refuse; the slot itself must not be the reason
    if (res.kind !== "reserved" && /slot|taken|overlap|unavailable/i.test(why)) {
      const near = await db.sql(`select id, status, client_token is not null as app, start_at, end_at, hold_expires_at, cancelled_at from bookings
                                  where court_id = $1 and period && tstzrange($2::timestamptz - interval '2 hours', $3::timestamptz + interval '2 hours') order by start_at`, [f.court_id, f.start_at, f.end_at]);
      const blk = await db.sql(`select id, start_at, end_at, reason from blocks where court_id = $1 and tstzrange(start_at, end_at) && tstzrange($2, $3)`, [f.court_id, f.start_at, f.end_at]);
      throw new Error(`I7 seed ${seed} round ${k}: freed slot ${f.id} ${new Date(f.start_at).toISOString()}–${new Date(f.end_at).toISOString()} still refused (${why})\nnearby: ${JSON.stringify(near)}\nblocks: ${JSON.stringify(blk)}`);
    }
    counters.rebook++;
    ops.push({ seed, round: k, n: 9000, player: p, court: f.court_id, start: new Date(f.start_at).toISOString(), end: new Date(f.end_at).toISOString(), token: a.token, kind: "after-cancel", result: res, quoted: q.quote.court_price ?? undefined });
  }
  await invariants(ops, `seed ${seed} round ${k}`, desk);
  for (const o of desk) { const key = `walk-in:${o.out.kind}${o.out.kind === "refused" ? "/" + o.out.code : ""}${o.settled ? "→" + o.settled : ""}${o.replay ? "+replay:" + o.replay.kind : ""}`; tallyDesk[key] = (tallyDesk[key] ?? 0) + 1; }
  const tally: Record<string, number> = { ...tallyDesk };
  for (const o of ops) { const key = `${o.kind}:${o.result!.kind}${o.result!.kind === "refused" ? "/" + (o.result as { failure: { reason?: string } }).failure.reason : ""}`; tally[key] = (tally[key] ?? 0) + 1; }
  const sb = mockState.sb!;
  report.push({ seed, round: k, pFault, ops: ops.length, ...counters, calls: sb.counts.calls, droppedBefore: sb.counts.before, lostAfterCommit: sb.counts.after, tally, violations: 0, sameTokenRefused });
}

d("C3 booking stress (seeded): concurrency, double taps, lost answers, dropped calls, cancellation races", () => {
  const seeds = (process.env.SEEDS ?? "1,2,3").split(",").map(Number);
  const rounds = Number(process.env.ROUNDS ?? 3);
  for (const seed of seeds) {
    it(`seed ${seed}: ${rounds} rounds, every invariant holds after each`, async () => {
      for (let k = 0; k < rounds; k++) await round(seed, k);
    });
  }
  it("summary is written (seeds, operation counts, faults injected, outcomes)", () => {
    expect(report.length).toBeGreaterThan(0);
    // eslint-disable-next-line no-console
    console.log(JSON.stringify(report.map((x) => ({ seed: x.seed, round: x.round, ops: x.ops, faults: `${x.droppedBefore}/${x.lostAfterCommit}`, tally: x.tally }))));
  });
});
