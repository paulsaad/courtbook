// A player joins a game while the club cancels the game's court booking (A17 manual test of 2 Dec, automated).
// Two committed sessions on a scratch copy of the local test database:
//   ab   join_match runs first inside an open transaction; the club's cancel_booking starts while it is uncommitted;
//   ba   cancel_booking runs first inside an open transaction; join_match starts while it is uncommitted;
//   sim  both sent at the same instant (6 times).
// Required after every run:
//   I1 the booking is cancelled (the club's cancellation always succeeds);
//   I2 the game lost its court: no booking link, court_lost_at set, closed with reason no_court;
//   I3 the joiner is EITHER in the game and told exactly once that the court was cancelled, OR refused (match_closed),
//      not in the game and told nothing — never in a court-less game without being told;
//   I4 the organiser is told exactly once; the accepted player already in the game is told exactly once;
//   I5 an unrelated booking on the same court is still confirmed, and its player is told nothing about this game;
//   I6 afterwards, joining is refused server-side (paused: match_closed), whatever the UI shows.
// Env: DB (connection string of the scratch database), PG_MODULE (folder holding node_modules/pg).
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const DB = process.env.DB;
let oks = 0, fails = 0;
const rep = (name, cond, detail = "") => { if (cond) { oks++; console.log(`ok    ${name}`); } else { fails++; console.log(`FAIL  ${name}  [${detail}]`); } };
const admin = new Client({ connectionString: DB }); await admin.connect();
const q = async (sql, args = []) => (await admin.query(sql, args)).rows;
const one = async (sql, args = []) => Object.values((await q(sql, args))[0] ?? {})[0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CLUB = await one("select id from clubs where slug = 'batroun'");
await q("update clubs set payment_mode = 'at_desk' where id = $1", [CLUB]);
const U = (n) => `9c000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let pn = 0;
async function person() {
  const id = U(++pn);
  await q("insert into auth.users (id, phone) values ($1, $2) on conflict do nothing", [id, `+9617095${String(pn).padStart(4, "0")}`]);
  await q("update profiles set name = $2, rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1", [id, `zz race ${pn}`]);
  return id;
}
const STAFF = await person();
await q("insert into club_staff (club_id, profile_id) values ($1, $2)", [CLUB, STAFF]);
const COURT = await one("insert into courts (club_id, name, sport, sort) values ($1, 'zz-gamerace', 'padel', 951) returning id", [CLUB]);
const at = async (days, hhmm) => one(`select ((current_date + ${days})::timestamp + $1::time) at time zone 'Asia/Beirut'`, [hhmm]);

async function session(who) {
  const c = new Client({ connectionString: DB }); await c.connect();
  await c.query("begin");
  await c.query("set local role authenticated");
  await c.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
    [who, JSON.stringify({ sub: who, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] })]);
  return {
    async run(sql, args) { try { const r = await c.query(sql, args); return { ok: true, rows: r.rows }; } catch (e) { return { ok: false, err: e.message }; } },
    async end() { try { await c.query("commit"); } catch { /* aborted: rolls back */ } await c.end(); },
  };
}
async function race(mode, a, b) {
  if (mode === "sim") {
    const [sa, sb] = await Promise.all([session(a[0]), session(b[0])]);
    const done = (s, x) => s.run(x[1], x[2]).then(async (r) => { await s.end(); return r; });
    return Promise.all([done(sa, a), done(sb, b)]);
  }
  const [first, second] = mode === "ab" ? [a, b] : [b, a];
  const s1 = await session(first[0]), s2 = await session(second[0]);
  const r1 = await s1.run(first[1], first[2]);
  const p2 = s2.run(second[1], second[2]);
  await sleep(300);
  await s1.end();
  const r2 = await p2;
  await s2.end();
  return mode === "ab" ? [r1, r2] : [r2, r1];
}
const short = (r) => (r.ok ? "ok" : r.err.replace(/^.*?ERROR:\s*/, "").slice(0, 60));
const told = (pid, m) => one("select count(*)::int from notifications where profile_id = $1 and match_id = $2 and kind = 'booking_unlinked'", [pid, m]);

let day = 2;
const modes = ["ab", "ba", "sim", "sim", "sim", "sim", "sim", "sim"];
const seen = { joined: 0, refused: 0 };
for (const [i, mode] of modes.entries()) {
  day++;
  const O = await person(), A = await person(), J = await person(), X = await person();
  const S = await at(day, "18:00"), E = await at(day, "19:30"), S2 = await at(day, "20:00"), E2 = await at(day, "21:00");
  const B = await one(`insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, created_by, price_usd)
                       values ($1, $2, $3, $4, $5, 'confirmed', 'app', $3, 30) returning id`, [CLUB, COURT, O, S, E]);
  const BX = await one(`insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, created_by, price_usd)
                        values ($1, $2, $3, $4, $5, 'confirmed', 'app', $3, 30) returning id`, [CLUB, COURT, X, S2, E2]);
  const M = await one(`insert into matches (club_id, sport, organizer_id, start_at, end_at, players_needed, status, join_mode, booking_id)
                       values ($1, 'padel', $2, $3, $4, 3, 'open', 'open', $5) returning id`, [CLUB, O, S, E, B]);
  await q("insert into match_players (match_id, profile_id, status) values ($1, $2, 'accepted')", [M, A]);
  const [rj, rc] = await race(mode, [J, "select join_match($1) as r", [M]], [STAFF, "select cancel_booking($1, true)", [B]]);
  const tag = `${mode}#${i + 1}`;
  const b = await one("select status::text from bookings where id = $1", [B]);
  const g = await q("select booking_id, court_lost_at is not null as lost, status::text, closed_reason from matches where id = $1", [M]);
  const row = await one("select coalesce((select status from match_players where match_id = $1 and profile_id = $2), 'none')", [M, J]);
  const tJ = await told(J, M), tO = await told(O, M), tA = await told(A, M), tX = await told(X, M);
  rep(`I1 ${tag} the club's cancellation succeeds`, rc.ok && b === "cancelled", `${short(rc)} ${b}`);
  rep(`I2 ${tag} the game lost its court (closed, no_court, unlinked)`, g[0].booking_id === null && g[0].lost && g[0].status === "closed" && g[0].closed_reason === "no_court", JSON.stringify(g[0]));
  const joined = rj.ok && ["accepted", "pending"].includes(row);
  const refused = !rj.ok && /match_closed/.test(rj.err) && row === "none";
  if (joined) seen.joined++; if (refused) seen.refused++;
  rep(`I3 ${tag} joiner: in and told once (${joined}), or refused and untouched (${refused})`, (joined && tJ === 1) || (refused && tJ === 0), `join ${short(rj)}, row ${row}, told ${tJ}`);
  rep(`I4 ${tag} organiser and the accepted player each told exactly once`, tO === 1 && tA === 1, `organiser ${tO}, accepted ${tA}`);
  rep(`I5 ${tag} the unrelated booking is untouched and its player told nothing`,
    (await one("select status::text from bookings where id = $1", [BX])) === "confirmed" && tX === 0, `told ${tX}`);
  const s = await session(X); const again = await s.run("select join_match($1)", [M]); await s.end();
  rep(`I6 ${tag} afterwards joining is refused by the server (match_closed)`, !again.ok && /match_closed/.test(again.err), short(again));
}
console.log(`(orders seen: the join first and told ${seen.joined}, the join refused ${seen.refused})`);
rep("both orders occurred at least once (the race was really exercised)", seen.joined > 0 && seen.refused > 0, JSON.stringify(seen));
await admin.end();
console.log(fails === 0 ? `RESULT: PASS (${oks} checks)` : `RESULT: FAIL (${fails} of ${oks + fails})`);
process.exit(fails === 0 ? 0 : 1);
