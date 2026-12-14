// Sustained mixed client workload (Paul, 14 Dec night, WS23), through the app's own server source and the player's
// booking call, against Main's REAL drafts on the LOCAL disposable API. Not a capacity test: it looks for duplicates,
// stale-state mistakes and invariant breaks under continuous concurrent use. SUSTAIN_MIN (default 30) minutes.
//   JOURNEY=sustained.mjs PORTAL=<checkout> bash mobile/e2e/club090/run.sh
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { API_URL, API_DB, asUser } from "../../../supabase/tests/api/lib.mjs";
import { serverSource } from "../../lib/desk/source.ts";
import { midnightIn, atMinute } from "../../lib/desk/format.ts";

const require = createRequire(import.meta.url);
if (!/^http:\/\/127\.0\.0\.1:\d+/.test(API_URL) || API_DB !== "courtbook_api") { console.error("refusing: not the local test API"); process.exit(2); }
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const db = new Client({ connectionString: `postgresql:///${API_DB}?host=/var/run/postgresql` }); await db.connect();
const q = async (sql, a = []) => (await db.query(sql, a)).rows;
const U = (n) => `c9000000-0000-4000-8000-00000000a00${n}`;
const CEDARS = "c9000000-0000-4000-8000-0000000c0001", TRIPOLI = "c9000000-0000-4000-8000-0000000c0002";
const MIN = Number(process.env.SUSTAIN_MIN ?? 30);
const staff = { owner: serverSource(asUser(U(1))), manager: serverSource(asUser(U(2))), reception: serverSource(asUser(U(3))) };
const playerIds = [U(6)];
for (const [i, ph] of [[1, "+96170990301"], [2, "+96170990302"], [3, "+96170990303"]]) {
  const id = `c9000000-0000-4000-8000-00000000e0c${i}`; playerIds.push(id);
  await q(`insert into auth.users (id, phone) values ($1, $2) on conflict do nothing`, [id, ph]);
  await q(`update profiles set name = 'Sustain ' || $2, rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [id, String(i)]);
}
const players = playerIds.map((id) => ({ id, db: asUser(id) }));
const [{ today }] = await q(`select (now() at time zone 'Asia/Beirut')::date::text as today`);
const addDay = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const courts = await q(`select id, club_id from courts where club_id = any($1) and active`, [[CEDARS, TRIPOLI]]);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const slotOf = () => { const d = addDay(today, 8 + Math.floor(Math.random() * 6)), h = 9 + Math.floor(Math.random() * 11); const s = atMinute(d, h * 60, "Asia/Beirut"); return { s: s.toISOString(), e: new Date(s.getTime() + 3600e3).toISOString() }; };
const stats = { ops: 0, ok: 0, refused: 0, unexpected: 0, slow: 0, byKind: {} };
const UNEXPECTED = /internal|syntax|permission denied|violates|deadlock|could not|null value/i;
const note = (kind, res, ms) => {
  stats.ops++; const k = (stats.byKind[kind] ??= { ok: 0, refused: 0, unexpected: 0 });
  const msg = res?.error?.message ?? (res?.kind === "error" ? res.message : res?.kind === "refused" ? (res.reason ?? "refused") : "");
  if (ms > 3000) stats.slow++;
  if (!msg) { stats.ok++; k.ok++; } else if (UNEXPECTED.test(msg)) { stats.unexpected++; k.unexpected++; if (k.unexpected <= 3) console.log(`UNEXPECTED ${kind}: ${String(msg).slice(0, 160)}`); } else { stats.refused++; k.refused++; }
};
const timed = async (kind, fn) => { const t = Date.now(); let r; try { r = await fn(); } catch (e) { r = { kind: "error", message: `thrown ${e.message}` }; } note(kind, r, Date.now() - t); return r; };

const ops = [
  async () => { const p = pick(players), c = pick(courts), { s, e } = slotOf(); await timed("player book", () => p.db.rpc("book_at_desk", { p_court: c.id, p_start: s, p_end: e, p_token: randomUUID() })); },
  async () => { const p = pick(players); const [b] = await q(`select id from bookings where player_id = $1 and status = 'confirmed' and start_at > now() + interval '7 days' order by random() limit 1`, [p.id]); if (b) await timed("player cancel", () => p.db.rpc("cancel_booking", { p_booking: b.id })); },
  async () => { const c = pick(courts.filter((x) => x.club_id === CEDARS)), { s, e } = slotOf(); const r = await timed("close court", () => pick([staff.reception, staff.manager, staff.owner]).closeCourt(CEDARS, c.id, s, e, "Maintenance")); if (r.kind === "ok" && Math.random() < 0.7) await timed("reopen court", () => pick([staff.reception, staff.owner]).reopenCourt(CEDARS, r.value)); },
  async () => { const c = pick(courts.filter((x) => x.club_id === CEDARS)), { s, e } = slotOf(); await timed("walk-in", () => staff.reception.walkIn({ club: CEDARS, court: c.id, start: s, end: e, name: "Sustain guest", phone: "+96170000777" }, randomUUID())); },
  async () => { const [b] = await q(`select b.id, (select outstanding_cents::int from booking_money(b.id)) o, (select count(*)::int from club_ledger l where l.booking_id = b.id) r from bookings b where b.club_id = $1 and b.status = 'confirmed' and b.start_at > now() + interval '7 days' order by random() limit 1`, [CEDARS]); if (b && b.o > 0) await timed("payment (card)", () => pick([staff.reception, staff.manager]).recordPayment(b.id, Math.min(b.o, 500), "card", randomUUID(), b.o, b.r)); },
  async () => { const s = pick([staff.manager, staff.owner]); await timed("club switch + reads", async () => { const a = await s.overview(CEDARS, today); const b = await s.overview(TRIPOLI, today); return a.kind !== "ok" ? a : b; }); },
  async () => { await timed("day read", () => staff.reception.day(CEDARS, midnightIn(addDay(today, 9), "Asia/Beirut").toISOString(), midnightIn(addDay(today, 10), "Asia/Beirut").toISOString())); },
];
const until = Date.now() + MIN * 60e3;
let rounds = 0;
while (Date.now() < until) {
  await Promise.all(Array.from({ length: 6 }, () => pick(ops)().catch((e) => note("driver", { kind: "error", message: `thrown ${e.message}` }, 0))));
  if (++rounds % 200 === 0) console.log(`... ${Math.round((until - Date.now()) / 60e3)} min left, ${stats.ops} operations`);
}
// invariants
const [{ overlapBB }] = await q(`select count(*)::int "overlapBB" from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id and a.status in ('confirmed','pending') and b.status in ('confirmed','pending') and tstzrange(a.start_at,a.end_at) && tstzrange(b.start_at,b.end_at)`);
const [{ overlapBK }] = await q(`select count(*)::int "overlapBK" from bookings a join blocks k on a.court_id = k.court_id and a.status in ('confirmed','pending') and tstzrange(a.start_at,a.end_at) && tstzrange(k.start_at,k.end_at)`);
const [{ overlapKK }] = await q(`select count(*)::int "overlapKK" from blocks a join blocks b on a.court_id = b.court_id and a.id < b.id and tstzrange(a.start_at,a.end_at) && tstzrange(b.start_at,b.end_at)`);
const [{ dupReq }] = await q(`select count(*)::int "dupReq" from (select request_id from club_ledger where request_id is not null group by request_id having count(*) > 1) x`);
const [{ wrongClub }] = await q(`select count(*)::int "wrongClub" from club_ledger l join bookings b on b.id = l.booking_id where l.club_id <> b.club_id`);
const [{ wrongCourt }] = await q(`select count(*)::int "wrongCourt" from blocks k join courts c on c.id = k.court_id where k.club_id <> c.club_id`);
const [{ overpaid }] = await q(`select count(*)::int overpaid from bookings b where b.status = 'confirmed' and (select outstanding_cents from booking_money(b.id)) < 0 and b.created_at > now() - interval '2 hours'`);
console.log(JSON.stringify({ minutes: MIN, rounds, ...stats }, null, 1));
const inv = { overlapBB, overlapBK, overlapKK, dupReq, wrongClub, wrongCourt, overpaid };
console.log("INVARIANTS", JSON.stringify(inv));
const bad = Object.values(inv).some((v) => v !== 0) || stats.unexpected > 0;
console.log(`\nSUSTAINED: ${bad ? "FAIL" : "PASS"} (${stats.ops} operations, ${stats.refused} expected refusals, ${stats.unexpected} unexpected, ${stats.slow} slower than 3 s)`);
await db.end();
process.exit(bad ? 1 : 0);
