// A realistic front-desk day, end to end through the real database functions (launch-completion audit, 1 Dec).
// One club, four courts, three players, two desk staff and a staff member of another club, on one day four days
// ahead. Every step is a call the website's staff calendar or booking pages make, under the caller's real role; the
// expected outcome is checked after each, and the day's timetable is checked as a whole at the end.
// Env: DB, PG_MODULE.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const DB = process.env.DB;
let oks = 0, fails = 0;
const rep = (name, cond, detail = "") => { if (cond) { oks++; console.log(`ok    ${name}`); } else { fails++; console.log(`FAIL  ${name}  [${detail}]`); } };
const admin = new Client({ connectionString: DB }); await admin.connect();
const q = async (sql, args = []) => (await admin.query(sql, args)).rows;
const one = async (sql, args = []) => Object.values((await q(sql, args))[0] ?? {})[0];

// ------------------------------------------------------------------ sessions
async function session(who) {
  const c = new Client({ connectionString: DB }); await c.connect();
  await c.query("begin");
  if (who === "service") { await c.query("set local role service_role"); await c.query("select set_config('request.jwt.claim.sub', '', true)"); }
  else {
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
      [who, JSON.stringify({ sub: who, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] })]);
  }
  return {
    async run(sql, args) { try { const r = await c.query(sql, args); return { ok: true, rows: r.rows }; } catch (e) { return { ok: false, err: e.message }; } },
    async end() { try { await c.query("commit"); } catch { /* aborted: rolls back */ } await c.end(); },
  };
}
/** a = [who, sql, args], b likewise. Returns [resA, resB] in the order a, b. */
// ------------------------------------------------------------------ the club and the people
const CLUB = await one("select id from clubs where slug = 'batroun'");
await q("update clubs set payment_mode = 'at_desk', cancel_cutoff_hours = 6, max_upcoming_bookings = 5, open_time = '08:00', close_time = '23:00', slot_minutes = 30, min_booking_minutes = 60, max_booking_minutes = 180 where id = $1", [CLUB]);
const U = (n) => `d0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const P1 = U(1), P2 = U(2), P3 = U(3), S1 = U(11), S2 = U(12), X = U(13);
await q("insert into auth.users (id, phone) select x, '+9617111' || lpad(n::text, 4, '0') from unnest($1::uuid[]) with ordinality t(x, n) on conflict do nothing", [[P1, P2, P3, S1, S2, X]]);
await q("update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = any($1)", [[P1, P2, P3, S1, S2, X]]);
await q("update profiles set name = n from (values ($1::uuid, 'Rami'), ($2::uuid, 'Lea'), ($3::uuid, 'Omar')) v(id, n) where profiles.id = v.id", [P1, P2, P3]);
await q("insert into club_staff (club_id, profile_id) values ($1,$2),($1,$3) on conflict do nothing", [CLUB, S1, S2]);
await q("insert into club_staff (club_id, profile_id) select id, $1 from clubs where slug = 'other' on conflict do nothing", [X]);
// 0.9.0 (club roles, 0136; numbered or drafts): a new member is a receptionist; these pre-0.9.0 desk staff get 0136's
// rule for existing members (manager), as supabase/tests/run.sh does (roles090). Closing the club is a manager's (rank 2).
if (await one("select to_regclass('public.club_access_log') is not null as v")) await q("update club_staff set role = 'manager' where profile_id = any($1)", [[S1, S2, X]]);
const court = async (name, sport) => one("insert into courts (club_id, name, sport, sort) values ($1, $2, $3, 950) returning id", [CLUB, name, sport]);
const C1 = await court("zz Day Padel 1", "padel"), C2 = await court("zz Day Padel 2", "padel"), C3 = await court("zz Day Tennis 1", "tennis"), C4 = await court("zz Day Tennis 2", "tennis");
const DAYN = 4;
// the day is fixed once: a run that crosses midnight UTC would otherwise put later steps on the next day (D13 failed
// once on CI at 00:01 UTC: the walk-in was made at 23:59 for one day, the closure checked on the next)
const DAY = await one(`select (current_date + ${DAYN})::text`);
const T = async (hhmm) => one(`select ($2::date::timestamp + $1::time) at time zone 'Asia/Beirut'`, [hhmm, DAY]);
const call = async (who, sql, args) => { const s = await session(who); const r = await s.run(sql, args); await s.end(); return r; };
const err = (r) => (r.ok ? "ok" : r.err.replace(/^.*?ERROR:\s*/, ""));
const refusedWith = (r, code) => !r.ok && new RegExp(code).test(r.err);
const deskBook = (who, c, s, e) => call(who, "select booking_id from t_book_at_desk($1::uuid,$2::timestamptz,$3::timestamptz,gen_random_uuid())", [c, s, e]);
const walkIn = (who, c, s, e, name, phone) => call(who, "select staff_book($1,$2,$3,$4,$5,$6) as id", [CLUB, c, s, e, name, phone]);
const MOVE = "select move_booking_priced($1,$2,$3,$4,null,$5,$6,$7)";

// ------------------------------------------------------------------ 1. the morning's bookings
const a = await deskBook(P1, C1, await T("09:00"), await T("10:30"));
rep("D1 Rami books Padel 1 09:00–10:30 online (pay at the club)", a.ok, err(a));
const rami = a.rows?.[0]?.booking_id;
const b = await deskBook(P2, C3, await T("10:00"), await T("11:00"));
rep("D2 Lea books Tennis 1 10:00–11:00 online", b.ok, err(b));
const lea = b.rows?.[0]?.booking_id;
const k = await walkIn(S1, C2, await T("09:00"), await T("10:00"), "Phone: Karim", "+96170123456");
rep("D3 the desk takes a phone booking for Karim on Padel 2 09:00–10:00", k.ok, err(k));
const w = await walkIn(S1, C4, await T("18:00"), await T("19:30"), "Walk-in: Joe", null);
rep("D4 a walk-in without a phone, Tennis 2 18:00–19:30", w.ok, err(w));

// ------------------------------------------------------------------ 2. overlaps and adjacency
rep("D5 the second desk cannot book Padel 1 10:00–11:00 over Rami's booking", refusedWith(await walkIn(S2, C1, await T("10:00"), await T("11:00"), "Walk-in", null), "slot_taken"));
const adj = await walkIn(S2, C1, await T("10:30"), await T("11:30"), "Walk-in: Nour", null);
rep("D6 …but can book it 10:30–11:30, straight after (end times are exclusive)", adj.ok, err(adj));
rep("D7 a player cannot take Padel 1 10:30–11:30 now", refusedWith(await deskBook(P3, C1, await T("10:30"), await T("11:30")), "slot_taken"));
rep("D8 a booking off the 30-minute grid is refused", !(await deskBook(P3, C2, await T("13:15"), await T("14:15"))).ok);
rep("D9 a booking shorter than the club's minimum is refused", refusedWith(await deskBook(P3, C2, await T("13:00"), await T("13:30")), "bad_duration"));

// ------------------------------------------------------------------ 3. blocks and closures
const blk = await call(S1, "select staff_block($1,$2,$3,$4,'Net repair') as id", [CLUB, C4, await T("14:00"), await T("16:00")]);
rep("D10 the desk blocks Tennis 2 14:00–16:00 for a net repair", blk.ok, err(blk));
rep("D11 a player cannot book into the block", !(await deskBook(P3, C4, await T("14:30"), await T("15:30"))).ok);
rep("D12 a block over an existing booking is refused (move or cancel it first)",
  refusedWith(await call(S1, "select staff_block($1,$2,$3,$4,'x')", [CLUB, C1, await T("09:30"), await T("10:00")]), "block_overlaps_booking"));
rep("D13 closing the whole club over the evening walk-in is refused",
  refusedWith(await call(S1, "select close_club($1,$2,$3,'Private event')", [CLUB, await T("18:00"), await T("23:00")]), "block_overlaps_booking"));
const close = await call(S1, "select close_club($1,$2,$3,'Private event') as n", [CLUB, await T("20:00"), await T("23:00")]);
rep("D14 closing every court 20:00–23:00 works when nothing is booked then", close.ok, err(close));
rep("D15 …and then nobody can book 21:00–22:00", !(await deskBook(P3, C1, await T("21:00"), await T("22:00"))).ok);

// ------------------------------------------------------------------ 4. moves
const seenRami = [C1, await T("09:00"), await T("10:30")];
const mv = await call(S1, MOVE, [rami, C2, await T("12:00"), await T("13:30"), ...seenRami]);
rep("D16 the desk moves Rami to Padel 2 12:00–13:30", mv.ok, err(mv));
rep("D17 the second desk, still showing Rami's old time, cannot move him again (changed elsewhere)",
  refusedWith(await call(S2, MOVE, [rami, C1, await T("16:00"), await T("17:30"), ...seenRami]), "booking_changed_elsewhere"));
const seenLea = [C3, await T("10:00"), await T("11:00")];
rep("D18 Lea cannot be moved onto Rami's new time", !(await call(S1, MOVE, [lea, C2, await T("12:30"), await T("13:30"), ...seenLea])).ok);
rep("D19 nor into the Tennis 2 block", !(await call(S1, MOVE, [lea, C4, await T("14:00"), await T("15:00"), ...seenLea])).ok);
rep("D20 nor into the evening closure", !(await call(S1, MOVE, [lea, C3, await T("21:00"), await T("22:00"), ...seenLea])).ok);

// ------------------------------------------------------------------ 5. cancellations and no-shows
// M1 (0125/0126): the desk cancels through club_cancel_booking and lists through desk_cancelled_bookings
const cc = await call(S1, "select club_cancel_booking($1, true)", [lea]);
rep("D21 the club cancels Lea's booking (court problem: club-caused)", cc.ok, err(cc));
rep("D22 cancelling it again answers not_confirmed (a retry changes nothing)", refusedWith(await call(S2, "select club_cancel_booking($1, true)", [lea]), "not_confirmed"));
const listed = await call(S1, "select id from desk_cancelled_bookings($1, $2, $3)", [CLUB, await T("00:00"), await T("23:59")]);
rep("D23 the List view's read shows the desk the cancelled booking", listed.ok && listed.rows.some((r) => r.id === lea), err(listed));
rep("D24 a booking that has not started cannot be marked a no-show", refusedWith(await call(S1, "select mark_no_show($1)", [rami]), "not_started"));

// ------------------------------------------------------------------ 6. who can do what
rep("D25 a player cannot cancel someone else's booking", !(await call(P3, "select cancel_booking($1, false)", [rami])).ok);
rep("D26 a player cannot make their own cancellation club-caused", !(await call(P1, "select cancel_booking($1, true)", [rami])).ok);
rep("D27 another club's staff cannot cancel here", !(await call(X, "select club_cancel_booking($1, true)", [rami])).ok);
rep("D27b staff cannot cancel a player's booking through the player's path (M1)", !(await call(S1, "select cancel_booking($1, false)", [rami])).ok);
rep("D28 another club's staff cannot book a walk-in here", refusedWith(await walkIn(X, C1, await T("16:00"), await T("17:00"), "x", null), "forbidden"));
rep("D29 another club's staff cannot block a court here", !(await call(X, "select staff_block($1,$2,$3,$4,'x')", [CLUB, C1, await T("16:00"), await T("17:00")])).ok);
rep("D30 a player cannot move a booking", !(await call(P1, MOVE, [rami, C1, await T("16:00"), await T("17:30"), C2, await T("12:00"), await T("13:30")])).ok);

// ------------------------------------------------------------------ 7. what the desk sees (and nobody else)
const ids = [rami, k.rows?.[0]?.id, w.rows?.[0]?.id, adj.rows?.[0]?.id];
const contacts = await call(S1, "select booking_id, name, phone from club_booking_contacts($1, $2)", [CLUB, ids]);
const byId = new Map((contacts.rows ?? []).map((r) => [r.booking_id, r]));
rep("D31 the desk sees each booking's name, and Karim's phone",
  contacts.ok && byId.get(rami)?.name === "Rami" && byId.get(k.rows?.[0]?.id)?.phone === "+96170123456" && byId.get(w.rows?.[0]?.id)?.name === "Walk-in: Joe",
  err(contacts) + " " + JSON.stringify(contacts.rows ?? []));
const xc = await call(X, "select * from club_booking_contacts($1, $2)", [CLUB, ids]);
rep("D32 another club's staff gets no names or phones", !xc.ok || xc.rows.length === 0, err(xc));
const pc = await call(P3, "select * from club_booking_contacts($1, $2)", [CLUB, ids]);
rep("D33 a player gets no names or phones", !pc.ok || pc.rows.length === 0, err(pc));
const guests = await call(S1, "select name, phone from club_recent_guests($1, 'Kar')", [CLUB]);
rep("D34 the desk finds Karim again by typing 'Kar' (recent guests)", guests.ok && guests.rows.some((g) => g.phone === "+96170123456"), err(guests));
for (const [label, sql] of [["free-now board", "select * from club_courts_free_now($1)"], ["setup checklist", "select * from club_readiness($1)"], ["usual duration", "select club_common_duration($1)"]]) {
  const r = await call(S1, sql, [CLUB]);
  rep(`D35 the desk's ${label} answers`, r.ok, err(r));
}
const raw = await call(P3, "select count(*)::int as n from bookings where club_id = $1 and player_id is distinct from $2", [CLUB, P3]);
rep("D36 a player reading the bookings table sees none of the club's other bookings", raw.ok && raw.rows[0].n === 0, err(raw));

// ------------------------------------------------------------------ 8. the day's timetable, as a whole
const tt = await q(`select c.name, to_char(b.start_at at time zone 'Asia/Beirut', 'HH24:MI') s, to_char(b.end_at at time zone 'Asia/Beirut', 'HH24:MI') e, b.source, b.status
  from bookings b join courts c on c.id = b.court_id where c.id = any($1) and b.status in ('confirmed','pending') order by c.name, b.start_at`, [[C1, C2, C3, C4]]);
const got = tt.map((r) => `${r.name.replace("zz Day ", "")} ${r.s}-${r.e} ${r.source}`).join("; ");
const want = "Padel 1 10:30-11:30 staff; Padel 2 09:00-10:00 staff; Padel 2 12:00-13:30 app; Tennis 2 18:00-19:30 staff";
rep("D37 the final timetable is exactly what the desk did", got === want, got);
const overlaps = await one(`select count(*) from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id
  and a.status in ('confirmed','pending') and b.status in ('confirmed','pending') and a.period && b.period`);
const overBlocks = await one(`select count(*) from bookings k join blocks x on x.court_id = k.court_id and x.period && k.period where k.status in ('confirmed','pending')`);
rep("D38 nowhere in the database do live bookings overlap, or sit on a block", Number(overlaps) === 0 && Number(overBlocks) === 0, `${overlaps}/${overBlocks}`);

await admin.end();
console.log(`\n${oks} ok, ${fails} failed`);
process.exit(fails ? 1 : 0);
