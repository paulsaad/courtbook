// Games and the club's court cancellation, under real concurrency (A17 manual test of 2 Dec, automated; review of #184).
// Two committed sessions on a scratch copy of the local test database. Orders:
//   ab   the first call runs inside an open transaction; the second starts while it is uncommitted;
//   ba   the same, the other way round;
//   sim  both sent at the same instant (6 times per scenario).
// Scenarios and what must hold after EVERY run:
//   J  a player joins an OPEN game (direct join) while the club cancels its court booking
//      J1 the cancellation succeeds; J2 the game lost its court (closed, no_court, unlinked);
//      J3 ab: the join wins, the joiner is ACCEPTED and told once; ba: the join is refused (match_closed) and the joiner
//         is not in the game and told nothing; sim: exactly one of the two, never "in the game and not told";
//      J4 the organiser and the player already accepted are each told exactly once; J5 an unrelated booking on the same
//         court is untouched and its player told nothing (beyond 0123's confirmation of their own booking); J6 afterwards joining is refused by the server.
//   A  the organiser ACCEPTS a pending request (decide_join) while the club cancels the court
//      A1 ab: accepted, then told once; ba: refused (match_closed), still pending, told once; never accepted in a game
//         that lost its court without being told; A2 the request is never declined or removed by the race.
//   L  the organiser LINKS a replacement booking (resolve_court) while the club cancels that replacement
//      L1 the game is never linked to a cancelled booking; L2 ab: linked, then lost again (players told court_resolved
//         once and booking_unlinked once more); ba: refused (booking_not_found), the game stays without a court and
//         nobody is told anything new; L3 the replacement booking ends cancelled either way.
//   C  the club cancels the same booking twice at once
//      C1 exactly one call succeeds, the other is refused (not_confirmed); C2 each player is told exactly once.
// Global: G1 no duplicate notification (same person, game, kind and text), except one more "court lost" after each
//         "court resolved" (a second loss is news); G2 club staff are never told;
// CONTROL=join    join_match without its row lock on the game: J3 must fail.
// CONTROL=resolve resolve_court without its row lock on the replacement booking: L1 must fail.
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
const MODES = ["ab", "ba", "sim", "sim", "sim", "sim", "sim", "sim"];
const book = async (player, S, E) => one(`insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, created_by, price_usd)
                                         values ($1, $2, $3, $4, $5, 'confirmed', 'app', $3, 30) returning id`, [CLUB, COURT, player, S, E]);
const game = async (O, S, E, B, mode = "open") => one(`insert into matches (club_id, sport, organizer_id, start_at, end_at, players_needed, status, join_mode, booking_id)
                                                       values ($1, 'padel', $2, $3, $4, 3, 'open', $6, $5) returning id`, [CLUB, O, S, E, B, mode]);
const count = (pid, m, kind) => one("select count(*)::int from notifications where profile_id = $1 and match_id = $2 and kind = $3", [pid, m, kind]);
const status = (m, p) => one("select coalesce((select status::text from match_players where match_id = $1 and profile_id = $2), 'none')", [m, p]);
const games = [];
const cancelAsStaff = (B) => [STAFF, "select club_cancel_booking($1, true)", [B]];

// J — joining while the club cancels
for (const [i, mode] of MODES.entries()) {
  day++;
  const O = await person(), A = await person(), J = await person(), X = await person();
  const S = await at(day, "18:00"), E = await at(day, "19:30");
  const B = await book(O, S, E), BX = await book(X, await at(day, "20:00"), await at(day, "21:00"));
  const M = await game(O, S, E, B); games.push(M);
  await q("insert into match_players (match_id, profile_id, status) values ($1, $2, 'accepted')", [M, A]);
  const [rj, rc] = await race(mode, [J, "select join_match($1) as r", [M]], cancelAsStaff(B));
  const tag = `J ${mode}#${i + 1}`;
  const g = (await q("select booking_id, court_lost_at is not null as lost, status::text, closed_reason from matches where id = $1", [M]))[0];
  const row = await status(M, J), tJ = await count(J, M, "booking_unlinked");
  rep(`J1 ${tag} the club's cancellation succeeds`, rc.ok && (await one("select status::text from bookings where id = $1", [B])) === "cancelled", short(rc));
  rep(`J2 ${tag} the game lost its court (closed, no_court, unlinked)`, g.booking_id === null && g.lost && g.status === "closed" && g.closed_reason === "no_court", JSON.stringify(g));
  const joined = rj.ok && rj.rows[0].r === "accepted" && row === "accepted" && tJ === 1;   // open game: direct join is ACCEPTED
  const refused = !rj.ok && /match_closed/.test(rj.err) && row === "none" && tJ === 0;
  rep(`J3 ${tag} ${mode === "ab" ? "join first: accepted and told once" : mode === "ba" ? "cancel first: join refused, untouched" : "one of: accepted and told once / refused and untouched"}`,
    mode === "ab" ? joined : mode === "ba" ? refused : (joined || refused), `join ${short(rj)}, row ${row}, told ${tJ}`);
  rep(`J4 ${tag} the organiser and the accepted player each told exactly once`, (await count(O, M, "booking_unlinked")) === 1 && (await count(A, M, "booking_unlinked")) === 1);
  rep(`J5 ${tag} the unrelated booking is untouched and its player told nothing`,
    (await one("select status::text from bookings where id = $1", [BX])) === "confirmed" && (await one("select count(*)::int from notifications where profile_id = $1 and kind <> 'booking_confirmed'", [X])) === 0);   // 0123: their own booking's confirmation only
  const s = await session(X); const again = await s.run("select join_match($1)", [M]); await s.end();
  rep(`J6 ${tag} afterwards joining is refused by the server (match_closed)`, !again.ok && /match_closed/.test(again.err), short(again));
}

// A — the organiser accepts a pending request while the club cancels
for (const [i, mode] of MODES.entries()) {
  day++;
  const O = await person(), P = await person();
  const S = await at(day, "18:00"), E = await at(day, "19:30");
  const B = await book(O, S, E);
  const M = await game(O, S, E, B, "approval"); games.push(M);
  await q("insert into match_players (match_id, profile_id, status) values ($1, $2, 'pending')", [M, P]);
  const [ra, rc] = await race(mode, [O, "select decide_join($1, $2, true)", [M, P]], cancelAsStaff(B));
  const tag = `A ${mode}#${i + 1}`;
  const row = await status(M, P), tP = await count(P, M, "booking_unlinked");
  const accepted = ra.ok && row === "accepted" && tP === 1 && (await count(P, M, "join_accepted")) === 1;
  const refused = !ra.ok && /match_closed/.test(ra.err) && row === "pending" && tP === 1 && (await count(P, M, "join_accepted")) === 0;
  rep(`A0 ${tag} the club's cancellation succeeds`, rc.ok, short(rc));
  rep(`A1 ${tag} ${mode === "ab" ? "accept first: accepted, then told once" : mode === "ba" ? "cancel first: accept refused, still pending, told once" : "one of the two"}`,
    mode === "ab" ? accepted : mode === "ba" ? refused : (accepted || refused), `accept ${short(ra)}, row ${row}, told ${tP}`);
  rep(`A2 ${tag} the request is never declined or removed by the race`, ["accepted", "pending"].includes(row), row);
}

// L — the organiser links a replacement booking while the club cancels that replacement
for (const [i, mode] of MODES.entries()) {
  day++;
  const O = await person(), A = await person();
  const S = await at(day, "18:00"), E = await at(day, "19:30");
  const B = await book(O, S, E), B2 = await book(O, await at(day, "20:00"), await at(day, "21:30"));
  const M = await game(O, S, E, B); games.push(M);
  await q("insert into match_players (match_id, profile_id, status) values ($1, $2, 'accepted')", [M, A]);
  const pre = await session(STAFF); const lost = await pre.run("select club_cancel_booking($1, true)", [B]); await pre.end();   // the court was lost earlier
  const [rl, rc] = await race(mode, [O, "select resolve_court($1, $2)", [M, B2]], cancelAsStaff(B2));
  const tag = `L ${mode}#${i + 1}`;
  const g = (await q(`select m.booking_id, m.court_lost_at is not null as lost, m.status::text, m.closed_reason, b.status::text as linked_status
                      from matches m left join bookings b on b.id = m.booking_id where m.id = $1`, [M]))[0];
  rep(`L0 ${tag} setup: the first court was lost`, lost.ok, short(lost));
  rep(`L1 ${tag} the game is never linked to a cancelled booking`, g.booking_id === null || g.linked_status === "confirmed", JSON.stringify(g));
  const resolved = await count(A, M, "court_resolved"), unlinked = await count(A, M, "booking_unlinked");
  const linkedThenLost = rl.ok && g.booking_id === null && g.lost && g.closed_reason === "no_court" && resolved === 1 && unlinked === 2;
  const refusedLink = !rl.ok && /booking_not_found/.test(rl.err) && g.booking_id === null && g.lost && g.closed_reason === "no_court" && resolved === 0 && unlinked === 1;
  rep(`L2 ${tag} ${mode === "ab" ? "link first: linked, then lost again, told each time" : mode === "ba" ? "cancel first: link refused, nobody told anything new" : "one of the two"}`,
    mode === "ab" ? linkedThenLost : mode === "ba" ? refusedLink : (linkedThenLost || refusedLink), `link ${short(rl)}, ${JSON.stringify(g)}, resolved ${resolved}, unlinked ${unlinked}`);
  rep(`L3 ${tag} the club's cancellation of the replacement succeeds`, rc.ok && (await one("select status::text from bookings where id = $1", [B2])) === "cancelled", short(rc));
}

// C — the club cancels the same booking twice at once
for (const [i, mode] of MODES.entries()) {
  day++;
  const O = await person(), A = await person();
  const S = await at(day, "18:00"), E = await at(day, "19:30");
  const B = await book(O, S, E);
  const M = await game(O, S, E, B); games.push(M);
  await q("insert into match_players (match_id, profile_id, status) values ($1, $2, 'accepted')", [M, A]);
  const [r1, r2] = await race(mode, cancelAsStaff(B), cancelAsStaff(B));
  const tag = `C ${mode}#${i + 1}`;
  const oks = [r1, r2].filter((r) => r.ok).length, refusals = [r1, r2].filter((r) => !r.ok && /not_confirmed/.test(r.err)).length;
  rep(`C1 ${tag} exactly one cancellation succeeds, the other is refused (not_confirmed)`, oks === 1 && refusals === 1, `${short(r1)} / ${short(r2)}`);
  rep(`C2 ${tag} the organiser and the player are each told exactly once`, (await count(O, M, "booking_unlinked")) === 1 && (await count(A, M, "booking_unlinked")) === 1);
}

// a person may be told a court was lost once per loss: the first, plus one after each time the court was resolved (the
// players are told court_resolved; the organiser, who resolved it, is not)
const dupes = await one(`select count(*)::int from (
    select n.profile_id, n.match_id, n.kind, n.body, count(*) c,
           (select coalesce(max(c), 0) from (select count(*) c from notifications r where r.match_id = n.match_id and r.kind = 'court_resolved' group by r.profile_id) x) resolved
    from notifications n where n.match_id = any($1::uuid[]) group by 1, 2, 3, 4) d
  where c > case when kind = 'booking_unlinked' then 1 + resolved else 1 end`, [games]);
rep("G1 no duplicate notification (same person, game, kind and text) in any scenario; a court lost again after a link is told again, once", dupes === 0, `${dupes} duplicated`);
rep("G2 club staff are never told about these games", (await one("select count(*)::int from notifications where profile_id = $1", [STAFF])) === 0);
await admin.end();
console.log(fails === 0 ? `RESULT: PASS (${oks} checks)` : `RESULT: FAIL (${fails} of ${oks + fails})`);
process.exit(fails === 0 ? 0 : 1);
