// WS7 (overnight 14 Dec): the PLAYER side of several clubs, run at the same time as sustained.mjs (the desk and money
// of one club) on the same scratch database, for the same wall-clock DURATION. LOCAL ONLY (SUS_DB must be club090_*).
// Workers, each its own session as PostgREST makes them: searchers (availability across clubs), bookers at Batroun and
// Tripoli (reserve_quoted), organisers (post games, decide join requests), joiners (join, leave), chatters (post and
// read game chat), the Tripoli owner (closes a court for an hour on a random day and reopens it) and calendar readers
// (desk_bookings at Cedars and Tripoli, as the managers and owners). Each call is classified:
//   ok | business refusal (SQLSTATE P0001: the function's own rule, e.g. slot_taken) | UNEXPECTED (anything else:
//   deadlock 40P01, serialization 40001, lock timeout 55P03, an untranslated constraint 23xxx, internal XX000, ...)
// At the end: no overlapping live bookings in any club; no game with more accepted players than it needs; every chat
// message written by a member of its game. Writes METRICS (JSON) with counts, refusals by code, latency p50/p95/p99.
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
const { Client } = createRequire(import.meta.url)(`${process.env.PG_MODULE}/pg`);
const DB = process.env.SUS_DB; if (!/^club090_/.test(DB ?? "")) { console.log("refusing: SUS_DB must be a club090_* scratch database"); process.exit(2); }
const DURATION = Number(process.env.DURATION ?? 120) * 1000, T0 = Date.now(), until = T0 + DURATION;
const CED = "c9000000-0000-4000-8000-0000000c0001", TRI = "c9000000-0000-4000-8000-0000000c0002";
const MAN = "c9000000-0000-4000-8000-00000000a002", OWN = "c9000000-0000-4000-8000-00000000a001";
let seed = Number(process.env.SEED ?? 7); const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const conn = async (sub) => { const c = new Client({ host: "/var/run/postgresql", database: DB, user: "postgres" }); await c.connect();
  await c.query("set lock_timeout = '10s'"); await c.query("set statement_timeout = '30s'");
  if (sub) { await c.query("set role authenticated"); await c.query("select set_config('request.jwt.claim.sub', $1, false)", [sub]); } return c; };
const admin = await conn(null);
const BAT = (await admin.query("select id from clubs where slug = 'batroun'")).rows[0].id;
const courtsOf = async (club) => (await admin.query("select id from courts where club_id = $1 and active order by sort", [club])).rows.map((r) => r.id);
const COURTS = { [BAT]: await courtsOf(BAT), [TRI]: await courtsOf(TRI) };
const players = [];
for (let i = 0; i < 40; i++) { const id = `c9000000-0000-4000-8000-0000000d${String(i).padStart(4, "0")}`;
  await admin.query("insert into auth.users (id, email) values ($1, $2) on conflict do nothing", [id, `mc${i}@example.test`]);
  await admin.query("update profiles set name = $2, rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1", [id, `Multi ${i}`]);
  players.push(id); }
for (const id of players) { const c = await conn(id); await c.query("select set_player_level('padel', 4)").catch(() => {}); await c.query("select set_player_level('tennis', 4)").catch(() => {}); await c.end(); }
await admin.query("update clubs set max_upcoming_bookings = 20 where id in ($1, $2)", [BAT, TRI]);

const M = { ops: {}, refusals: {}, unexpected: [], lat: {} };
const rec = (op, ms, r) => { const o = (M.ops[op] ??= { n: 0, ok: 0, refused: 0, unexpected: 0 }); o.n++; (M.lat[op] ??= []).push(ms);
  if (r.ok) o.ok++; else if (r.code === "P0001") { o.refused++; const k = `${op}:${r.err}`; M.refusals[k] = (M.refusals[k] ?? 0) + 1; } else { o.unexpected++; M.unexpected.push(`${op} ${r.code} ${r.err}`.slice(0, 200)); } };
const run = async (c, op, sql, args) => { const t = performance.now(); let r; try { r = { ok: true, rows: (await c.query(sql, args)).rows }; } catch (e) { r = { ok: false, code: e.code, err: e.message.slice(0, 80) }; } rec(op, performance.now() - t, r); return r; };
const day = async (d) => (await admin.query("select ((now() at time zone 'Asia/Beirut')::date + $1::int)::text d", [d])).rows[0].d;
const at = async (d, hhmm) => (await admin.query("select (((now() at time zone 'Asia/Beirut')::date + $1::int) + $2::time) at time zone 'Asia/Beirut' t", [d, hhmm])).rows[0].t;
const HH = ["09:00", "10:00", "11:00", "12:00", "14:00", "15:00", "17:00", "18:00", "19:00", "20:00"];   // on every club's grid
const games = [];

// a person, not a loop: 10–60 ms between actions (the harness's own errors are reported apart, never hidden)
async function worker(name, sub, step) { const c = await conn(sub); while (Date.now() < until) { try { await step(c); } catch (e) { M.harness = (M.harness ?? []).concat(`${name} ${e.message}`.slice(0, 160)); } await new Promise((r) => setTimeout(r, 10 + rnd() * 50)); } await c.end(); }
const searcher = (sub) => worker("search", sub, async (c) => {
  const d = await day(Math.floor(rnd() * 10)); const k = rnd();
  if (k < 0.5) await run(c, "search_day_summary", "select count(*) from club_day_summary($1::date, null, null, null, null, 20, 0, null)", [d]);
  else await run(c, "search_club_slots", "select count(*) from club_slots($1, $2::date, null)", [pick([BAT, TRI, CED]), d]); });
const booker = (sub) => worker("book", sub, async (c) => {
  const club = pick([BAT, TRI]), court = pick(COURTS[club]), d = 1 + Math.floor(rnd() * 6), s = await at(d, pick(HH)), e = new Date(new Date(s).getTime() + 60 * 60000).toISOString();
  const q = await run(c, "quote", "select booking_quote($1, $2, $3) q", [court, s, e]); if (!q.ok) return;
  const r = await run(c, "reserve", "select reserve_quoted($1, $2, $3, gen_random_uuid(), $4::jsonb) r", [court, s, e, JSON.stringify(q.rows[0].q)]);
  if (r.ok && r.rows[0].r.booking_id && rnd() < 0.7) await run(c, "cancel", "select cancel_booking($1, false)", [r.rows[0].r.booking_id]); });
const organiser = (sub) => worker("organise", sub, async (c) => {
  if (games.filter((g) => g.org === sub).length < 3 && (rnd() < 0.3 || games.length < 3)) { const d = 1 + Math.floor(rnd() * 6), s = await at(d, pick(HH)), e = new Date(new Date(s).getTime() + 90 * 60000).toISOString();
    const r = await run(c, "post_game", "select post_match($1, 'padel', $2, $3, 1, 7, 3, 'ws7', null, 'approval', gen_random_uuid()) m", [pick([BAT, TRI, CED]), s, e]);
    if (r.ok) { const id = r.rows[0].m?.match_id ?? r.rows[0].m?.id ?? r.rows[0].m; if (typeof id === "string") games.push({ id, org: sub }); } return; }
  const mine = games.filter((g) => g.org === sub); if (!mine.length) return; const g = pick(mine);
  const req = await admin.query("select profile_id from match_players where match_id = $1 and status = 'pending' limit 1", [g.id]).catch(() => ({ rows: [] }));
  if (req.rows[0]) await run(c, "decide_join", "select decide_join($1, $2, $3)", [g.id, req.rows[0].profile_id, rnd() < 0.7]); });
const joiner = (sub) => worker("join", sub, async (c) => { if (!games.length) { await new Promise((r) => setTimeout(r, 50)); return; } const g = pick(games);
  if (rnd() < 0.8) await run(c, "join_game", "select join_match($1)", [g.id]); else await run(c, "leave_game", "select leave_match($1)", [g.id]); });
// chatters write in games they belong to (organiser or accepted); 1 in 20 tries a game they are NOT in, which RLS must
// refuse (42501): counted as an expected authorization refusal, and any such row that got in fails the final check
const chatter = (sub) => worker("chat", sub, async (c) => {
  if (games.length && rnd() < 0.15) { await run(c, "join_game", "select join_match($1)", [pick(games).id]); return; }   // chatters join, never leave
  const mine = (await admin.query("select m.id from matches m where m.organizer_id = $1 or exists (select 1 from match_players p where p.match_id = m.id and p.profile_id = $1 and p.status = 'accepted')", [sub])).rows.map((r) => r.id);
  if (rnd() < 0.05 && games.length) { const other = games.find((g) => !mine.includes(g.id)); if (other) { const t = performance.now(); let r;
      try { await c.query("insert into match_messages (match_id, profile_id, body) values ($1, $2, 'ws7 intruder')", [other.id, sub]); r = { ok: true }; } catch (e) { r = e.code === "42501" ? { ok: false, code: "P0001", err: "rls_refused_non_member" } : { ok: false, code: e.code, err: e.message.slice(0, 80) }; }
      rec("chat_post_non_member", performance.now() - t, r); return; } }
  if (!mine.length) return; const g = { id: pick(mine) };
  if (rnd() < 0.5) await run(c, "chat_post", "insert into match_messages (match_id, profile_id, body) values ($1, $2, 'ws7 message')", [g.id, sub]);
  else await run(c, "chat_read", "select count(*) from match_messages_list($1, null)", [g.id]); });
const closer = worker("close", MAN, async (c) => {   // MAN is Tripoli's owner in the fixture
  const d = 2 + Math.floor(rnd() * 5), s = await at(d, pick(HH)), e = new Date(new Date(s).getTime() + 60 * 60000).toISOString(), court = pick(COURTS[TRI]);
  const r = await run(c, "court_closure", "select staff_block($1, $2, $3, $4, 'ws7 maintenance') b", [TRI, court, s, e]);
  if (r.ok) { await new Promise((x) => setTimeout(x, 200)); await run(c, "court_reopen", "delete from blocks where club_id = $1 and court_id = $2 and start_at = $3 and reason = 'ws7 maintenance'", [TRI, court, s]); } else await new Promise((x) => setTimeout(x, 100)); });
const calendar = (sub, club) => worker("calendar", sub, async (c) => { const d = Math.floor(rnd() * 7);
  await run(c, "staff_calendar", "select count(*) from desk_bookings($1, $2, $3, null)", [club, await at(d, "00:00"), await at(d + 1, "00:00")]); });

const P = players;
await Promise.all([searcher(P[0]), searcher(P[1]), searcher(P[2]), booker(P[3]), booker(P[4]), booker(P[5]), booker(P[6]), booker(P[7]),
  organiser(P[8]), organiser(P[9]), joiner(P[10]), joiner(P[11]), joiner(P[12]), joiner(P[13]), joiner(P[14]), joiner(P[15]),
  chatter(P[20]), chatter(P[21]), chatter(P[22]), chatter(P[23]), closer, calendar(MAN, TRI), calendar(MAN, CED), calendar(OWN, CED)]);

const inv = {};
inv.overlaps = Number((await admin.query(`select count(*) n from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id and a.period && b.period
  where a.status in ('confirmed','pending') and b.status in ('confirmed','pending')`)).rows[0].n);
inv.overfull_games = Number((await admin.query(`select count(*) n from matches m where (select count(*) from match_players p where p.match_id = m.id and p.status = 'accepted') > m.players_needed`)).rows[0].n);
// chatters (P20–P23) join and never leave, organisers never leave their games: a message whose author is not the
// organiser or an accepted player at the end was written by a non-member. Intruder attempts must leave no row at all.
inv.intruder_rows = Number((await admin.query("select count(*) n from match_messages where body = 'ws7 intruder'")).rows[0].n);
inv.messages_by_non_members = Number((await admin.query(`select count(*) n from match_messages x join matches m on m.id = x.match_id where x.body in ('ws7 message', 'ws7 intruder')
  and x.profile_id <> m.organizer_id and not exists (select 1 from match_players p where p.match_id = x.match_id and p.profile_id = x.profile_id and p.status = 'accepted')`)).rows[0].n);
const db = (await admin.query("select deadlocks, conflicts, xact_commit, xact_rollback, temp_files, blks_hit, blks_read from pg_stat_database where datname = current_database()")).rows[0];
inv.deadlocks_whole_database = Number(db.deadlocks);   // both workloads, from the server's own counter
const dbstats = { ...db, cache_hit_ratio: Number((Number(db.blks_hit) / Math.max(1, Number(db.blks_hit) + Number(db.blks_read))).toFixed(4)), max_connections: Number((await admin.query("show max_connections")).rows[0].max_connections) };
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? Number(s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1)) : null; };
const lat = Object.fromEntries(Object.entries(M.lat).map(([k, v]) => [k, { p50: pct(v, 0.5), p95: pct(v, 0.95), p99: pct(v, 0.99), max: pct(v, 1) }]));
const tot = Object.values(M.ops).reduce((a, o) => ({ n: a.n + o.n, ok: a.ok + o.ok, refused: a.refused + o.refused, unexpected: a.unexpected + o.unexpected }), { n: 0, ok: 0, refused: 0, unexpected: 0 });
const secs = (Date.now() - T0) / 1000;
const out = { harness_errors: (M.harness ?? []).slice(0, 20), seconds: Math.round(secs), totals: tot, throughput_per_s: Number((tot.n / secs).toFixed(1)), ops: M.ops, refusals: M.refusals, unexpected: M.unexpected.slice(0, 40), latency_ms: lat, invariants: inv, games: games.length, database: dbstats };
if (process.env.METRICS) writeFileSync(process.env.METRICS, JSON.stringify(out, null, 1));
console.log(JSON.stringify({ seconds: out.seconds, totals: tot, throughput_per_s: out.throughput_per_s, invariants: inv, unexpected: out.unexpected.slice(0, 5) }));
await admin.end();
process.exit(tot.unexpected || inv.intruder_rows || inv.deadlocks_whole_database || inv.overlaps || inv.overfull_games || inv.messages_by_non_members ? 1 : 0);
