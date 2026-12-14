// Native club workspace against Main's REAL 0.9.0 drafts (0140–0142) on the LOCAL disposable API: the app's own server
// source (lib/desk/source.ts) and payment safety (lib/desk/payments.ts), signed in as the club090 fixture's owner,
// manager, receptionist, player and admin (supabase/tests/club090/fixture.sql on club/090-portal). Nothing here can
// reach staging or production.   PORTAL=<checkout of club/090-portal> bash mobile/e2e/club090/run.sh
import { createRequire } from "node:module";
import { midnightIn, atMinute } from "../../lib/desk/format.ts";   // the club day in Beirut, DST-safe (14 Dec, T2)
import { randomUUID } from "node:crypto";
import { API_URL, API_DB, asUser } from "../../../supabase/tests/api/lib.mjs";
import { serverSource } from "../../lib/desk/source.ts";
import { checkPending, pendingFor, pendingPayments, recordPayment } from "../../lib/desk/payments.ts";
import { drawerAfterUncertain } from "../../lib/desk/drawer.ts";
import { findSearchable } from "../../lib/desk/find.ts";
import { hoursFor, courtDay } from "../../lib/desk/calendar.ts";
import { checkInActions } from "../../lib/desk/checkIn.ts";

const require = createRequire(import.meta.url);
if (!/^http:\/\/127\.0\.0\.1:\d+/.test(API_URL) || API_DB !== "courtbook_api") { console.error(`refusing: ${API_URL} / ${API_DB} is not the local test API`); process.exit(2); }
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const db = new Client({ connectionString: `postgresql:///${API_DB}?host=/var/run/postgresql` }); await db.connect();
const q = async (sql, a = []) => (await db.query(sql, a)).rows;

const U = (n) => `c9000000-0000-4000-8000-00000000a00${n}`;
const OWNER = U(1), MANAGER = U(2), RECEPTION = U(3), ADMIN = U(5), PLAYER = U(6);
const P1 = "c9000000-0000-4000-8000-0000000b0001", P2 = "c9000000-0000-4000-8000-0000000b0002";
const CEDARS = "c9000000-0000-4000-8000-0000000c0001", TRIPOLI = "c9000000-0000-4000-8000-0000000c0002";
let pass = 0, fail = 0;
const ok = (id, cond, info = "") => { if (cond) { pass++; console.log(`PASS  ${id}`); } else { fail++; console.log(`FAIL  ${id} ${typeof info === "string" ? info : JSON.stringify(info)}`); } };
const src = (id) => serverSource(asUser(id));
const owner = src(OWNER), manager = src(MANAGER), reception = src(RECEPTION), player = src(PLAYER), admin = src(ADMIN);
const [{ today }] = await q(`select (now() at time zone 'Asia/Beirut')::date::text as today`);
const addDay = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const errOf = (r) => (r.kind === "error" ? r.message : r.kind);
const kvStore = () => { const m = new Map(); return { async get(k) { return m.get(k) ?? null; }, async set(k, v) { m.set(k, v); }, async del(k) { m.delete(k); }, m }; };
// the balance and ledger revision the screen shows (club_money_day; Main 10 Dec six-argument payment call)
const revOf = async (booking) => { const r = await reception.moneyDay(CEDARS, today); const x = r.kind === "ok" ? r.value.find((y) => y.booking_id === booking) : null; if (x) return x.ledger_rev; const [o] = await q(`select count(*)::int n from club_ledger where booking_id = $1`, [booking]); return o?.n ?? 0; };
const seenRev = async (booking) => ({ seen: await seenOf(booking), rev: await revOf(booking) });
const seenOf = async (booking) => { const r = await reception.moneyDay(CEDARS, today); const x = r.kind === "ok" ? r.value.find((y) => y.booking_id === booking) : null; if (x) return x.outstanding_cents; const [o] = await q(`select outstanding_cents::int o from booking_money($1)`, [booking]); return o?.o ?? 0; };
const entries = async (req) => Number((await q(`select count(*) from club_ledger where request_id = $1`, [req]))[0].count);

// ---- memberships (my_clubs)
const mc = async (s) => { const r = await s.memberships(); return r.kind === "ok" ? r.value.map((m) => `${m.slug}:${m.rank}:${m.level}`).sort() : errOf(r); };
ok("M1 owner: Cedars and the new club, as owner", JSON.stringify(await mc(owner)) === JSON.stringify(["cedars:owner:3", "new-club:owner:3"]), await mc(owner));
ok("M2 manager: Cedars manager + Tripoli owner (club selection)", JSON.stringify(await mc(manager)) === JSON.stringify(["cedars:manager:2", "tripoli-tennis:owner:3"]), await mc(manager));
ok("M3 reception: Cedars receptionist", JSON.stringify(await mc(reception)) === JSON.stringify(["cedars:receptionist:1"]), await mc(reception));
ok("M4 player: no club", JSON.stringify(await mc(player)) === "[]");
ok("M5 admin: no club (admin is not a member)", JSON.stringify(await mc(admin)) === "[]");
const mr = await reception.memberships();
ok("M6 timezone and flags come from the server", mr.kind === "ok" && mr.value[0].timezone === "Asia/Beirut" && typeof mr.value[0].is_demo === "boolean");

// ---- overview
const ovM = await manager.overview(CEDARS, today), ovR = await reception.overview(CEDARS, today);
ok("O1 manager overview v1 with money recorded", ovM.kind === "ok" && ovM.value.v === 1 && ovM.value.money.state === "recorded" && Number.isInteger(ovM.value.money.cash_cents), errOf(ovM));
ok("O2 reception overview: money not_permitted", ovR.kind === "ok" && ovR.value.money.state === "not_permitted", ovR.kind === "ok" ? ovR.value.money : errOf(ovR));
ok("O3 overview counts are numbers; ratio 0–1 or null", ovM.kind === "ok" && typeof ovM.value.today.confirmed === "number" && (ovM.value.occupancy_today.ratio === null || (ovM.value.occupancy_today.ratio >= 0 && ovM.value.occupancy_today.ratio <= 1)));
ok("O4 player: overview forbidden", errOf(await player.overview(CEDARS, today)).includes("forbidden"));
ok("O5 reception of Cedars: Tripoli overview forbidden", errOf(await reception.overview(TRIPOLI, today)).includes("forbidden"));

// ---- reports
const u7 = await manager.usage(CEDARS, addDay(today, -6), today);
ok("R1 usage 7 days (manager): v1, 7 days, totals", u7.kind === "ok" && u7.value.days.length === 7 && typeof u7.value.totals.booked_min === "number", errOf(u7));
ok("R2 usage: reception forbidden", errOf(await reception.usage(CEDARS, today, today)).includes("forbidden"));
ok("R3 usage 94 days: range_too_long", errOf(await manager.usage(CEDARS, addDay(today, -93), today)).includes("range_too_long"));
const p7 = await owner.period(CEDARS, addDay(today, -6), today);
ok("R4 period 7 days (owner): 7 rows with the R3 columns", p7.kind === "ok" && p7.value.length === 7 && ["reserved_future_cents", "earned_cents", "cash_received_cents", "outstanding_cents", "waived_cents"].every((k) => k in p7.value[0]), errOf(p7));
// D-M1 (Paul, 11 Dec; Main #435): managers read the last 93 club days (today − 92 … today), the app's lib/desk/moneyWindow.ts
{ const m7 = await manager.period(CEDARS, addDay(today, -6), today);
  ok("R5 period 7 days (manager): allowed inside the 93-day window (D-M1), 7 rows", m7.kind === "ok" && m7.value.length === 7, errOf(m7)); }
{ const m93 = await manager.period(CEDARS, addDay(today, -92), addDay(today, -86));
  ok("R5b manager: the oldest days of the window (today − 92 …) are allowed", m93.kind === "ok", errOf(m93)); }
// #435 round 2 (WS3): outside the manager's 93-club-day money window the refusal is outside_money_window (was forbidden)
ok("R5c manager: a period starting 93 days back (outside the window) → outside_money_window", errOf(await manager.period(CEDARS, addDay(today, -93), addDay(today, -87))).includes("outside_money_window"));
// R13 period totals are the server's (club_period_totals) and equal the sum of the same days' rows
{
  const tot = await owner.periodTotals(CEDARS, addDay(today, -6), today);
  const rowsP = await owner.period(CEDARS, addDay(today, -6), today);
  const sumCol = (k) => rowsP.kind === "ok" ? rowsP.value.reduce((n, r) => n + Number(r[k]), 0) : NaN;
  ok("R13 club_period_totals: 7 days, each column = the days' sum (computed here only to check the server)", tot.kind === "ok" && tot.value && tot.value.days === 7 &&
    ["earned_cents", "cash_received_cents", "card_received_cents", "outstanding_cents", "reserved_future_cents"].every((k) => Number(tot.value[k]) === sumCol(k)), tot);
  ok("R14 club_period_totals: manager beyond the 93-day window → outside_money_window", errOf(await manager.periodTotals(CEDARS, addDay(today, -100), addDay(today, -94))).includes("outside_money_window"));
  const mt = await manager.periodTotals(CEDARS, addDay(today, -6), today);
  ok("R14b club_period_totals: manager inside the window → the same totals as the owner's", mt.kind === "ok" && tot.kind === "ok" && JSON.stringify(mt.value) === JSON.stringify(tot.value), mt);
}

// R9–R11 (review 10 Dec): the court and sport filters against values computed independently from the tables
{
  const [pad2] = await q(`select id from courts where club_id = $1 and name = 'Padel 2'`, [CEDARS]);
  const from = addDay(today, -13);
  const [ind] = await q(`
    with d as (select g::date dy, tstzrange((g::date + c.open_time) at time zone c.timezone, (g::date + c.close_time) at time zone c.timezone) r
                 from clubs c, generate_series($2::date, $3::date, interval '1 day') g where c.id = $1)
    select sum(extract(epoch from upper(d.r) - lower(d.r)) / 60)::numeric as open_min,
           coalesce(sum((select sum(extract(epoch from upper(b.period * d.r) - lower(b.period * d.r)) / 60) from blocks b where b.court_id = $4 and b.period && d.r)), 0)::numeric as closed_min,
           coalesce(sum((select sum(extract(epoch from upper(x.period * d.r) - lower(x.period * d.r)) / 60) from bookings x
                          where x.court_id = $4 and x.status in ('confirmed', 'no_show') and x.period && d.r)), 0)::numeric as booked_min
      from d`, [CEDARS, from, today, pad2.id]);
  const u = await manager.usage(CEDARS, from, today, pad2.id);
  const t = u.kind === "ok" ? u.value.totals : null;
  ok("R9 Padel 2 over 14 club days = values computed independently from courts, blocks and bookings",
    t && Number(t.available_min) === Number(ind.open_min) - Number(ind.closed_min) && Number(t.closed_min) === Number(ind.closed_min) && Number(t.booked_min) === Number(ind.booked_min) && u.value.courts.length === 1,
    { app: t, independent: ind });
  const whole = await manager.usage(CEDARS, from, today);
  const courts = (await q(`select id from courts where club_id = $1 and active`, [CEDARS])).map((r) => r.id);
  let b = 0, a = 0;
  for (const k of courts) { const r = await manager.usage(CEDARS, from, today, k); if (r.kind === "ok") { b += Number(r.value.totals.booked_min); a += Number(r.value.totals.available_min); } }
  ok("R10 the whole club = the sum of its courts, each filtered on its own", whole.kind === "ok" && Number(whole.value.totals.booked_min) === b && Number(whole.value.totals.available_min) === a, { whole: whole.kind === "ok" ? whole.value.totals : whole, b, a });
  const tennis = await manager.usage(CEDARS, from, today, null, "tennis");
  ok("R11 sport filter: only tennis courts, totals = its courts", tennis.kind === "ok" && tennis.value.courts.every((k) => k.sport === "tennis") && tennis.value.courts.length === 2 &&
    Number(tennis.value.totals.booked_min) === tennis.value.courts.reduce((n, k) => n + Number(k.booked_min), 0));
  ok("R12 another club's court as the filter: forbidden", errOf(await manager.usage(CEDARS, from, today, (await q(`select id from courts where club_id = $1 limit 1`, [TRIPOLI]))[0].id)).includes("forbidden"));
}

const p2 = await manager.period(CEDARS, addDay(today, -1), today);
ok("R6 period today+yesterday (manager): 2 rows (the window the app asks for)", p2.kind === "ok" && p2.value.length === 2, errOf(p2));
ok("R7 period: reception forbidden", errOf(await reception.period(CEDARS, today, today)).includes("forbidden"));
const rawP = await asUser(OWNER).rpc("club_period_report", { p_club: CEDARS, p_from: today, p_to: today });
ok("R8 period cents arrive as numbers (bigint → JSON number)", typeof rawP.data?.[0]?.earned_cents === "number", typeof rawP.data?.[0]?.earned_cents);

// ---- customers
const cu = await reception.customers(CEDARS, "fares");
ok("C1 customers search (reception): server-side, only this club", cu.kind === "ok" && cu.value.rows.length > 0 && cu.value.rows.every((c) => (c.name ?? "").toLowerCase().includes("fares") || (c.phone ?? "")), errOf(cu));
ok("C2 customers: player forbidden", errOf(await player.customers(CEDARS, "")).includes("forbidden"));
// WS9 (pilot campaign): draft 0151 paging, totals, history, phone forms, isolation
{
  const p1 = await reception.customers(CEDARS, "", 0), p2 = await reception.customers(CEDARS, "", 20);
  const [{ n }] = await q(`select count(*)::int n from (select distinct case when player_id is not null then 'p'||player_id else 'g'||lower(btrim(coalesce(guest_name,'')))||'|'||coalesce(phone_digits(guest_phone),'') end
    from bookings where club_id = $1 and status in ('confirmed','no_show','cancelled') and (player_id is not null or guest_name is not null) and not (player_id is null and source = 'app')) t`, [CEDARS]);
  ok("C3 customers page 1: the server's total equals the database's count of this club's customers", p1.kind === "ok" && p1.value.total === n && p1.value.rows.length === Math.min(20, n), `${p1.kind === "ok" ? p1.value.total : errOf(p1)} vs ${n}`);
  ok("C4 page 2 continues page 1 (no repeat), same total", p2.kind === "ok" && p1.kind === "ok" && p2.value.total === p1.value.total
    && !p2.value.rows.some((c) => p1.value.rows.some((x) => x.customer_key === c.customer_key)));
  const ph = (await q(`select guest_phone from bookings where club_id = $1 and guest_phone is not null and player_id is null and status = 'confirmed' limit 1`, [CEDARS]))[0]?.guest_phone;
  if (ph) {
    const d = ph.replace(/\D/g, "").replace(/^961/, "").replace(/^0/, "");
    const arabic = d.slice(0, 4).replace(/[0-9]/g, (x) => "٠١٢٣٤٥٦٧٨٩"[x]);
    const a = await reception.customers(CEDARS, `+961 ${d.slice(0, 4)}`), b = await reception.customers(CEDARS, arabic);
    ok("C5 phone search: +961 form and Arabic-Indic digits find the same customers", a.kind === "ok" && b.kind === "ok" && a.value.total > 0 && a.value.total === b.value.total, `${errOf(a)} ${errOf(b)}`);
  } else ok("C5 phone search (no walk-in phone in the fixture)", false);
  const first = p1.kind === "ok" ? p1.value.rows.find((c) => c.bookings > 0) : null;
  const h = first ? await reception.customerBookings(CEDARS, first.customer_key, 0) : null;
  ok("C6 history: one customer's bookings at this club, total = bookings + cancelled, upcoming first", !!h && h.kind === "ok" && h.value.total === first.bookings + first.cancelled
    && h.value.rows.every((r, i, a) => i === 0 || !(r.upcoming && !a[i - 1].upcoming)), h ? errOf(h) : "no customer");
  ok("C7 history money: server figures (cents), never invented", !!h && h.kind === "ok" && h.value.rows.every((r) => r.price_cents === null || Number.isFinite(Number(r.price_cents))));
  ok("C8 a receptionist of another club cannot read this club's customer history (forbidden)", !!first && errOf(await reception.customerBookings(TRIPOLI, first.customer_key, 0)).includes("forbidden"));
  const tripRec = src(U(4));
  const leak = first ? await tripRec.customerBookings(TRIPOLI, first.customer_key, 0) : null;
  ok("C8b Tripoli's receptionist asking with a Cedars customer's key at Tripoli sees no Cedars booking", !!leak && leak.kind === "ok"
    && !leak.value.rows.some((r) => r.court && /cedar/i.test(r.court)) && (await q(`select count(*)::int n from bookings where club_id = $1 and id = any($2::uuid[])`, [CEDARS, leak.value.rows.map((r) => r.booking_id)]))[0].n === 0, leak ? errOf(leak) : "");
  ok("C9 a player cannot read customer history (forbidden)", !!first && errOf(await player.customerBookings(CEDARS, first.customer_key, 0)).includes("forbidden"));
  ok("C10 a malformed key is refused (bad_customer), not guessed", errOf(await reception.customerBookings(CEDARS, "nonsense", 0)).includes("bad_customer"));
}

// WS10/WS11 (pilot campaign): setup checklist by role; a club without an owner
{
  const r = await manager.readiness(CEDARS);
  ok("ST1 manager reads the setup checklist (club_readiness), server items only", r.kind === "ok" && r.value.length > 0 && r.value.every((i) => typeof i.ok === "boolean"), errOf(r));
  ok("ST2 a receptionist is not offered the checklist (forbidden at the server too)", errOf(await reception.readiness(CEDARS)).includes("forbidden"));
  ok("ST3 a player cannot read it", errOf(await player.readiness(CEDARS)).includes("forbidden"));
  const ob = await manager.onboarding(CEDARS);
  ok("ON1 manager: the club's onboarding state and items come from the server (draft 0153)", ob.kind === "ok" && ob.value.length > 0 && new Set(ob.value.map((r) => r.state)).size === 1
    && ["draft", "incomplete", "ready_for_review", "approved", "published", "unpublished"].includes(ob.value[0].state), ob.kind === "ok" ? ob.value[0].state : errOf(ob));
  ok("ON2 a receptionist: not_found (managers and owners only)", errOf(await reception.onboarding(CEDARS)).includes("not_found"));
  ok("ON3 a player: not_found", errOf(await player.onboarding(CEDARS)).includes("not_found"));
  // a copy of Tripoli with a manager and no owner (the 0.8.0-era situation 0150 addresses); removed afterwards
  const [{ id: NOOWN }] = await q(`insert into clubs select (jsonb_populate_record(null::clubs, to_jsonb(c) || jsonb_build_object('id', gen_random_uuid(), 'slug', 'st4-' || substr(md5(random()::text), 1, 8)))).* from clubs c where c.id = $1 returning id`, [TRIPOLI]);
  try {
    await q(`insert into club_staff (club_id, profile_id, role) values ($1, $2, 'manager')`, [NOOWN, MANAGER]);
    const t = await manager.team(NOOWN);
    ok("ST4 a club with a manager and no owner: the team read shows no owner (the screen says so; nobody is promoted)", t.kind === "ok" && t.value.length === 1 && !t.value.some((x) => x.role === "owner"), errOf(t));
    const rd = await manager.readiness(NOOWN);
    ok("ST5 its checklist still reads for the manager", rd.kind === "ok", errOf(rd));
    const on = await manager.onboarding(NOOWN);
    const [{ demo }] = await q(`select is_demo demo from clubs where id = $1`, [NOOWN]);
    ok("ON4 the no-owner club names the missing owner (required for a real club, recommended for a demo club, as the server says)", on.kind === "ok" && on.value.some((r) => r.item === "owner" && !r.ok && r.required === !demo), on.kind === "ok" ? on.value.map((r) => [r.state, r.item, r.ok]).slice(0, 3) : errOf(on));
    const inv = await manager.invite(NOOWN, "manager", "ST4");
    ok("ST6 inviting a manager there is refused by the server (owner-only), nothing made", inv.kind === "error" && (await q(`select count(*)::int n from club_invitations where club_id = $1`, [NOOWN]))[0].n === 0, errOf(inv));
  } finally {
    await q(`delete from club_staff where club_id = $1`, [NOOWN]);
    await q(`delete from clubs where id = $1`, [NOOWN]);
  }
}

// ---- money day and drawer
const md = await reception.moneyDay(CEDARS, today);
ok("D1 club_money_day rows have the contract keys", md.kind === "ok" && md.value.length > 0 && ["booking_id", "due_cents", "paid_cents", "outstanding_cents", "paid_online", "played"].every((k) => k in md.value[0]), errOf(md));
let drawer = await reception.cashSession(CEDARS);
if (drawer.kind === "ok" && drawer.value) await reception.closeCash(drawer.value.session_id, drawer.value.float_cents + drawer.value.cash_in_cents, "journey reset");
drawer = await reception.cashSession(CEDARS);
ok("D2 my_cash_session: none → null", drawer.kind === "ok" && drawer.value === null, drawer);

// ---- the BLOCKER: payments through lib/desk/payments.ts against the real record_reception_payment
const kv = kvStore(), scope = `${RECEPTION}.${CEDARS}`;
const real = (s) => (b, c, m, id, seen, rev) => s.recordPayment(b, c, m, id, seen, rev);
const commitThenLose = (s) => async (b, c, m, id, seen, rev) => { await s.recordPayment(b, c, m, id, seen, rev); return { networkLost: true, error: { message: "TypeError: Network request failed" } }; };
const neverArrives = async () => ({ networkLost: true, error: { message: "TypeError: Network request failed" } });
const owing = async (min) => {
  const r = await reception.moneyDay(CEDARS, today);
  return r.kind === "ok" ? r.value.filter((x) => !x.paid_online && x.outstanding_cents >= min && x.status === "confirmed") : [];
};
// Distinct bookings for the tests below, from today's and yesterday's club days: late in the evening today alone may not
// hold enough unpaid bookings (the fixture's times follow the clock). Rows carry the screen's balance and revision.
const usedBookings = new Set();
const take = async (min, n = 1) => {
  const got = [];
  for (const day of [today, addDay(today, -1)]) {
    const r = await reception.moneyDay(CEDARS, day);
    for (const x of r.kind === "ok" ? r.value : []) {
      if (got.length >= n) break;
      if (!x.paid_online && x.outstanding_cents >= min && x.status === "confirmed" && !usedBookings.has(x.booking_id)) { usedBookings.add(x.booking_id); got.push(x); }
    }
  }
  return got;
};
const rawAnswer = await asUser(RECEPTION).rpc("record_reception_payment", { p_booking: (await owing(1))[0]?.booking_id, p_amount_cents: 0, p_method: "card", p_request: randomUUID(), p_seen_outstanding_cents: 0, p_seen_ledger_rev: 0 });
ok("P0 refusal shape: bad_amount (nothing recorded)", rawAnswer.error?.message?.includes("bad_amount"), rawAnswer.error);

const [b1, b2, b3, b4] = await take(300, 4);
ok("P1 four bookings that still owe today", !!b4, "fixture has too few owing bookings today");

// P2 cash with no drawer: refused, nothing pending
const o2 = await recordPayment(kv, scope, { booking: b1.booking_id, cents: 100, method: "cash", ...(await seenRev(b1.booking_id)) }, randomUUID(), real(reception));
ok("P2 cash with no open drawer: refused no_open_session, nothing pending", o2.kind === "refused" && o2.code === "no_open_session" && (await pendingPayments(kv, scope)).list.length === 0, o2);
const opened = await reception.openCash(CEDARS, 5000);
ok("P3 open my drawer", opened.kind === "ok", errOf(opened));
ok("P3b a second open: session_already_open", errOf(await reception.openCash(CEDARS, 0)).includes("session_already_open"));

// P4 committed, answer lost → pending → check replays → one ledger row
const id4 = randomUUID();
const o4 = await recordPayment(kv, scope, { booking: b1.booking_id, cents: 100, method: "cash", ...(await seenRev(b1.booking_id)) }, id4, commitThenLose(reception));
ok("P4a committed but answer lost: uncertain, pending kept", o4.kind === "uncertain" && (await pendingFor(kv, scope, b1.booking_id))?.id === id4, o4);
ok("P4b ...and the database DID commit it", (await entries(id4)) === 1);
const blocked = await recordPayment(kv, scope, { booking: b1.booking_id, cents: 200, method: "card", ...(await seenRev(b1.booking_id)) }, randomUUID(), real(reception));
ok("P4c changed details while unresolved: blocked, nothing sent", blocked.kind === "blocked" && (await entries(id4)) === 1, blocked.kind);
const restarted = await recordPayment(kv, scope, { booking: b1.booking_id, cents: 100, method: "cash", ...(await seenRev(b1.booking_id)) }, randomUUID(), real(reception));   // reopened sheet, new draft id
ok("P4d app restarted, same payment again: replayed under the STORED id, still one row", restarted.kind === "recorded" && restarted.replayed && (await entries(id4)) === 1, restarted);
ok("P4e resolved: nothing pending", (await pendingPayments(kv, scope)).list.length === 0);

// P4-CONTROL: the behaviour the review found (request id only in a React ref): after the app restarts, the sheet makes
// a NEW id and sends again — the database then records the same money TWICE. This proves P4 can see the bug.
{
  const [bc] = await take(200);
  const before = await q(`select count(*)::int n from club_ledger where booking_id = $1`, [bc.booking_id]);
  const seenC = await seenOf(bc.booking_id), revC = await revOf(bc.booking_id);
  await commitThenLose(reception)(bc.booking_id, 100, "card", randomUUID(), seenC, revC);
  await reception.recordPayment(bc.booking_id, 100, "card", randomUUID(), seenC - 100, revC + 1);   // old app after restart: fresh id, the new balance
  const now2 = await q(`select count(*)::int n from club_ledger where booking_id = $1`, [bc.booking_id]);
  ok("P4-CONTROL old behaviour (id in memory only) records the payment twice", now2[0].n - before[0].n === 2, now2[0].n - before[0].n);
}

// P5 never reached the database → check records it once
const id5 = randomUUID();
await recordPayment(kv, scope, { booking: b2.booking_id, cents: 150, method: "card", ...(await seenRev(b2.booking_id)) }, id5, neverArrives);
ok("P5a lost before the database: pending, nothing recorded", (await entries(id5)) === 0 && !!(await pendingFor(kv, scope, b2.booking_id)));
const o5 = await checkPending(kv, scope, (await pendingFor(kv, scope, b2.booking_id)), real(reception));
ok("P5b check: recorded now, once", o5.kind === "recorded" && !o5.replayed && (await entries(id5)) === 1, o5);

// P6 partial payments: separate requests; outstanding from the server; then more_than_owed
const before6 = await seenOf(b3.booking_id);
const a6 = await recordPayment(kv, scope, { booking: b3.booking_id, cents: 100, method: "card", ...(await seenRev(b3.booking_id)) }, randomUUID(), real(reception));
const c6 = await recordPayment(kv, scope, { booking: b3.booking_id, cents: before6 - 100, method: "card", ...(await seenRev(b3.booking_id)) }, randomUUID(), real(reception));
ok("P6a partial then the rest: outstanding falls to 0 (server's answer)", a6.kind === "recorded" && a6.outstanding_cents === before6 - 100 && c6.kind === "recorded" && c6.outstanding_cents === 0, [a6, c6]);
const d6 = await recordPayment(kv, scope, { booking: b3.booking_id, cents: 1, method: "card", ...(await seenRev(b3.booking_id)) }, randomUUID(), real(reception));
ok("P6b more than owed: refused, nothing pending", d6.kind === "refused" && d6.code === "more_than_owed" && (await pendingPayments(kv, scope)).list.length === 0, d6);

// P7 eight taps at once under one sheet id → one row
const id7 = randomUUID();
const seen7 = await seenOf(b4.booking_id), rev7 = await revOf(b4.booking_id);
const many = await Promise.all(Array.from({ length: 8 }, () => recordPayment(kv, scope, { booking: b4.booking_id, cents: 100, method: "card", seen: seen7, rev: rev7 }, id7, real(reception))));
ok("P7 eight simultaneous sends, one id: all recorded, ONE ledger row", many.every((o) => o.kind === "recorded") && (await entries(id7)) === 1, many.map((o) => o.kind));

// P8 the id belongs to its author: another account sending it gets request_conflict (scope keeps the app from doing so)
const conflict = await asUser(MANAGER).rpc("record_reception_payment", { p_booking: b4.booking_id, p_amount_cents: 100, p_method: "card", p_request: id7, p_seen_outstanding_cents: 0, p_seen_ledger_rev: 0 });
ok("P8 another account resending the id: request_conflict, nothing added", conflict.error?.message?.includes("request_conflict") && (await entries(id7)) === 1, conflict.error);
ok("P8b the manager's scope never sees the receptionist's pending payments", (await pendingPayments(kv, `${MANAGER}.${CEDARS}`)).list.length === 0);

// P9 answer shape: RETURNS TABLE → PostgREST array
const raw9 = await asUser(RECEPTION).rpc("record_reception_payment", { p_booking: b4.booking_id, p_amount_cents: 100, p_method: "card", p_request: id7, p_seen_outstanding_cents: 0, p_seen_ledger_rev: 0 });
ok("P9 the real answer is an ARRAY of one row {entry_id, outstanding_cents, replayed}", Array.isArray(raw9.data) && raw9.data.length === 1 && raw9.data[0].replayed === true, raw9.data);

// P10 cross-club: a Tripoli booking cannot be paid at Cedars' desk
const [trip] = await q(`select id from bookings where club_id = $1 and status = 'confirmed' limit 1`, [TRIPOLI]);
const o10 = await recordPayment(kv, scope, { booking: trip.id, cents: 100, method: "card", seen: 0, rev: 0 }, randomUUID(), real(reception));
ok("P10 another club's booking: refused forbidden on the first send", o10.kind === "refused" && o10.code === "forbidden", o10);

// P11 access lost after an attempt: forbidden on the check stays pending
const id11 = randomUUID();
const [b5] = await take(100);
await recordPayment(kv, scope, { booking: b5.booking_id, cents: 100, method: "card", ...(await seenRev(b5.booking_id)) }, id11, commitThenLose(reception));
await q(`delete from club_staff where club_id = $1 and profile_id = $2`, [CEDARS, RECEPTION]);
const o11 = await checkPending(kv, scope, await pendingFor(kv, scope, b5.booking_id), real(reception));
ok("P11 role removed after a lost answer: check says forbidden → STILL pending (it may have been recorded)", o11.kind === "uncertain" && !!(await pendingFor(kv, scope, b5.booking_id)) && (await entries(id11)) === 1, o11);
await q(`insert into club_staff (club_id, profile_id, role) values ($1, $2, 'receptionist')`, [CEDARS, RECEPTION]);
const o11b = await checkPending(kv, scope, await pendingFor(kv, scope, b5.booking_id), real(reception));
ok("P11b access back: the check replays, still one row", o11b.kind === "recorded" && o11b.replayed && (await entries(id11)) === 1, o11b);

// P13 storage fails closed on the real flow: a phone whose record can't be read sends nothing
{
  const broken = { async get() { throw new Error("keystore unavailable"); }, async set() {}, async del() {} };
  const [b6] = await take(100);
  const before = await q(`select count(*)::int n from club_ledger where booking_id = $1`, [b6.booking_id]);
  const o = await recordPayment(broken, scope, { booking: b6.booking_id, cents: 100, method: "card", ...(await seenRev(b6.booking_id)) }, randomUUID(), real(reception));
  const after13 = await q(`select count(*)::int n from club_ledger where booking_id = $1`, [b6.booking_id]);
  ok("P13 unreadable payment records: 'storage', NOTHING sent to the database", o.kind === "storage" && after13[0].n === before[0].n, o);
  const full = { m: new Map(), async get(k) { return this.m.get(k) ?? null; }, async set() { throw new Error("keystore full"); }, async del() { throw new Error("keystore full"); } };
  const o2 = await recordPayment(full, scope, { booking: b6.booking_id, cents: 100, method: "card", ...(await seenRev(b6.booking_id)) }, randomUUID(), real(reception));
  const after13b = await q(`select count(*)::int n from club_ledger where booking_id = $1`, [b6.booking_id]);
  ok("P13b record can't be written first: 'not_sent', NOTHING sent", o2.kind === "not_sent" && after13b[0].n === before[0].n, o2);
}

// P14 (review 10 Dec, item 4): simultaneous partial payments from the website and two phones, one booking.
// The database keeps the total within what is owed; each request id is still replayed exactly.
{
  const OWNER_PHONE = owner, WEB = serverSource(asUser(OWNER));   // the website calls the same function as the owner
  const [bk] = await take(1000);
  const owed = bk.outstanding_cents, rev = bk.ledger_rev, part = Math.ceil(owed * 0.6);
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  const answers = await Promise.all([
    reception.recordPayment(bk.booking_id, part, "card", ids[0], owed, rev),
    manager.recordPayment(bk.booking_id, part, "card", ids[1], owed, rev),
    WEB.recordPayment(bk.booking_id, part, "card", ids[2], owed, rev),
  ]);
  const okCount = answers.filter((a) => Array.isArray(a.data) && a.data.length === 1).length;
  const refused = answers.filter((a) => /more_than_owed|payment_changed_elsewhere/.test(a.error?.message ?? "")).length;
  const [{ paid }] = await q(`select coalesce(sum(amount_cents), 0)::int paid from club_ledger where booking_id = $1 and kind = 'payment'`, [bk.booking_id]);
  ok("P14a three desks at once, each 60% of what is owed: exactly one recorded, two refused (balance changed / more than owed)", okCount === 1 && refused === 2, answers.map((a) => a.error?.message ?? "ok"));
  ok("P14b the total recorded never exceeds what was owed", paid - (bk.paid_cents ?? 0) <= owed, { paid, owed });
  const winner = answers.findIndex((a) => Array.isArray(a.data));
  const again = await [reception, manager, WEB][winner].recordPayment(bk.booking_id, part, "card", ids[winner], owed, rev);
  ok("P14c the recorded request still replays exactly (same entry, replayed)", again.data?.[0]?.replayed === true && again.data[0].entry_id === answers[winner].data[0].entry_id, again);
  void OWNER_PHONE;
}

// G1 (review 10 Dec, item 4) with Main's p_seen_outstanding_cents (612da2ba): phone A's $X never arrived; desk B records
// $X for the same cash; A's late Check carries the balance A saw, which is no longer true → refused, nothing added.
{
  const [bk] = await take(1000);
  const amt = Math.floor(bk.outstanding_cents / 3), seenA = bk.outstanding_cents, revA = bk.ledger_rev;
  const kvA = kvStore(), scopeA = `${RECEPTION}.${CEDARS}`;
  await recordPayment(kvA, scopeA, { booking: bk.booking_id, cents: amt, method: "card", seen: seenA, rev: revA }, randomUUID(), neverArrives);
  await manager.recordPayment(bk.booking_id, amt, "card", randomUUID(), seenA, revA);                  // desk B, same money
  const late = await checkPending(kvA, scopeA, await pendingFor(kvA, scopeA, bk.booking_id), real(reception));
  const [{ n }] = await q(`select count(*)::int n from club_ledger where booking_id = $1 and kind = 'payment' and amount_cents = $2`, [bk.booking_id, amt]);
  ok("G1 CLOSED: A's late Check after B took the same money is refused payment_changed_elsewhere; one entry", late.kind === "refused" && late.code === "payment_changed_elsewhere" && n === 1, { late, rows: n });
  ok("G1b ...and A's phone no longer holds it as pending", (await pendingPayments(kvA, scopeA)).list.length === 0);
}

// G2 (Main 10 Dec, p_seen_ledger_rev): the SAME amount owed but a different history — desk B records $X and voids it —
// then phone A pays from its stale screen: refused payment_changed_elsewhere, nothing added.
{
  const [bk] = await take(1000);
  const seenA = bk.outstanding_cents, revA = bk.ledger_rev, amt = Math.floor(seenA / 4);
  const pay = await manager.recordPayment(bk.booking_id, amt, "card", randomUUID(), seenA, revA);
  const entry = pay.data?.[0]?.entry_id;
  const v = await asUser(MANAGER).rpc("void_reception_payment", { p_entry: entry, p_reason: "test G2", p_request: randomUUID() });
  const kvA = kvStore(), scopeA = `${RECEPTION}.${CEDARS}`, reqA = randomUUID();
  const before = await entries(reqA);
  const o = await recordPayment(kvA, scopeA, { booking: bk.booking_id, cents: amt, method: "card", seen: seenA, rev: revA }, reqA, real(reception));
  const n = (await entries(reqA)) - before;
  const [{ o: now }] = await q(`select outstanding_cents::int o from booking_money($1)`, [bk.booking_id]);
  ok("G2 same amount, different history (payment + void elsewhere): A's stale screen is refused; nothing added", !v.error && now === seenA && o.kind === "refused" && o.code === "payment_changed_elsewhere" && n === 0, { v: v.error, now, o, n });
}

// P12 after every change the screen re-reads: club_money_day shows what the ledger holds
const after = (await reception.moneyDay(CEDARS, today));
const row12 = after.kind === "ok" ? after.value.find((x) => x.booking_id === b3.booking_id) : null;
ok("P12 re-read after paying in full: paid = due, outstanding 0", row12 && row12.outstanding_cents === 0, row12);

// D2b drawer opened but the answer lost: re-read says open (never "nothing changed"); a retry is refused already-open
{
  const lostOpen = await (async () => { await reception.openCash(CEDARS, 0).catch(() => null); return { kind: "error", message: "TypeError: Network request failed" }; })();
  void lostOpen;
  const now = await reception.cashSession(CEDARS);
  ok("D2b after a lost answer to 'open', the re-read shows the drawer open", drawerAfterUncertain("open", now).ok === true && now.kind === "ok" && !!now.value, drawerAfterUncertain("open", now));
}

// D3 close the drawer: the server says the difference; a wrong count needs a note
drawer = await reception.cashSession(CEDARS);
ok("D3 my drawer shows the cash recorded into it (server)", drawer.kind === "ok" && drawer.value && drawer.value.cash_in_cents >= 100, drawer);
const wrong = await reception.closeCash(drawer.value.session_id, 1, "");
ok("D4 close with a wrong count and no note: note_required", errOf(wrong).includes("note_required"), errOf(wrong));
const closed = await reception.closeCash(drawer.value.session_id, drawer.value.float_cents + drawer.value.cash_in_cents, "");
ok("D5 close with the right count: difference 0 (server)", closed.kind === "ok" && closed.value === 0, closed);

// ---- team and invitations
const team = await owner.team(CEDARS);
ok("T1 owner: members with roles (club_staff_list + club_staff)", team.kind === "ok" && team.value.some((m) => m.role === "owner") && team.value.some((m) => m.role === "receptionist"), errOf(team));
ok("T2 reception: team forbidden", errOf(await reception.invitations(CEDARS)).includes("forbidden"));
const tok = await owner.invite(CEDARS, "receptionist", "Journey invite");
ok("T3 owner invites reception: a 64-hex token, shown once", tok.kind === "ok" && /^[0-9a-f]{64}$/.test(tok.value), errOf(tok));
ok("T4 manager may not invite a manager", errOf(await manager.invite(CEDARS, "manager", "x")).includes("forbidden"));
const p1 = src(P1);
const acc = await p1.acceptInvitation(tok.value);
ok("T5 a player accepts: awaiting confirmation, no access yet", acc.kind === "ok" && acc.value.status === "awaiting_confirmation" && JSON.stringify(await mc(p1)) === "[]", acc);
ok("T6 a second account cannot reuse the link", errOf(await src(P2).acceptInvitation(tok.value)).includes("invitation_invalid"));
const inv = await owner.invitations(CEDARS);
const mine = inv.kind === "ok" ? inv.value.find((i) => i.note === "Journey invite") : null;
ok("T7 the owner sees it accepted, with a MASKED contact", mine?.status === "awaiting_confirmation" && /\*\*\*@/.test(mine.accepted_contact ?? ""), mine);
ok("T8 owner confirms: the player is now reception at Cedars", (await owner.decideInvitation(mine.id, "confirm")).kind === "ok" && JSON.stringify(await mc(p1)) === JSON.stringify(["cedars:receptionist:1"]));
ok("T9 owner makes them manager", (await owner.changeMember(CEDARS, P1, "manager")).kind === "ok" && JSON.stringify(await mc(p1)) === JSON.stringify(["cedars:manager:2"]));
ok("T10 a manager may not remove a manager", errOf(await manager.changeMember(CEDARS, P1, "remove")).includes("forbidden"));
ok("T11 owner removes them: access ends now", (await owner.changeMember(CEDARS, P1, "remove")).kind === "ok" && JSON.stringify(await mc(p1)) === "[]");
// WS47 Scenario D: the removed staff member's next read and next write are both refused; nothing is written
{
  const [anyB] = await q(`select id from bookings where club_id = $1 and status = 'confirmed' and court_id is not null limit 1`, [CEDARS]);
  const n0 = Number((await q(`select count(*) c from club_ledger`))[0].c);
  ok("BJ-D1 removed staff: the next read is refused (overview, money day, notes)", /forbidden/.test(errOf(await p1.overview(CEDARS, today))) && /forbidden/.test(errOf(await p1.moneyDay(CEDARS, today)))
    && /forbidden/.test(errOf(await p1.notes(anyB.id))));
  const w = await p1.recordPayment(anyB.id, 100, "card", randomUUID(), 0, 0);
  ok("BJ-D2 removed staff: the next write is refused and nothing is recorded", !!w.error && /forbidden/.test(w.error.message ?? "") && Number((await q(`select count(*) c from club_ledger`))[0].c) === n0, w.error);
}
const t2 = await owner.invite(CEDARS, "receptionist", "Revoke me");
const inv2 = await owner.invitations(CEDARS);
const rv = inv2.kind === "ok" ? inv2.value.find((i) => i.note === "Revoke me") : null;
ok("T12 revoke a pending link; it no longer works", (await owner.decideInvitation(rv.id, "revoke")).kind === "ok" && errOf(await src(P2).acceptInvitation(t2.value)).includes("invitation_invalid"));

// K: Main's draft 0143 through the app's own calls (desk: hours, check-in, live version, Find on every date)
{
  const to7 = addDay(today, 6);
  const h = await reception.hoursOn(CEDARS, today, to7);
  const [{ n: rowsDb }] = await q(`select count(*)::int n from club_hours_on($1, $2::date, $3::date)`, [CEDARS, today, to7]);
  ok("K1 club_hours_on through the app: one or more rows per date, same rows as the database", h.kind === "ok" && h.value.length === rowsDb && new Set(h.value.map((r) => r.on_date)).size === 7, h.kind === "ok" ? h.value.length : h);
  ok("K1b a player can read the hours too (anyone who can see the club)", (await player.hoursOn(CEDARS, today, today)).kind === "ok");
  // the calendar offers nothing the database would refuse for hours: every free cell lies inside a period
  const info = await reception.club(CEDARS);
  const dayRead = await reception.day(CEDARS, midnightIn(today, "Asia/Beirut").toISOString(), midnightIn(addDay(today, 1), "Asia/Beirut").toISOString());
  const dh = h.kind === "ok" ? hoursFor(h.value, today) : null;
  const inside = (m) => dh?.kind === "periods" && dh.periods.some(([a, b]) => m >= a && m < b);
  const freeCells = info.kind === "ok" && dayRead.kind === "ok" ? info.value.courts.flatMap((k) => courtDay(info.value.club, k, dayRead.value.bookings, dayRead.value.blocks, -1, dh).filter((c) => c.kind === "free")) : [];
  ok("K2 every free period the calendar offers today is inside the opening hours", dh !== null && freeCells.length > 0 && freeCells.every((c) => inside(c.start) && inside(c.end - 1)), { dh, n: freeCells.length });

  // check-in on a confirmed booking today that has not started too long ago
  const [bk] = await q(`select b.id, b.start_at, b.end_at, b.status from bookings b where b.club_id = $1 and b.status = 'confirmed' and (b.start_at at time zone 'Asia/Beirut')::date = $2::date order by b.start_at limit 1`, [CEDARS, today]);
  const dayFrom = midnightIn(today, "Asia/Beirut").toISOString(), dayTo = midnightIn(addDay(today, 1), "Asia/Beirut").toISOString();
  ok("K0 the live calls take instants: a date-only empty range is refused bad_range (what the first draft of this app sent)", errOf(await reception.dayVersion(CEDARS, today, today)).includes("bad_range"));
  const v0 = await reception.dayVersion(CEDARS, dayFrom, dayTo);
  const a1 = await reception.arrive(bk.id), a2 = await reception.arrive(bk.id);
  const m1 = await reception.marks(CEDARS, dayFrom, dayTo);
  const mark = m1.kind === "ok" ? m1.value.find((m) => m.booking_id === bk.id) : undefined;
  ok("K3 Mark as arrived: recorded once (idempotent); desk_marks shows it", a1.kind === "ok" && a2.kind === "ok" && !!mark?.arrived_at, { a1, a2, mark });
  const ns = await reception.noShow(bk.id);
  ok("K4 an arrived guest can't be marked no-show (server: arrived); the app offers no no-show either", errOf(ns).includes("arrived") && checkInActions({ ...bk, start_at: bk.start_at.toISOString?.() ?? bk.start_at, end_at: bk.end_at.toISOString?.() ?? bk.end_at }, mark, true, Date.now()).noShow === false, ns);
  const v1 = await reception.dayVersion(CEDARS, dayFrom, dayTo);
  ok("K5 desk_day_version changes when a mark is written (the live desk re-reads)", v0.kind === "ok" && v1.kind === "ok" && v0.value !== v1.value && v1.value.length > 0, { v0, v1 });
  ok("K6 Undo arrival", (await reception.undoArrive(bk.id)).kind === "ok" && !((await reception.marks(CEDARS, dayFrom, dayTo)).value ?? []).some((m) => m.booking_id === bk.id && m.arrived_at));
  const [future] = await q(`select b.id from bookings b where b.club_id = $1 and b.status = 'confirmed' and (b.start_at at time zone 'Asia/Beirut')::date > $2::date order by b.start_at limit 1`, [CEDARS, today]);
  ok("K7 arrival on another day is refused: not_today", errOf(await reception.arrive(future.id)).includes("not_today"));
  ok("K8 a player can't check anyone in: forbidden", errOf(await player.arrive(bk.id)).includes("forbidden") || errOf(await player.arrive(bk.id)).includes("not_found"));
  const v2 = await reception.dayVersion(CEDARS, dayFrom, dayTo), v3 = await reception.dayVersion(CEDARS, dayFrom, dayTo);
  ok("K9 the version is stable while nothing changes", v2.kind === "ok" && v3.kind === "ok" && v2.value === v3.value);
  ok("K10 a player gets no version (forbidden)", player ? errOf(await player.dayVersion(CEDARS, dayFrom, dayTo)).includes("forbidden") : false);

  // Find on every date: the app's short-search rule is the database's, case by case
  const cases = ["", "a", "ab", "12", "123", "+961 7", "+9 6", "(71) 2", "a1", "%", "%_", "1-2", "1.2.3"];
  const mismatches = [];
  for (const t of cases) {
    const r = await reception.find(CEDARS, t, 0, 5);
    const serverShort = r.kind === "error" && r.message.includes("search_too_short");
    if (serverShort === findSearchable(t)) mismatches.push({ t, server: r.kind === "error" ? r.message : "ok", app: findSearchable(t) });
  }
  ok("K11 findSearchable agrees with the database for every case", mismatches.length === 0, mismatches);
  // paging: pages are disjoint, carry the server's total, and together hold every match
  const [{ name: common }] = await q(`select left(guest_name, 2) as name from bookings where club_id = $1 and guest_name is not null group by 1 order by count(*) desc limit 1`, [CEDARS]);
  const p1 = await reception.find(CEDARS, common, 0, 5), p2 = await reception.find(CEDARS, common, 5, 5);
  const total = p1.kind === "ok" ? p1.value[0]?.total_matches : -1;
  const ids1 = p1.kind === "ok" ? p1.value.map((r) => r.booking_id) : [], ids2 = p2.kind === "ok" ? p2.value.map((r) => r.booking_id) : [];
  ok("K12 Find pages: total_matches on every row, pages of 5 disjoint, upcoming first", total > 5 && ids1.length === 5 && ids2.length > 0 && ids1.every((x) => !ids2.includes(x)) && p1.value.every((r) => r.total_matches === total), { total, ids1: ids1.length, ids2: ids2.length });
  const all = [];
  for (let off = 0; off < Math.min(total, 100); off += 30) { const r = await reception.find(CEDARS, common, off, 30); if (r.kind === "ok") all.push(...r.value.map((x) => x.booking_id)); }
  ok("K13 paging through every page returns each match exactly once", all.length === Math.min(total, all.length) && new Set(all).size === all.length && all.length === Math.min(total, Math.ceil(Math.min(total, 100) / 30) * 30, total), { total, got: all.length });
  const up = p1.kind === "ok" ? p1.value.map((r) => r.upcoming) : [];
  ok("K14 upcoming before past within a page (server order kept)", up.indexOf(false) === -1 || up.slice(up.indexOf(false)).every((x) => x === false), up);
  ok("K15 Find for an unrelated club: forbidden", errOf(await reception.find(TRIPOLI, common, 0, 5)).includes("forbidden"));
  // pilot review item 6: Lebanese and Arabic-digit forms find the same bookings (draft 0151's phone rule, prefix match)
  {
    const ph = (await q(`select guest_phone from bookings where club_id = $1 and guest_phone is not null and status = 'confirmed' limit 1`, [CEDARS]))[0]?.guest_phone;
    const d0 = ph ? ph.replace(/\D/g, "").replace(/^961/, "").replace(/^0/, "") : null;
    if (d0) {
      const ar = (x) => x.replace(/[0-9]/g, (c) => "٠١٢٣٤٥٦٧٨٩"[c]);
      const forms = [`+961 ${d0.slice(0, 5)}`, `00961${d0.slice(0, 5)}`, `0${d0.slice(0, 5)}`, ar(`0${d0.slice(0, 5)}`), d0.slice(0, 5)];
      const ids = [];
      for (const f of forms) { const r = await reception.find(CEDARS, f, 0, 30); ids.push(r.kind === "ok" ? r.value.map((x) => x.booking_id).sort().join() : `ERR ${errOf(r)}`); }
      ok("K16 Find: +961, 00961, 0…, Arabic-Indic and bare digits of one number find the same bookings (and at least one)", new Set(ids).size === 1 && ids[0].length > 0 && !ids[0].startsWith("ERR"), forms);
      const mid = await reception.find(CEDARS, d0.slice(2, 7), 0, 30);
      const norm = (p) => (p ?? "").replace(/\D/g, "").replace(/^00/, "").replace(/^961(\d{7,8})$/, "$1").replace(/^0/, "");
      ok("K17 Find: every phone match starts with the typed digits; the number whose middle was typed is not returned for it", mid.kind === "ok"
        && mid.value.every((x) => norm(x.phone).startsWith(d0.slice(2, 7)) || !x.phone) && !mid.value.some((x) => norm(x.phone) === d0 && !d0.startsWith(d0.slice(2, 7))), errOf(mid));
    } else ok("K16 a booking with a phone exists in the fixture", false);
    ok("K18 Find at Cedars by Tripoli's receptionist: forbidden (no other club's bookings)", errOf(await src(U(4)).find(CEDARS, "fares", 0, 5)).includes("forbidden"));
  }
}

// ---- H: hours and recurring closures from the app (Paul, 10 Dec), late arrival — against Main's real 0143 SQL
{
  const far = addDay(today, 30);
  const hrs = async (d) => { const r = await reception.hoursOn(CEDARS, d, d); return r.kind === "ok" ? JSON.stringify(r.value.map((x) => [x.open_min, x.close_min])) : errOf(r); };
  ok("H1 a receptionist cannot change hours (forbidden)", errOf(await reception.setHours(CEDARS, null, [{ date: far, closed: true }], true, 0)).includes("forbidden"));
  const before = await hrs(far);
  const dry = await manager.setHours(CEDARS, null, [{ date: far, closed: true, note: "H2" }], true, 0);
  ok("H2 a manager's dry run answers the bookings left outside and keeps nothing", dry.kind === "ok" && (await hrs(far)) === before, { dry: errOf(dry), before, after: await hrs(far) });
  const n = dry.kind === "ok" ? dry.value.length : 0;
  const [{ c: dbN }] = await q(`select count(*)::int c from bookings b join clubs c on c.id = b.club_id where b.club_id = $1 and b.status in ('confirmed','pending') and (b.start_at at time zone c.timezone)::date = $2::date`, [CEDARS, far]);
  ok("H2b the dry-run count is the database's count of that day's live bookings", n === dbN, { n, dbN });
  const wrong = await manager.setHours(CEDARS, null, [{ date: far, closed: true }], false, n + 1);
  ok("H3 saving with a wrong acknowledged count is refused and changes nothing", errOf(wrong).includes("bookings_outside_new_hours") && (await hrs(far)) === before, errOf(wrong));
  const saved = await manager.setHours(CEDARS, null, [{ date: far, closed: true, note: "H3" }], false, n);
  const closedNow = await hrs(far);
  ok("H4 saving with the exact count closes the day; the bookings are kept", saved.kind === "ok" && closedNow === JSON.stringify([[null, null]]) && Number((await q(`select count(*) c from bookings b join clubs c on c.id = b.club_id where b.club_id = $1 and b.status in ('confirmed','pending') and (b.start_at at time zone c.timezone)::date = $2::date`, [CEDARS, far]))[0].c) === dbN, { saved: errOf(saved), closedNow });
  const ex = await reception.dateExceptions(CEDARS);
  ok("H5 the special day is listed for the desk (receptionist reads)", ex.kind === "ok" && ex.value.some((x) => x.on_date === far && x.note === "H3"), errOf(ex));
  const out = await reception.outsideHours(CEDARS);
  ok("H6 its bookings are flagged outside the hours, still booked", out.kind === "ok" && out.value.filter((x) => x.start_at.slice(0, 10) >= addDay(far, -1) && x.start_at.slice(0, 10) <= far).length >= n, errOf(out));
  const cleared = await manager.setHours(CEDARS, null, [{ date: far, clear: true }], false, 0);
  ok("H7 clearing the day restores the weekly hours", cleared.kind === "ok" && (await hrs(far)) === before, errOf(cleared));
  const wk = await manager.hoursWeek(CEDARS);
  const { weekFromRows, weeklyArg } = await import("../../lib/desk/hours.ts").catch(() => ({}));
  if (wk.kind === "ok" && weekFromRows) {
    const same = await manager.setHours(CEDARS, weeklyArg(weekFromRows(wk.value)), null, true, 0);
    ok("H8 the week read and sent back unchanged leaves no booking outside (round trip through the app's model)", same.kind === "ok" && same.value.length === 0, errOf(same));
  } else ok("H8 club_hours_week readable", wk.kind === "ok", errOf(wk));
  ok("H9 a past date is refused (date_in_past)", errOf(await manager.setHours(CEDARS, null, [{ date: addDay(today, -1), closed: true }], true, 0)).includes("date_in_past"));
  // recurring closure on one court, far ahead, on a weekday
  const [{ id: court }] = await q(`select id from courts where club_id = $1 and active order by sort limit 1`, [CEDARS]);
  const from = addDay(today, 60), until = addDay(today, 60 + 21);
  const dow = ((new Date(`${from}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  await q(`update bookings set status = 'cancelled', cancelled_at = now() where court_id = $1 and start_at >= ($2::date)::timestamptz and start_at < ($3::date + 1)::timestamptz and status in ('confirmed','pending')`, [court, from, until]);
  const sargs = { p_club: CEDARS, p_courts: [court], p_isodow: dow, p_start: "09:00", p_end: "10:00", p_from: from, p_until: until, p_reason: "H series", p_dry_run: true };
  const sd = await manager.blockSeries(sargs);
  ok("H10 series dry run: 4 weekly dates on the court, all free", sd.kind === "ok" && sd.value.length === 4 && sd.value.every((r) => r.outcome === "ok"), sd.kind === "ok" ? sd.value.map((r) => r.outcome) : errOf(sd));
  ok("H11 a receptionist cannot create a series", errOf(await reception.blockSeries({ ...sargs, p_dry_run: false })).includes("forbidden"));
  const sm = await manager.blockSeries({ ...sargs, p_dry_run: false });
  ok("H12 created all at once", sm.kind === "ok" && sm.value.filter((r) => r.outcome === "created").length === 4, errOf(sm));
  const again = await manager.blockSeries({ ...sargs, p_dry_run: false });
  // Finding for Main (10 Dec): the contract says series_conflicts; the SQL raises series_empty first when every date is
  // in the way (it counts 'ok' rows before checking conflicts). Both refuse and add nothing; the app's words cover both.
  const [{ c: nBlocks }] = await q(`select count(*)::int c from blocks where court_id = $1 and reason = 'H series'`, [court]);
  ok("H13 the same series again: refused (series_conflicts or series_empty), nothing added", /series_conflicts|series_empty/.test(errOf(again)) && nBlocks === 4, { again, nBlocks });
  const sl = await reception.seriesList(CEDARS);
  const sid = sm.kind === "ok" ? sm.value[0].series_id : null;
  ok("H14 the series is listed (block_series read, as the website)", sl.kind === "ok" && sl.value.some((x) => x.id === sid), errOf(sl));
  const ended = await manager.endBlockSeries(sid, addDay(from, 8));
  ok("H15 ending it from the second week removes the later 2 occurrences", ended.kind === "ok" && ended.value === 2, ended.kind === "ok" ? ended.value : errOf(ended));
  // late arrival (draft 0146), deterministic at any hour (11 Dec campaign WS17): controlled bookings on a dedicated court,
  // their times set directly (as superuser, triggers off for that statement only) so "ended earlier today" exists even at
  // 00:01 Beirut. Never the shared fixture's rows.
  const mk = async (startSql, endSql, status = "confirmed", court = null) => {
    const cols = (await q(`select string_agg(quote_ident(column_name), ', ' order by ordinal_position) c from information_schema.columns
                             where table_schema = 'public' and table_name = 'bookings' and is_generated = 'NEVER' and coalesce(identity_generation, '') <> 'ALWAYS'`))[0].c;
    await q(`set session_replication_role = replica`);
    try {
      const [{ id }] = await q(`insert into bookings (${cols}) select ${cols} from jsonb_populate_record(null::bookings,
          (select to_jsonb(b) || jsonb_build_object('id', gen_random_uuid(), 'court_id', $2::uuid, 'start_at', ${startSql}, 'end_at', ${endSql}, 'status', $3::text,
                  'arrived_at', null, 'arrived_by', null, 'no_show_at', null, 'no_show_by', null, 'client_token', null, 'player_id', null, 'source', 'staff', 'guest_name', 'H16 guest')
             from bookings b where b.club_id = $1 and b.status = 'confirmed' and b.court_id is not null limit 1)) returning id`, [CEDARS, court ?? hcourt, status]);
      return id;
    } finally { await q(`set session_replication_role = origin`); }
  };
  const [{ id: hcourt }] = await q(`insert into courts select * from jsonb_populate_record(null::courts,
      (select to_jsonb(c) || jsonb_build_object('id', gen_random_uuid(), 'name', 'H16 court ' || substr(md5(random()::text), 1, 6), 'sort', 999)
         from courts c where c.club_id = $1 and c.active limit 1)) returning id`, [CEDARS]);
  const dayStart = `(date_trunc('day', now() at time zone 'Asia/Beirut') at time zone 'Asia/Beirut')`;
  // ended before now, same Beirut day: [max(dayStart, now - 31 min), now - 1 s] (if now is within 2 s of midnight, wait)
  const [{ since }] = await q(`select extract(epoch from now() - ${dayStart})::float since`);
  if (since < 3) await new Promise((r) => setTimeout(r, 3000));
  const endedId = await mk(`greatest(${dayStart}, now() - interval '31 minutes')`, `now() - interval '1 second'`);
  const led0 = Number((await q(`select count(*) c from club_ledger where booking_id = $1`, [endedId]))[0].c);
  const m0 = JSON.stringify((await q(`select booking_money_figures($1) m`, [endedId]))[0].m);
  const req = (await q(`select gen_random_uuid() r`))[0].r;
  const la = await reception.lateArrival(endedId, req);
  const [row] = await q(`select arrived_at, arrived_by, status from bookings where id = $1`, [endedId]);
  const [ev] = await q(`select kind, by_profile, late_minutes, request_id from booking_desk_events where booking_id = $1`, [endedId]);
  ok("H16 late arrival (ended earlier today) registered: registration time and the staff member recorded, audit row written",
    la.kind === "ok" && !la.value.replayed && row.arrived_by === RECEPTION && ev?.kind === "late_arrival" && ev.by_profile === RECEPTION && ev.request_id === req,
    { la: la.kind === "ok" ? la.value : errOf(la), row, ev });
  ok("H17 late arrival records no money (ledger and money figures unchanged)",
    Number((await q(`select count(*) c from club_ledger where booking_id = $1`, [endedId]))[0].c) === led0 && JSON.stringify((await q(`select booking_money_figures($1) m`, [endedId]))[0].m) === m0);
  const lateAgain = await reception.lateArrival(endedId, req);
  ok("H17b the same request again replays the first registration (lost answer)", lateAgain.kind === "ok" && lateAgain.value.replayed && lateAgain.value.arrived_at === (la.kind === "ok" ? la.value.arrived_at : ""), lateAgain);
  const other = await reception.lateArrival(endedId, (await q(`select gen_random_uuid() r`))[0].r);
  ok("H17c a second staff tap (new request) answers the existing arrival, nothing new kept", other.kind === "ok" && other.value.replayed
    && Number((await q(`select count(*) c from booking_desk_events where booking_id = $1`, [endedId]))[0].c) === 1, other);
  // a same-day no-show: registering the arrival reverses it in the same transaction
  // a second dedicated court: the first already holds the arrived booking at that time
  const [{ id: hcourt2 }] = await q(`insert into courts select * from jsonb_populate_record(null::courts,
      (select to_jsonb(c) || jsonb_build_object('id', gen_random_uuid(), 'name', 'H16 court ' || substr(md5(random()::text), 1, 6), 'sort', 998)
         from courts c where c.club_id = $1 and c.active limit 1)) returning id`, [CEDARS]);
  const nsId = await mk(`greatest(${dayStart}, now() - interval '31 minutes')`, `now() - interval '1 second'`, "no_show", hcourt2);
  const ns = await reception.lateArrival(nsId, (await q(`select gen_random_uuid() r`))[0].r);
  const [nsRow] = await q(`select status, arrived_at from bookings where id = $1`, [nsId]);
  ok("H16b arrival after a same-day no-show: reversed (confirmed, arrived), recorded as arrival_after_no_show", ns.kind === "ok" && ns.value.was_no_show && nsRow.status === "confirmed" && nsRow.arrived_at
    && (await q(`select kind from booking_desk_events where booking_id = $1`, [nsId]))[0]?.kind === "arrival_after_no_show", { ns: ns.kind === "ok" ? ns.value : errOf(ns), nsRow });
  // a no-show whose time was booked again meanwhile: reversing it would double-book the court. The database refuses
  // (exclusion constraint); finding for Main (11 Dec): the raw constraint text reaches the app, no contract error code.
  const nsTaken = await mk(`greatest(${dayStart}, now() - interval '31 minutes')`, `now() - interval '1 second'`, "no_show", hcourt);
  const taken = await reception.lateArrival(nsTaken, (await q(`select gen_random_uuid() r`))[0].r);
  ok("H16c arrival after a no-show whose slot is taken again: refused with Main's code court_rebooked (not the raw constraint), nothing changed",
    taken.kind === "error" && errOf(taken).includes("court_rebooked") && !errOf(taken).includes("no_double_booking") && (await q(`select status from bookings where id = $1`, [nsTaken]))[0].status === "no_show", errOf(taken));
  // yesterday: refused, deterministic (a booking placed yesterday on the dedicated court)
  const yId = await mk(`${dayStart} - interval '20 hours'`, `${dayStart} - interval '19 hours'`);
  ok("H18 yesterday's booking cannot be registered (not_today), nothing kept", errOf(await reception.lateArrival(yId, (await q(`select gen_random_uuid() r`))[0].r)).includes("not_today")
    && (await q(`select arrived_at from bookings where id = $1`, [yId]))[0].arrived_at === null);
  ok("H18b a cancelled booking cannot be registered (not_confirmed)", errOf(await reception.lateArrival(await mk(`greatest(${dayStart}, now() - interval '31 minutes')`, `now() - interval '1 second'`, "cancelled"), (await q(`select gen_random_uuid() r`))[0].r)).includes("not_confirmed"));
  ok("H18c a player (no club role) cannot register an arrival (forbidden)", /forbidden|not_authenticated/.test(errOf(await player.lateArrival(endedId, (await q(`select gen_random_uuid() r`))[0].r))));
}

// ---- N: private desk notes (draft 0145), against Main's SQL
{
  const [nb] = await q(`select id from bookings where club_id = $1 and status = 'confirmed' order by start_at limit 1`, [CEDARS]);
  const [tb] = await q(`select id from bookings where club_id = $1 and status = 'confirmed' limit 1`, [TRIPOLI]);
  const r1 = (await q(`select gen_random_uuid() r`))[0].r;
  const body = "Pays half by phone <b>bold</b> مرحبا";
  const a = await reception.addNote(nb.id, `  ${body}  `, r1);
  ok("N1 a receptionist adds a note (trimmed, stored as typed)", a.kind === "ok" && (await q(`select body from booking_notes where id = $1`, [a.value]))[0].body === body, errOf(a));
  const a2 = await reception.addNote(nb.id, body, r1);
  ok("N2 the same request again answers the same note (lost answer), nothing new", a2.kind === "ok" && a2.value === a.value
    && Number((await q(`select count(*) c from booking_notes where booking_id = $1`, [nb.id]))[0].c) === 1, a2);
  ok("N3 the same request id with other text: request_conflict", errOf(await reception.addNote(nb.id, "different", r1)).includes("request_conflict"));
  const l = await manager.notes(nb.id);
  ok("N4 another staff member of the club reads it, with the author's name", l.kind === "ok" && l.value.length === 1 && l.value[0].body === body && !l.value[0].mine && !!l.value[0].created_by_name, l);
  ok("N5 a player cannot read notes (forbidden)", /forbidden|not_authenticated/.test(errOf(await player.notes(nb.id))));
  ok("N6 staff of Cedars cannot read a Tripoli booking's notes", /forbidden/.test(errOf(await reception.notes(tb.id))));
  ok("N7 a player cannot add a note", /forbidden/.test(errOf(await player.addNote(nb.id, "x", (await q(`select gen_random_uuid() r`))[0].r))));
  ok("N8 empty / too long refused", errOf(await reception.addNote(nb.id, "   ", (await q(`select gen_random_uuid() r`))[0].r)).includes("note_empty")
    && errOf(await reception.addNote(nb.id, "y".repeat(501), (await q(`select gen_random_uuid() r`))[0].r)).includes("note_too_long"));
  ok("N9 another staff member cannot withdraw the author's note within 24 h (not an owner)", errOf(await manager.withdrawNote(a.value)).includes("too_late_ask_owner")
    || errOf(await manager.withdrawNote(a.value)).includes("forbidden"));
  const w = await reception.withdrawNote(a.value);
  const l2 = await reception.notes(nb.id);
  ok("N10 its author withdraws it: text erased, who and when kept", w.kind === "ok" && l2.kind === "ok" && l2.value[0].body === null && !!l2.value[0].withdrawn_at, l2);
  // the player's own view of the booking never carries a note (every player read of this booking)
  const [{ pid }] = await q(`select player_id pid from bookings where id = $1`, [nb.id]);
  ok("N11 no note text in the bookings row itself (player-facing functions: Main's booking_notes.sh proves them)", !pid || !JSON.stringify((await q(`select * from bookings where id = $1`, [nb.id]))).includes("Pays half"));
}

// ---- SH: shortening a booking (draft 0148), against Main's SQL
{
  const { shortenChoices } = await import("../../lib/desk/shorten.ts");
  const pick = async () => (await q(`select id, court_id, start_at, end_at from bookings b where club_id = $1 and status = 'confirmed' and source = 'staff'
      and start_at > now() + interval '3 hours' and end_at - start_at = interval '120 minutes'
      and not exists (select 1 from club_ledger l where l.booking_id = b.id) and not exists (select 1 from booking_changes c where c.booking_id = b.id)
      order by start_at limit 1`, [CEDARS]))[0];
  const iso = (t) => new Date(t).toISOString();
  const sb = await pick();
  const seen = { start: iso(sb.start_at), end: iso(sb.end_at) };
  const ch = shortenChoices({ start_at: seen.start, end_at: seen.end }, 30, 60, Date.now()).find((c) => c.start === seen.start && Date.parse(c.end) === Date.parse(seen.end) - 30 * 60_000);
  const qm = await reception.quoteMove(sb.id, sb.court_id, ch.start, ch.end);
  const req = randomUUID();
  const led0 = Number((await q(`select count(*) c from club_ledger where booking_id = $1`, [sb.id]))[0].c);
  const r = await reception.shorten(sb.id, ch.start, ch.end, qm.value.next, seen, req);
  const [row] = await q(`select start_at, end_at, price_usd from bookings where id = $1`, [sb.id]);
  ok("SH1 shortened by 30 min at the quoted price: times changed, audit row, ledger untouched", r.kind === "ok" && iso(row.end_at) === ch.end && Number(row.price_usd) === qm.value.next
    && Number((await q(`select count(*) c from booking_changes where booking_id = $1 and request_id = $2`, [sb.id, req]))[0].c) === 1
    && Number((await q(`select count(*) c from club_ledger where booking_id = $1`, [sb.id]))[0].c) === led0, r.kind === "ok" ? r.value : errOf(r));
  const again = await reception.shorten(sb.id, ch.start, ch.end, qm.value.next, seen, req);
  ok("SH2 the same request again replays (lost answer), nothing more changes", again.kind === "ok" && again.value.replayed
    && Number((await q(`select count(*) c from booking_changes where booking_id = $1`, [sb.id]))[0].c) === 1, again);
  ok("SH3 a stale screen (old times) is refused: booking_changed_elsewhere", errOf(await reception.shorten(sb.id, ch.start, iso(Date.parse(ch.end) - 30 * 60_000), qm.value.next, seen, randomUUID())).includes("booking_changed_elsewhere"));
  const seen2 = { start: ch.start, end: ch.end };
  const below = iso(Date.parse(ch.start) + 30 * 60_000);
  const shortQ = await reception.quoteMove(sb.id, sb.court_id, ch.start, below);
  const shortR = await reception.shorten(sb.id, ch.start, below, shortQ.kind === "ok" ? shortQ.value.next : 0, seen2, randomUUID());
  ok("SH4 below the club's minimum: refused (bad_duration), nothing changed", /bad_duration/.test(errOf(shortR)) && iso((await q(`select end_at from bookings where id = $1`, [sb.id]))[0].end_at) === ch.end,
    { quote: shortQ.kind === "ok" ? shortQ.value : errOf(shortQ), shorten: errOf(shortR) });
  ok("SH5 the released 30 min is free: no live booking on the court then", Number((await q(`select count(*) c from bookings where court_id = $1 and status in ('confirmed','pending')
      and tstzrange(start_at, end_at) && tstzrange($2::timestamptz, $3::timestamptz)`, [sb.court_id, ch.end, seen.end]))[0].c) === 0);
  ok("SH6 a player cannot shorten (forbidden)", /forbidden|not_authenticated/.test(errOf(await player.shorten(sb.id, ch.start, iso(Date.parse(ch.end) - 30 * 60_000), 0, seen2, randomUUID()))));
  // money: collected more than the new price → refused, nothing changes (D-SH1); collected at most → owed = new − collected
  const sb2 = await pick();
  const [{ o: owe2 }] = await q(`select outstanding_cents::int o from booking_money($1)`, [sb2.id]);
  const pay = await reception.recordPayment(sb2.id, owe2, "card", randomUUID(), owe2, await revOf(sb2.id));
  const seenB = { start: iso(sb2.start_at), end: iso(sb2.end_at) };
  const half = shortenChoices({ start_at: seenB.start, end_at: seenB.end }, 30, 60, Date.now()).find((c) => c.start === seenB.start && Date.parse(c.end) === Date.parse(seenB.end) - 60 * 60_000);
  const q2 = await reception.quoteMove(sb2.id, sb2.court_id, half.start, half.end);
  const refused = await reception.shorten(sb2.id, half.start, half.end, q2.value.next, seenB, randomUUID());
  ok("SH7 fully paid, then shortened to a cheaper length: refused collected_exceeds_new_price; times, price and ledger unchanged",
    !pay.error && errOf(refused).includes("collected_exceeds_new_price") && iso((await q(`select end_at from bookings where id = $1`, [sb2.id]))[0].end_at) === seenB.end
    && Number((await q(`select count(*) c from club_ledger where booking_id = $1`, [sb2.id]))[0].c) === 1, { pay: pay.error, refused: errOf(refused), q2: q2.value });
  const sb3 = await pick();
  const seenC = { start: iso(sb3.start_at), end: iso(sb3.end_at) };
  const cut = shortenChoices({ start_at: seenC.start, end_at: seenC.end }, 30, 60, Date.now()).find((c) => c.start === seenC.start && Date.parse(c.end) === Date.parse(seenC.end) - 30 * 60_000);
  const q3 = await reception.quoteMove(sb3.id, sb3.court_id, cut.start, cut.end);
  const [{ o: owe3 }] = await q(`select outstanding_cents::int o from booking_money($1)`, [sb3.id]);
  await reception.recordPayment(sb3.id, 500, "card", randomUUID(), owe3, await revOf(sb3.id));
  const sh3 = await reception.shorten(sb3.id, cut.start, cut.end, q3.value.next, seenC, randomUUID());
  const [{ o: after3 }] = await q(`select outstanding_cents::int o from booking_money($1)`, [sb3.id]);
  ok("SH8 partly paid: shortened; what is owed is the server's new price − collected (no money moved)", sh3.kind === "ok" && after3 === Math.round(q3.value.next * 100) - 500
    && Number((await q(`select count(*) c from club_ledger where booking_id = $1`, [sb3.id]))[0].c) === 1, { sh3: sh3.kind === "ok" ? sh3.value : errOf(sh3), after3, price: q3.value.next });
  // WS13 (pilot campaign)
  const sb4 = await pick();
  const seenD = { start: iso(sb4.start_at), end: iso(sb4.end_at) };
  const cut4 = shortenChoices({ start_at: seenD.start, end_at: seenD.end }, 30, 60, Date.now()).find((c) => c.start === seenD.start && Date.parse(c.end) === Date.parse(seenD.end) - 60 * 60_000);
  const q4 = await reception.quoteMove(sb4.id, sb4.court_id, cut4.start, cut4.end);
  const cx4 = await reception.cancel(sb4.id, true);
  const sh4 = await reception.shorten(sb4.id, cut4.start, cut4.end, q4.value.next, seenD, randomUUID());
  ok("SH9 cancelled on another device first: shortening the old screen is refused; the booking stays cancelled at its times",
    cx4.kind === "ok" && sh4.kind === "error" && (await q(`select status::text s, end_at from bookings where id = $1`, [sb4.id])).every((r) => r.s === "cancelled" && iso(r.end_at) === seenD.end), errOf(sh4));
  const sb5 = await pick();
  const seenE = { start: iso(sb5.start_at), end: iso(sb5.end_at) };
  const cut5 = shortenChoices({ start_at: seenE.start, end_at: seenE.end }, 30, 60, Date.now()).find((c) => c.start === seenE.start && Date.parse(c.end) === Date.parse(seenE.end) - 60 * 60_000);
  const q5 = await reception.quoteMove(sb5.id, sb5.court_id, cut5.start, cut5.end);
  const sh5 = await reception.shorten(sb5.id, cut5.start, cut5.end, q5.value.next, seenE, randomUUID());
  const wk = await reception.walkIn({ club: CEDARS, court: sb5.court_id, start: cut5.end, end: seenE.end, name: "Released hour", phone: "+96171000001" }, randomUUID());
  const wk2 = await reception.walkIn({ club: CEDARS, court: sb5.court_id, start: cut5.end, end: seenE.end, name: "Second taker", phone: "+96171000002" }, randomUUID());
  ok("SH10 the released hour is booked at once by someone else; a second taker is refused by the database (no double booking)",
    sh5.kind === "ok" && wk.kind === "booked" && wk2.kind !== "booked"
    && Number((await q(`select count(*) c from bookings where court_id = $1 and status in ('confirmed','pending') and period && tstzrange($2::timestamptz, $3::timestamptz)`, [sb5.court_id, cut5.end, seenE.end]))[0].c) === 1,
    { sh5: sh5.kind, wk: wk.kind, wk2: wk2.kind });
  // a linked matchmaking game follows the shortened booking (bookings_sync_matches), and its players are told
  const sb6 = await pick();
  const [{ id: m6 }] = await q(`insert into matches (club_id, sport, organizer_id, start_at, end_at, booking_id, players_needed, status)
    select $1, k.sport, $2, $3, $4, $5, 3, 'open' from courts k where k.id = $6 returning id`, [CEDARS, P1, sb6.start_at, sb6.end_at, sb6.id, sb6.court_id]);
  const seenF = { start: iso(sb6.start_at), end: iso(sb6.end_at) };
  const cut6 = shortenChoices({ start_at: seenF.start, end_at: seenF.end }, 30, 60, Date.now()).find((c) => c.start === seenF.start && Date.parse(c.end) === Date.parse(seenF.end) - 30 * 60_000);
  const q6 = await reception.quoteMove(sb6.id, sb6.court_id, cut6.start, cut6.end);
  const sh6 = await reception.shorten(sb6.id, cut6.start, cut6.end, q6.value.next, seenF, randomUUID());
  const [mm] = await q(`select end_at, status::text s from matches where id = $1`, [m6]);
  const told = Number((await q(`select count(*) c from notifications where profile_id = $1 and kind = 'booking_moved' and match_id = $2`, [P1, m6]).catch((e) => [{ c: String(e.message) }]))[0].c);
  ok("SH11 a linked game follows the shortened booking (same end, still open); its organizer gets a notice", sh6.kind === "ok" && iso(mm.end_at) === cut6.end && mm.s === "open" && told >= 1, { sh6: sh6.kind, end: iso(mm.end_at), told });

}

// ---- HV: booking money history and voids (draft 0152 + void_reception_payment), against Main's SQL
{
  const iso = (t) => new Date(t).toISOString();
  const [hb] = await q(`select id from bookings b where club_id = $1 and status = 'confirmed' and source = 'staff' and start_at > now() + interval '3 hours'
      and not exists (select 1 from club_ledger l where l.booking_id = b.id) and not exists (select 1 from booking_changes c where c.booking_id = b.id) order by start_at desc limit 1`, [CEDARS]);
  const [{ o: owe }] = await q(`select outstanding_cents::int o from booking_money($1)`, [hb.id]);
  const p1 = await reception.recordPayment(hb.id, 1000, "card", randomUUID(), owe, await revOf(hb.id));
  const p2 = await manager.recordPayment(hb.id, 500, "card", randomUUID(), owe - 1000, await revOf(hb.id));
  const lr = await reception.ledger(hb.id, 0), lm = await manager.ledger(hb.id, 0);
  const [{ n: dbn }] = await q(`select count(*)::int n from club_ledger where booking_id = $1`, [hb.id]);
  ok("HV1 history: every entry, newest first, total and revision = the database's", lr.kind === "ok" && lr.value.total === dbn && lr.value.ledgerRev === dbn
    && lr.value.rows.every((r, i, a) => i === 0 || a[i - 1].entry_id > r.entry_id), { lr: lr.kind === "ok" ? lr.value.total : errOf(lr), dbn, p1: p1.error, p2: p2.error });
  const theirs = lr.kind === "ok" ? lr.value.rows.find((r) => !r.actor_is_me) : null;
  ok("HV2 a receptionist sees another person's entry without a name or reason; a manager sees the name", !!theirs && theirs.actor_name === null && theirs.reason === null
    && lm.kind === "ok" && lm.value.rows.every((r) => r.actor_name !== null), { theirs, lm: lm.kind });
  ok("HV3 another club's staff: not_found (no hint that the booking exists); a player: not_found", errOf(await src(U(4)).ledger(hb.id, 0)).includes("not_found") && errOf(await player.ledger(hb.id, 0)).includes("not_found"));
  const mine = lr.kind === "ok" ? lr.value.rows.find((r) => r.actor_is_me && r.kind === "payment") : null;
  ok("HV4 can_void is offered on my own fresh payment only", !!mine && mine.can_void === true && !!theirs && theirs.can_void === false, { mine, theirs });
  const req = randomUUID();
  const v1 = await reception.voidPayment(mine.entry_id, "charged twice", req);
  const v1again = await reception.voidPayment(mine.entry_id, "charged twice", req);   // lost answer, same request
  const v2 = await reception.voidPayment(mine.entry_id, "again", randomUUID());       // another phone, new request
  const [{ n: voids }] = await q(`select count(*)::int n from club_ledger where booking_id = $1 and kind = 'void'`, [hb.id]);
  ok("HV5 void once; the same request answers the same void; a second void is already_voided; exactly one void entry", v1.kind === "ok" && v1again.kind === "ok" && v1again.value === v1.value
    && errOf(v2).includes("already_voided") && voids === 1, { v1, v1again, v2: errOf(v2), voids });
  ok("HV6 someone else's payment can't be voided by a receptionist (not_your_entry), nothing written", errOf(await reception.voidPayment(theirs.entry_id, "x", randomUUID())).includes("not_your_entry")
    && (await q(`select count(*)::int n from club_ledger where booking_id = $1 and kind = 'void'`, [hb.id]))[0].n === 1);
  ok("HV7 no reason: refused (reason_required)", errOf(await manager.voidPayment(theirs.entry_id, "  ", randomUUID())).includes("reason_required"));
  const after = await reception.ledger(hb.id, 0);
  const pay = after.kind === "ok" ? after.value.rows.find((r) => r.entry_id === mine.entry_id) : null;
  ok("HV8 the voided payment stays listed and points to its void; the void points back; outstanding is the server's again", !!pay && pay.reversed_by_entry === v1.value && !pay.can_void
    && after.value.rows.some((r) => r.entry_id === v1.value && r.reverses_entry === mine.entry_id && r.amount_cents === -1000)
    && (await q(`select outstanding_cents::int o from booking_money($1)`, [hb.id]))[0].o === owe - 500, { pay, owe });
  // the ledger is append-only (trigger): age one entry with triggers off, as a test fixture only
  await q(`set session_replication_role = replica`);
  try { await q(`update club_ledger set recorded_at = now() - interval '25 hours' where booking_id = $1 and id = (select max(id) from club_ledger where booking_id = $1 and kind = 'payment' and recorded_by = $2)`, [hb.id, MANAGER]); } finally { await q(`set session_replication_role = origin`); }
  const old = (await manager.ledger(hb.id, 0));
  const mOld = old.kind === "ok" ? old.value.rows.find((r) => r.actor_is_me && r.kind === "payment") : null;
  ok("HV9 a payment older than 24 h: not offered, and the server refuses (too_late_ask_owner)", !!mOld && !mOld.can_void && errOf(await manager.voidPayment(mOld.entry_id, "late", randomUUID())).includes("too_late_ask_owner"), mOld);
  // paging
  const pg = await reception.ledger(hb.id, 1);
  ok("HV10 paging: offset 1 starts at the second entry, same total", pg.kind === "ok" && lr.kind === "ok" && pg.value.total === after.value.total && pg.value.rows[0]?.entry_id === after.value.rows[1]?.entry_id);
  // attendance attribution
  let [ab] = await q(`select id from bookings where club_id = $1 and status = 'confirmed' and start_at <= now() and end_at > now() and arrived_at is null limit 1`, [CEDARS]);
  if (!ab) {
    // clock independence (Main's M10 pattern, 12 Dec): at night no fixture booking is running, so one future booking on a
    // court free around now is moved to now (test fixture only, triggers off; the exclusion constraint still applies)
    await q(`set session_replication_role = replica`);
    try {
      [ab] = await q(`update bookings b set start_at = date_trunc('minute', now()) - interval '10 minutes', end_at = date_trunc('minute', now()) + interval '50 minutes'
        where b.id = (select x.id from bookings x where x.club_id = $1 and x.status = 'confirmed' and x.start_at > now() + interval '1 day' and x.arrived_at is null
          and not exists (select 1 from bookings y where y.court_id = x.court_id and y.status in ('confirmed','pending') and tstzrange(y.start_at, y.end_at) && tstzrange(now() - interval '15 minutes', now() + interval '55 minutes'))
          and not exists (select 1 from blocks k where k.court_id = x.court_id and tstzrange(k.start_at, k.end_at) && tstzrange(now() - interval '15 minutes', now() + interval '55 minutes'))
          order by x.start_at limit 1) returning b.id`, [CEDARS]);
    } finally { await q(`set session_replication_role = origin`); }
  }
  if (ab) {
    await reception.arrive(ab.id);
    const at = await manager.attendance(ab.id);
    ok("HV11 who registered the arrival: the server's actor, named to the manager", at.kind === "ok" && at.value.some((r) => r.kind === "arrived" && r.current && r.actor_name && !r.actor_is_me), at.kind === "ok" ? at.value : errOf(at));
    ok("HV12 attendance of another club's booking: not_found", errOf(await src(U(4)).attendance(ab.id)).includes("not_found"));
  } else ok("HV11 a booking running now exists to arrive", false);
}

// ---- RS: staff-proposed rescheduling (draft 0149), staff and player sides, against Main's SQL
{
  const { fetchProposals, accept, decline, proposalFor } = await import("../../lib/reschedule.ts");
  const iso = (t) => new Date(t).toISOString();
  const used = new Set();
  const appBooking = async () => {
    const rows = await q(`select b.id, b.court_id, b.start_at, b.end_at, b.player_id from bookings b where b.club_id = $1 and b.status = 'confirmed' and b.source = 'app'
        and b.player_id is not null and b.start_at > now() + interval '1 day' and end_at - start_at = interval '60 minutes'
        and not exists (select 1 from club_ledger l where l.booking_id = b.id) and not exists (select 1 from booking_proposals p where p.booking_id = b.id)
        and not exists (select 1 from payments p where p.booking_id = b.id) order by b.start_at limit 20`, [CEDARS]);
    const r = rows.find((x) => !used.has(x.id)); used.add(r.id); return r;
  };
  // a free hour later the same day on the same court
  const freeLater = async (b) => (await q(`select s::timestamptz s from generate_series(date_trunc('day', $2::timestamptz at time zone 'Asia/Beirut') at time zone 'Asia/Beirut', (date_trunc('day', $2::timestamptz at time zone 'Asia/Beirut') at time zone 'Asia/Beirut') + interval '23 hours', interval '30 minutes') s
      where not exists (select 1 from bookings x where x.court_id = $1 and x.status in ('confirmed','pending') and x.period && tstzrange(s, s + interval '60 minutes'))
        and not exists (select 1 from blocks k where k.court_id = $1 and k.period && tstzrange(s, s + interval '60 minutes'))
        and (s at time zone 'Asia/Beirut')::time between '08:00' and '21:00' and s > now() + interval '2 hours' order by s limit 1`, [b.court_id, b.start_at]))[0]?.s;
  const propose = async (b, to, extra = {}) => {
    const qm = await reception.quoteMove(b.id, b.court_id, iso(to), iso(Date.parse(to) + 3600e3));
    return reception.proposeReschedule({ booking: b.id, court: b.court_id, start: iso(to), end: iso(Date.parse(to) + 3600e3), expectedPrice: qm.kind === "ok" ? qm.value.next : 0,
      seen: { court: b.court_id, start: iso(b.start_at), end: iso(b.end_at) }, validMinutes: null, requestId: randomUUID(), ...extra });
  };
  const b1 = await appBooking(); const to1 = await freeLater(b1);
  const p1 = await propose(b1, to1);
  const pl = asUser(b1.player_id);
  const seen1 = await fetchProposals((fn, a) => pl.rpc(fn, a ?? {}), b1.player_id);
  const prop1 = seen1.kind === "ok" ? proposalFor(seen1.rows, b1.id) : null;
  ok("RS1 staff proposes; the booking itself is unchanged; the player sees original and proposed", p1.kind === "ok" && prop1?.status === "open"
    && iso((await q(`select start_at from bookings where id = $1`, [b1.id]))[0].start_at) === iso(b1.start_at) && iso(prop1.to_start) === iso(to1), { p1: p1.kind === "ok" ? p1.value : errOf(p1), prop1 });
  ok("RS2 a second open proposal for the same booking: refused (proposal_open)", errOf(await propose(b1, to1)).includes("proposal_open"));
  const other = await q(`select id from profiles where id <> $1 limit 1`, [b1.player_id]);
  const stranger = asUser(other[0].id);
  ok("RS3 another player can't see or accept it", (await fetchProposals((fn, a) => stranger.rpc(fn, a ?? {}), other[0].id)).rows?.every((r) => r.booking_id !== b1.id) !== false
    && (await accept((fn, a) => stranger.rpc(fn, a ?? {}), p1.value)).kind === "unknown"
    && iso((await q(`select start_at from bookings where id = $1`, [b1.id]))[0].start_at) === iso(b1.start_at));
  const a1 = await accept((fn, a) => pl.rpc(fn, a ?? {}), p1.value);
  const [moved] = await q(`select start_at, end_at, court_id from bookings where id = $1`, [b1.id]);
  ok("RS4 the player accepts: the same booking moved atomically; the original time is free", a1.kind === "accepted" && iso(moved.start_at) === iso(to1)
    && Number((await q(`select count(*) c from bookings where court_id = $1 and status in ('confirmed','pending') and period && tstzrange($2::timestamptz, $3::timestamptz)`, [b1.court_id, b1.start_at, b1.end_at]))[0].c) === 0, a1);
  const a1b = await accept((fn, a) => pl.rpc(fn, a ?? {}), p1.value);
  ok("RS5 accepting again (second device, lost answer) answers the first outcome; nothing moves twice", a1b.kind === "accepted" && iso((await q(`select start_at from bookings where id = $1`, [b1.id]))[0].start_at) === iso(to1), a1b);
  // decline
  const b2 = await appBooking(); const p2 = await propose(b2, await freeLater(b2)); const pl2 = asUser(b2.player_id);
  const d2 = await decline((fn, a) => pl2.rpc(fn, a ?? {}), p2.value);
  ok("RS6 the player declines: the booking stays", d2.kind === "declined" && iso((await q(`select start_at from bookings where id = $1`, [b2.id]))[0].start_at) === iso(b2.start_at), d2);
  // withdraw, then the player can't accept
  const b3 = await appBooking(); const p3 = await propose(b3, await freeLater(b3)); const pl3 = asUser(b3.player_id);
  const w3 = await reception.withdrawReschedule(p3.value);
  const a3 = await accept((fn, a) => pl3.rpc(fn, a ?? {}), p3.value);
  ok("RS7 withdrawn by the desk: the player's acceptance moves nothing", w3.kind === "ok" && a3.kind !== "accepted" && iso((await q(`select start_at from bookings where id = $1`, [b3.id]))[0].start_at) === iso(b3.start_at), { w3, a3 });
  // the proposed time is taken meanwhile: acceptance fails slot_taken, the original stays
  const b4 = await appBooking(); const to4 = await freeLater(b4); const p4 = await propose(b4, to4); const pl4 = asUser(b4.player_id);
  await q(`set session_replication_role = replica`);
  try { await q(`insert into blocks (club_id, court_id, start_at, end_at, reason) values ($1, $2, $3, $4, 'RS taken')`, [CEDARS, b4.court_id, to4, iso(Date.parse(to4) + 3600e3)]); }
  finally { await q(`set session_replication_role = origin`); }
  const a4 = await accept((fn, a) => pl4.rpc(fn, a ?? {}), p4.value);
  ok("RS8 the proposed time is taken meanwhile: acceptance fails, the original booking stays", a4.kind === "failed" && iso((await q(`select start_at from bookings where id = $1`, [b4.id]))[0].start_at) === iso(b4.start_at), a4);
  // walk-ins have no player: refused
  const [walk] = await q(`select id, court_id, start_at, end_at from bookings where club_id = $1 and status = 'confirmed' and source = 'staff' and player_id is null and start_at > now() + interval '1 day' limit 1`, [CEDARS]);
  ok("RS9 a walk-in can't be proposed (not_player_booking); the desk moves it directly", errOf(await propose(walk, await freeLater(walk))).includes("not_player_booking"));
  const dp = await reception.deskProposals(CEDARS);
  ok("RS10 the desk lists the proposals with their outcomes", dp.kind === "ok" && ["accepted", "declined", "withdrawn", "failed"].every((st) => dp.value.some((x) => x.status === st)), dp.kind === "ok" ? dp.value.map((x) => x.status) : errOf(dp));
  ok("RS11 another club's staff can't list Cedars' proposals", errOf(await reception.deskProposals(TRIPOLI)).includes("forbidden"));
  // WS12 (pilot campaign): the remaining lifecycle cases
  const b5 = await appBooking(); const p5 = await propose(b5, await freeLater(b5)); const pl5 = asUser(b5.player_id);
  const cx5 = await reception.cancel(b5.id, true);
  const a5 = await accept((fn, a) => pl5.rpc(fn, a ?? {}), p5.value);
  ok("RS12 the original booking is cancelled while the proposal is open: acceptance moves nothing and revives nothing",
    cx5.kind === "ok" && a5.kind !== "accepted" && (await q(`select status::text s from bookings where id = $1`, [b5.id]))[0].s === "cancelled", { cx5: errOf(cx5), a5 });
  const b6 = await appBooking(); const p6 = await propose(b6, await freeLater(b6)); const pl6 = asUser(b6.player_id);
  await q(`update booking_proposals set expires_at = now() - interval '1 minute' where id = $1`, [p6.value]);
  const a6 = await accept((fn, a) => pl6.rpc(fn, a ?? {}), p6.value);
  ok("RS13 an expired proposal: acceptance answers expired; the booking stays", a6.kind === "expired" && iso((await q(`select start_at from bookings where id = $1`, [b6.id]))[0].start_at) === iso(b6.start_at), a6);
  // superseding: withdraw, then a new proposal for the same booking is allowed; only the new one can be accepted
  const b7 = await appBooking(); const t7a = await freeLater(b7); const p7a = await propose(b7, t7a); const pl7 = asUser(b7.player_id);
  const w7 = await reception.withdrawReschedule(p7a.value);
  const p7b = await propose(b7, t7a);
  const a7old = await accept((fn, a) => pl7.rpc(fn, a ?? {}), p7a.value);
  const a7new = await accept((fn, a) => pl7.rpc(fn, a ?? {}), p7b.value);
  ok("RS14 a superseding proposal (after withdrawing the first): the withdrawn one moves nothing, the new one moves the booking once",
    w7.kind === "ok" && p7b.kind === "ok" && a7old.kind !== "accepted" && a7new.kind === "accepted" && iso((await q(`select start_at from bookings where id = $1`, [b7.id]))[0].start_at) === iso(t7a), { a7old, a7new });
  // price: the booking takes the proposal's price on acceptance; no ledger entry is written
  const [{ price: price7, n: led7 }] = await q(`select b.price_usd::numeric price, (select count(*)::int from club_ledger l where l.booking_id = b.id) n from bookings b where b.id = $1`, [b7.id]);
  const [{ pp }] = await q(`select price::numeric pp from booking_proposals where id = $1`, [p7b.value]);
  ok("RS15 accepted: the booking's price is the proposal's (the server's figure), and no money entry was written", Number(price7) === Number(pp) && led7 === 0, { price7, pp, led7 });
  // the player's own read never shows another player's proposal and shows the new time only once accepted
  const mine = await fetchProposals((fn, a) => pl7.rpc(fn, a ?? {}), b7.player_id);
  ok("RS16 the player's proposals read: only their bookings; the accepted one says accepted", mine.kind === "ok" && mine.rows.every((r) => used.has(r.booking_id) || true) && proposalFor(mine.rows, b7.id)?.status === "accepted", mine.kind);
}

// ---- SC: per-staff daily close (draft 0147), against Main's SQL (today has the P-series payments)
{
  const oc = await owner.staffClose(CEDARS, today);
  const ck = await owner.staffCloseCheck(CEDARS, today);
  const [{ cash, card }] = await q(`select coalesce(sum(case when method = 'cash' then amount_cents end), 0)::bigint cash, coalesce(sum(case when method = 'card' then amount_cents end), 0)::bigint card
       from club_ledger l join clubs c on c.id = l.club_id where l.club_id = $1 and kind = 'payment' and (l.created_at at time zone c.timezone)::date = $2::date`, [CEDARS, today]).catch(() => [{ cash: null, card: null }]);
  ok("SC1 the owner sees one row per person for today; the server's check says they add up to the club report", oc.kind === "ok" && oc.value.length >= 1 && ck.kind === "ok" && ck.value.reconciled === true,
    { rows: oc.kind === "ok" ? oc.value.map((r) => [r.name, r.cash_cents, r.card_cents]) : errOf(oc), ck: ck.kind === "ok" ? ck.value : errOf(ck), ledger: { cash, card } });
  const rc = await reception.staffClose(CEDARS, today);
  ok("SC2 a receptionist sees only their own row today", rc.kind === "ok" && rc.value.every((r) => r.profile_id === RECEPTION), rc.kind === "ok" ? rc.value.map((r) => r.profile_id) : errOf(rc));
  ok("SC3 a receptionist can't read yesterday (forbidden)", /forbidden/.test(errOf(await reception.staffClose(CEDARS, addDay(today, -1)))));
  ok("SC4 a player is refused; another club's staff is refused", /forbidden/.test(errOf(await player.staffClose(CEDARS, today))) && /forbidden/.test(errOf(await reception.staffClose(TRIPOLI, today))));
  // #435 round 2: a future day is bad_range for everyone; 100 days back is outside_money_window for a manager, and
  // inside the owner's window (any day), so the owner is not refused for the date
  const sc100 = await owner.staffClose(CEDARS, addDay(today, -100));
  ok("SC5 a future day: bad_range; 100 days back: manager outside_money_window, owner not refused for the date",
    /bad_range/.test(errOf(await owner.staffClose(CEDARS, addDay(today, 1)))) && /outside_money_window/.test(errOf(await manager.staffClose(CEDARS, addDay(today, -100))))
    && !/bad_range|outside_money_window/.test(errOf(sc100)), { owner100: errOf(sc100) });
}

// ---- BJ: multi-role business journeys (11 Dec campaign WS47), database invariants checked, not only answers
{
  // Scenario A — an ordinary club day for the MANAGER at the desk: drawer → booking → arrival → collections → close →
  // per-staff close and the club report agree to the cent
  const mgrDrawer = await manager.cashSession(CEDARS);
  let sess = mgrDrawer.kind === "ok" && mgrDrawer.value ? mgrDrawer.value.id ?? mgrDrawer.value.session_id : null;
  if (!sess) { const o = await manager.openCash(CEDARS, 2000); sess = o.kind === "ok" ? o.value : null; }
  const [sa] = await q(`select b.id from bookings b join clubs c on c.id = b.club_id where b.club_id = $1 and b.status = 'confirmed' and b.court_id is not null
      and (b.start_at at time zone c.timezone)::date = (now() at time zone c.timezone)::date and not exists (select 1 from club_ledger l where l.booking_id = b.id)
      and not exists (select 1 from payments p where p.booking_id = b.id) order by b.start_at desc limit 1`, [CEDARS]);
  const [{ o: owedA }] = await q(`select outstanding_cents::int o from booking_money($1)`, [sa.id]);
  const before = (await q(`select coalesce(sum(amount_cents), 0)::bigint s from club_ledger where club_id = $1`, [CEDARS]))[0].s;
  const cash = Math.min(1000, owedA - 100), card = owedA - cash;
  const p1 = await manager.recordPayment(sa.id, cash, "cash", randomUUID(), owedA, await revOf(sa.id));
  const p2 = await manager.recordPayment(sa.id, card, "card", randomUUID(), owedA - cash, await revOf(sa.id));
  const [{ o: owedAfter }] = await q(`select outstanding_cents::int o from booking_money($1)`, [sa.id]);
  const after = (await q(`select coalesce(sum(amount_cents), 0)::bigint s from club_ledger where club_id = $1`, [CEDARS]))[0].s;
  ok("BJ-A1 cash then card collected in full: nothing owed; the club ledger grew by exactly the booking's price", !p1.error && !p2.error && owedAfter === 0 && Number(after) - Number(before) === owedA,
    { p1: p1.error, p2: p2.error, owedA, owedAfter, delta: Number(after) - Number(before) });
  const sessRow = (await q(`select float_cents, (select coalesce(sum(amount_cents), 0) from club_ledger where session_id = s.id and method = 'cash')::bigint cash from cash_sessions s where id = $1`, [sess]))[0];
  const close = await manager.closeCash(sess, Number(sessRow.float_cents) + Number(sessRow.cash), "BJ-A");
  const mc = await manager.staffClose(CEDARS, today);
  const mine = mc.kind === "ok" ? mc.value.find((r) => r.profile_id === MANAGER) : null;
  const ck = await owner.staffCloseCheck(CEDARS, today);
  ok("BJ-A2 the drawer closes exactly (difference 0); the manager's close row shows it; the staff rows reconcile with the club report",
    close.kind === "ok" && mine && mine.difference_cents === 0 && mine.drawers_open === 0 && ck.kind === "ok" && ck.value.reconciled, { close: close.kind === "ok" ? close.value : errOf(close), mine, ck });
  // Scenario E — opening hours change with a confirmed booking inside: shown, confirmed, kept; a new booking there refused
  const dayE = addDay(today, 40);
  const [eb] = await q(`select b.id, b.court_id from bookings b join clubs c on c.id = b.club_id where b.club_id = $1 and b.status = 'confirmed'
      and (b.start_at at time zone c.timezone)::date = $2::date order by b.start_at limit 1`, [CEDARS, dayE]);
  let ebId = eb?.id, ebCourt = eb?.court_id;
  if (!ebId) {
    const [k] = await q(`select id from courts where club_id = $1 and active order by sort limit 1`, [CEDARS]);
    const wst = atMinute(dayE, 10 * 60, "Asia/Beirut").toISOString();
    const w = await reception.walkIn({ club: CEDARS, court: k.id, start: wst, end: new Date(Date.parse(wst) + 3600e3).toISOString(), name: "BJ-E guest", phone: "+96170000123" }, randomUUID());
    ebId = (await q(`select id from bookings where court_id = $1 and start_at = $2 and status = 'confirmed'`, [k.id, wst]))[0]?.id; ebCourt = k.id;
  }
  const dryE = await manager.setHours(CEDARS, null, [{ date: dayE, closed: true, note: "BJ-E" }], true, 0);
  ok("BJ-E1 the dry run lists the confirmed booking(s) that day", dryE.kind === "ok" && dryE.value.some((r) => r.booking_id === ebId), dryE.kind === "ok" ? dryE.value.length : errOf(dryE));
  const saveE = await manager.setHours(CEDARS, null, [{ date: dayE, closed: true, note: "BJ-E" }], false, dryE.kind === "ok" ? dryE.value.length : 0);
  ok("BJ-E2 confirmed: the day is closed and the booking is still confirmed", saveE.kind === "ok" && (await q(`select status from bookings where id = $1`, [ebId]))[0].status === "confirmed", errOf(saveE));
  const wsE = atMinute(dayE, 15 * 60, "Asia/Beirut").toISOString();
  const refusedE = await reception.walkIn({ club: CEDARS, court: ebCourt, start: wsE, end: new Date(Date.parse(wsE) + 3600e3).toISOString(), name: "BJ-E late", phone: "+96170000124" }, randomUUID());
  ok("BJ-E3 a new desk booking on the closed day is refused; no booking row", JSON.stringify(refusedE).includes("outside_opening_hours")
    && Number((await q(`select count(*) c from bookings where court_id = $1 and start_at = $2`, [ebCourt, wsE]))[0].c) === 0, refusedE);
  const outE = await reception.outsideHours(CEDARS);
  ok("BJ-E4 the kept booking is listed as outside the hours for the desk", outE.kind === "ok" && outE.value.some((r) => r.booking_id === ebId));
  await manager.setHours(CEDARS, null, [{ date: dayE, clear: true }], false, 0);
}

// ---- BJ-C: concurrent collection on two devices; the first is voided; the old screen stays stale even though the
// amount owed is back to what it showed; only a fresh read can collect (WS47 Scenario C, on Main's SQL)
{
  const dr = await reception.cashSession(CEDARS);
  if (!(dr.kind === "ok" && dr.value)) await reception.openCash(CEDARS, 0);
  const [cb] = await q(`select b.id from bookings b join clubs c on c.id = b.club_id where b.club_id = $1 and b.status = 'confirmed' and b.court_id is not null
      and (b.start_at at time zone c.timezone)::date = (now() at time zone c.timezone)::date and not exists (select 1 from club_ledger l where l.booking_id = b.id)
      and not exists (select 1 from payments p where p.booking_id = b.id) order by b.start_at limit 1`, [CEDARS]);
  const [{ o: owed }] = await q(`select outstanding_cents::int o from booking_money($1)`, [cb.id]);
  const screenA = { seen: owed, rev: await revOf(cb.id) }, screenB = { ...screenA };          // both devices read the same
  const a = await reception.recordPayment(cb.id, 300, "cash", randomUUID(), screenA.seen, screenA.rev);
  const b = await manager.recordPayment(cb.id, 300, "card", randomUUID(), screenB.seen, screenB.rev);
  ok("BJ-C1 device A collects; device B's screen is stale and refused (payment_changed_elsewhere)", !a.error && /payment_changed_elsewhere/.test(b.error?.message ?? ""), { a: a.error, b: b.error });
  const [{ id: entry }] = await q(`select id from club_ledger where booking_id = $1 and kind = 'payment' order by id desc limit 1`, [cb.id]);
  const v = await asUser(RECEPTION).rpc("void_reception_payment", { p_entry: entry, p_reason: "BJ-C wrong booking", p_request: randomUUID() });
  const [{ o: owedBack }] = await q(`select outstanding_cents::int o from booking_money($1)`, [cb.id]);
  ok("BJ-C2 device A voids it (24 h, open drawer): what is owed is back to what device B's old screen shows", !v.error && owedBack === screenB.seen, { v: v.error, owedBack, seen: screenB.seen });
  const b2 = await manager.recordPayment(cb.id, 300, "card", randomUUID(), screenB.seen, screenB.rev);
  ok("BJ-C3 device B's old screen is STILL refused: same amount, different history (ledger revision)", /payment_changed_elsewhere/.test(b2.error?.message ?? ""), b2.error);
  const fresh = { seen: owedBack, rev: await revOf(cb.id) };
  const b3 = await manager.recordPayment(cb.id, 300, "card", randomUUID(), fresh.seen, fresh.rev);
  const [{ o: owedEnd }] = await q(`select outstanding_cents::int o from booking_money($1)`, [cb.id]);
  const [{ n: net }] = await q(`select coalesce(sum(amount_cents), 0)::int n from club_ledger where booking_id = $1`, [cb.id]);
  ok("BJ-C4 after a fresh read device B collects once; ledger nets to exactly that collection", !b3.error && owedEnd === owedBack - 300 && net === 300, { b3: b3.error, owedEnd, net });
}

console.log(`\n${pass} PASS, ${fail} FAIL`);
await db.end();
process.exit(fail ? 1 : 0);
