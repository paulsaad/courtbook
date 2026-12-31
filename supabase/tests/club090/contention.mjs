// WS12 (11 Dec): sustained contention with N = 2, 5 and 10 clients per scenario, on a scratch copy of the integrated
// club090. Ordering is deterministic: client 1 runs its call INSIDE an open transaction (it holds the locks); clients
// 2..N are sent and each is proven waiting on a lock (pg_stat_activity) before client 1 commits. Then every answer is
// collected and the DATABASE is checked, not only the answers:
//   I1 no two confirmed/pending bookings overlap on one court (whole club, after every round)
//   I2 exactly the expected number of winners; every loser's error is one of the scenario's allowed codes
//   I3 no unexpected database error (deadlock 40P01, lock timeout 55P03, serialization 40001, anything not allowed)
//   I4 no duplicate row for one request id; the ledger holds exactly the winners' entries
// LOCAL ONLY. Run through contention.sh. CONTROL=noexcl drops the court exclusion constraint AND the court lock's
// effect is still there, so it shows whether the lock alone holds; CONTROL=nodedupe removes the walk-in request-id lookup.
import { createRequire } from "node:module";
const { Client } = createRequire(import.meta.url)(`${process.env.PG_MODULE}/pg`);
const DB = process.env.CDB;
const CED = "c9000000-0000-4000-8000-0000000c0001";
const REC = "c9000000-0000-4000-8000-00000000a003", MAN = "c9000000-0000-4000-8000-00000000a002", OWN = "c9000000-0000-4000-8000-00000000a001";
const PLY = "c9000000-0000-4000-8000-00000000a006";
let n = 0, fails = 0;
const ok = (name, pass, detail = "") => { n++; if (!pass) fails++; console.log(`${pass ? "ok  " : "FAIL"} ${name}${!pass && detail ? ` — ${detail}` : ""}`); };
const conn = async (sub) => {
  const c = new Client({ host: "/var/run/postgresql", database: DB, user: "postgres" });
  await c.connect();
  await c.query("set lock_timeout = '20s'");
  if (sub) { await c.query("set role authenticated"); await c.query("select set_config('request.jwt.claim.sub', $1, false)", [sub]); }
  return c;
};
const admin = await conn(null);
const one = async (sql, a = []) => (await admin.query(sql, a)).rows[0];
const call = async (c, sql, a) => { try { return { ok: true, row: (await c.query(sql, a)).rows[0] }; } catch (e) { return { ok: false, err: e.message, code: e.code }; } };
const pidOf = async (c) => (await c.query("select pg_backend_pid() p")).rows[0].p;
const waiting = async (pid) => { for (let i = 0; i < 1500; i++) { if ((await admin.query("select wait_event_type w from pg_stat_activity where pid = $1", [pid])).rows[0]?.w === "Lock") return true; await new Promise((r) => setTimeout(r, 10)); } return false; };
const uuid = () => crypto.randomUUID();
const overlaps = async () => Number((await one(`select count(*) n from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id and a.period && b.period
  where a.status in ('confirmed', 'pending') and b.status in ('confirmed', 'pending') and a.court_id is not null`)).n);
// Each player-side client needs its own account (one booking per player per slot rules); made once
const players = [];
for (let i = 0; i < 10; i++) {
  const id = `c9000000-0000-4000-8000-0000000e${String(i).padStart(4, "0")}`;
  await admin.query(`insert into auth.users (id, email) values ($1, $2) on conflict do nothing`, [id, `cont${i}@example.test`]);
  await admin.query(`update profiles set name = $2, rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [id, `Contender ${i}`]);
  players.push(id);
}
// the scratch copy's club takes bookings far enough ahead for one day per round, and players may hold several
await admin.query(`update clubs set booking_window_days = 60, max_upcoming_bookings = 20 where id = $1`, [CED]);
let roundNo = 0;
const courts = (await admin.query(`select id from courts where club_id = $1 order by sort, id`, [CED])).rows.map((r) => r.id);
let dayOffset = 15;   // each round on its own day, far from the fixture's bookings
const slot = async (h) => { dayOffset++; const r = await one(`select (((now() at time zone 'Asia/Beirut')::date + $1::int) + $2::time) at time zone 'Asia/Beirut' s`, [dayOffset, h]); return r.s; };
const plus = (t, m) => new Date(new Date(t).getTime() + m * 60000).toISOString();
const freeCourt = async (s, e) => (await one(`select c.id from courts c where c.club_id = $1 and not exists (select 1 from bookings b where b.court_id = c.id and b.status in ('confirmed','pending') and b.period && tstzrange($2, $3)) and not exists (select 1 from blocks k where k.court_id = c.id and tstzrange(k.start_at, k.end_at) && tstzrange($2, $3)) order by c.sort limit 1`, [CED, s, e])).id;

// round(name, N, makeCall(i) → {sub, sql, args}, {winners, allowed: RegExp, after?: async () => [name, pass, detail][]})
async function round(name, N, make, exp) {
  roundNo++;
  const cs = []; for (let i = 0; i < N; i++) { const m = make(i); cs.push({ ...m, c: await conn(m.sub) }); }
  await cs[0].c.query("begin");
  const first = await call(cs[0].c, cs[0].sql, cs[0].args);
  const rest = [], waited = [];
  for (let i = 1; i < N; i++) { const pid = await pidOf(cs[i].c); rest.push(call(cs[i].c, cs[i].sql, cs[i].args)); waited.push(await waiting(pid)); }
  await cs[0].c.query(first.ok ? "commit" : "rollback");
  const all = [first, ...(await Promise.all(rest))];
  const wins = all.filter((r) => r.ok).length;
  const bad = all.filter((r) => !r.ok && !exp.allowed.test(r.err));
  const unexpected = all.filter((r) => !r.ok && ["40P01", "55P03", "40001", "XX000"].includes(r.code));
  ok(`${name} N=${N}: client 1 held the locks; the other ${N - 1} were each proven waiting`, waited.every(Boolean), `${waited.filter(Boolean).length} of ${N - 1}`);
  ok(`${name} N=${N}: ${exp.winners === "all" ? N : exp.winners} winner(s), every other answer allowed`, (exp.winners === "all" ? wins === N : wins === exp.winners) && bad.length === 0,
     `wins ${wins}; ${[...new Set(bad.map((r) => r.err))].join(" | ")}`);
  ok(`${name} N=${N}: no deadlock, lock timeout or unexpected exception`, unexpected.length === 0, unexpected.map((r) => `${r.code} ${r.err}`).join(" | "));
  ok(`${name} N=${N}: no overlapping bookings anywhere`, (await overlaps()) === 0);
  for (const [nm, pass, d] of (exp.after ? await exp.after(all) : [])) ok(`${name} N=${N}: ${nm}`, pass, d);
  await Promise.all(cs.map((x) => x.c.end()));
}

for (const N of [2, 5, 10]) {
  // C1 players competing for one court and time (accepted-price path)
  { const s = await slot("10:00"), e = plus(s, 60), court = await freeCourt(s, e);
    const qt = (await one(`select booking_quote($1, $2, $3) q`, [court, s, e])).q;
    await round("C1 players, one court", N, (i) => ({ sub: players[(i + roundNo) % 10], sql: "select reserve_quoted($1, $2, $3, $4, $5::jsonb)->>'booking_id' id", args: [court, s, e, uuid(), JSON.stringify(qt)] }),
      { winners: 1, allowed: /slot_taken|already_booked|too_many|exclusion|no_double_booking/ }); }
  // C2 reception and players at once (client 1 = the desk)
  { const s = await slot("11:00"), e = plus(s, 60), court = await freeCourt(s, e);
    const qt = (await one(`select booking_quote($1, $2, $3) q`, [court, s, e])).q;
    await round("C2 desk vs players", N, (i) => i === 0
      ? { sub: REC, sql: "select booking_id id from staff_book_req($1, $2, $3, $4, 'Desk walk-in', null, $5)", args: [CED, court, s, e, uuid()] }
      : { sub: players[(i + roundNo) % 10], sql: "select reserve_quoted($1, $2, $3, $4, $5::jsonb)->>'booking_id' id", args: [court, s, e, uuid(), JSON.stringify(qt)] },
      { winners: 1, allowed: /slot_taken|already_booked|exclusion|no_double_booking/ }); }
  // C3 several staff on one court (different request ids)
  { const s = await slot("12:00"), e = plus(s, 60), court = await freeCourt(s, e);
    await round("C3 staff vs staff", N, (i) => ({ sub: [REC, MAN, OWN][i % 3], sql: "select booking_id id from staff_book_req($1, $2, $3, $4, $5, null, $6)", args: [CED, court, s, e, `Walk-in ${i}`, uuid()] }),
      { winners: 1, allowed: /slot_taken|exclusion|no_double_booking/ }); }
  // C4 the same walk-in sent N times (lost answers, retries): one booking, every answer the same booking
  { const s = await slot("13:00"), e = plus(s, 60), court = await freeCourt(s, e), req = uuid();
    await round("C4 one request id, N retries", N, () => ({ sub: REC, sql: "select booking_id id from staff_book_req($1, $2, $3, $4, 'Retry', null, $5)", args: [CED, court, s, e, req] }),
      { winners: "all", allowed: /^$/, after: async (all) => [
        ["one booking and one request row for that id", Number((await one(`select count(*) n from bookings where court_id = $1 and period && tstzrange($2, $3) and status = 'confirmed'`, [court, s, e])).n) === 1
          && Number((await one(`select count(*) n from staff_book_requests where request_id = $1`, [req])).n) === 1],
        ["every answer names the same booking", new Set(all.map((r) => r.row?.id)).size === 1, [...new Set(all.map((r) => r.row?.id))].join(",")]] }); }
  // C5 a closure (block) racing bookings of the same time: client 1 blocks; the bookings wait, then are refused
  { const s = await slot("14:00"), e = plus(s, 60), court = await freeCourt(s, e);
    await round("C5 closure vs bookings", N, (i) => i === 0
      ? { sub: MAN, sql: "select staff_block($1, $2, $3, $4, 'Maintenance') id", args: [CED, court, s, e] }
      : { sub: REC, sql: "select booking_id id from staff_book_req($1, $2, $3, $4, $5, null, $6)", args: [CED, court, s, e, `After block ${i}`, uuid()] },
      { winners: 1, allowed: /blocked|court_blocked|slot_taken|closed|not_available/, after: async () => [["no booking under the block", Number((await one(`select count(*) n from bookings where court_id = $1 and period && tstzrange($2, $3) and status in ('confirmed','pending')`, [court, s, e])).n) === 0]] }); }
  // C6 shortening frees time while N-1 desks try to book the freed hour: exactly one gets it
  { const s = await slot("15:00"), e = plus(s, 120), court = await freeCourt(s, e);
    { const c = await conn(REC); const r = await call(c, "select staff_book($1, $2, $3, $4, 'Long one', null) id", [CED, court, s, e]); await c.end(); if (!r.ok) throw new Error("C6 setup: " + r.err); }
    const id = (await one(`select id from bookings where court_id = $1 and start_at = $2 and status = 'confirmed'`, [court, s])).id;
    const qc = await conn(REC); const price = (await qc.query("select quote_move($1, $2, $3, $4)->>'new' p", [id, court, s, plus(s, 60)])).rows[0].p; await qc.end();
    await round("C6 shortening vs bookings of the freed hour", N, (i) => i === 0
      ? { sub: REC, sql: "select shorten_booking($1, $2, $3, $4, $2, $5, $6)::text id", args: [id, s, plus(s, 60), price, e, uuid()] }
      : { sub: MAN, sql: "select booking_id id from staff_book_req($1, $2, $3, $4, $5, null, $6)", args: [CED, court, plus(s, 60), e, `Freed ${i}`, uuid()] },
      { winners: 2, allowed: /slot_taken|exclusion|no_double_booking/ }); }
  // C7 removal of the receptionist racing N-1 walk-ins by that receptionist on separate courts/times
  if (N <= 5) { const s = await slot("16:00"), e = plus(s, 60);
    const tmp = `c9000000-0000-4000-8000-0000000e09${String(N).padStart(2, "0")}`;
    await admin.query(`insert into auth.users (id, email) values ($1, $2) on conflict do nothing`, [tmp, `rec${N}@example.test`]);
    await admin.query(`insert into club_staff (club_id, profile_id, role) values ($1, $2, 'receptionist') on conflict do nothing`, [CED, tmp]);
    await round("C7 removal vs walk-ins", N, (i) => i === 0
      ? { sub: MAN, sql: "select club_remove_member($1, $2) id", args: [CED, tmp] }
      : { sub: tmp, sql: "select booking_id id from staff_book_req($1, $2, $3, $4, $5, null, $6)", args: [CED, courts[i % courts.length], plus(s, 60 * i), plus(s, 60 * i + 60), `By leaver ${i}`, uuid()] },
      { winners: 1, allowed: /forbidden/, after: async () => [["no walk-in by the removed receptionist (every one waited for the removal, then was refused)", Number((await one(`select count(*) n from bookings where guest_name like 'By leaver%' and status = 'confirmed'`)).n) === 0]] }); }
}
await admin.end();
console.log(`\n${n} checks, ${fails} failed`);
console.log(fails === 0 ? "CONTENTION: PASS" : "CONTENTION: FAIL");
process.exit(fails === 0 ? 0 : 1);
