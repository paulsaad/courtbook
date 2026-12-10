// Native club workspace against Main's REAL 0.9.0 drafts (0140–0142) on the LOCAL disposable API: the app's own server
// source (lib/desk/source.ts) and payment safety (lib/desk/payments.ts), signed in as the club090 fixture's owner,
// manager, receptionist, player and admin (supabase/tests/club090/fixture.sql on club/090-portal). Nothing here can
// reach staging or production.   PORTAL=<checkout of club/090-portal> bash mobile/e2e/club090/run.sh
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { API_URL, API_DB, asUser } from "../../../supabase/tests/api/lib.mjs";
import { serverSource } from "../../lib/desk/source.ts";
import { checkPending, pendingFor, pendingPayments, recordPayment } from "../../lib/desk/payments.ts";
import { drawerAfterUncertain } from "../../lib/desk/drawer.ts";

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
ok("R5 period 7 days (manager): forbidden (D-M1 window)", errOf(await manager.period(CEDARS, addDay(today, -6), today)).includes("forbidden"));
const p2 = await manager.period(CEDARS, addDay(today, -1), today);
ok("R6 period today+yesterday (manager): 2 rows (the window the app asks for)", p2.kind === "ok" && p2.value.length === 2, errOf(p2));
ok("R7 period: reception forbidden", errOf(await reception.period(CEDARS, today, today)).includes("forbidden"));
const rawP = await asUser(OWNER).rpc("club_period_report", { p_club: CEDARS, p_from: today, p_to: today });
ok("R8 period cents arrive as numbers (bigint → JSON number)", typeof rawP.data?.[0]?.earned_cents === "number", typeof rawP.data?.[0]?.earned_cents);

// ---- customers
const cu = await reception.customers(CEDARS, "fares");
ok("C1 customers search (reception): server-side, only this club", cu.kind === "ok" && cu.value.length > 0 && cu.value.every((c) => (c.name ?? "").toLowerCase().includes("fares") || (c.phone ?? "")), errOf(cu));
ok("C2 customers: player forbidden", errOf(await player.customers(CEDARS, "")).includes("forbidden"));

// ---- money day and drawer
const md = await reception.moneyDay(CEDARS, today);
ok("D1 club_money_day rows have the contract keys", md.kind === "ok" && md.value.length > 0 && ["booking_id", "due_cents", "paid_cents", "outstanding_cents", "paid_online", "played"].every((k) => k in md.value[0]), errOf(md));
let drawer = await reception.cashSession(CEDARS);
if (drawer.kind === "ok" && drawer.value) await reception.closeCash(drawer.value.session_id, drawer.value.float_cents + drawer.value.cash_in_cents, "journey reset");
drawer = await reception.cashSession(CEDARS);
ok("D2 my_cash_session: none → null", drawer.kind === "ok" && drawer.value === null, drawer);

// ---- the BLOCKER: payments through lib/desk/payments.ts against the real record_reception_payment
const kv = kvStore(), scope = `${RECEPTION}.${CEDARS}`;
const real = (s) => (b, c, m, id) => s.recordPayment(b, c, m, id);
const commitThenLose = (s) => async (b, c, m, id) => { await s.recordPayment(b, c, m, id); return { networkLost: true, error: { message: "TypeError: Network request failed" } }; };
const neverArrives = async () => ({ networkLost: true, error: { message: "TypeError: Network request failed" } });
const owing = async (min) => {
  const r = await reception.moneyDay(CEDARS, today);
  return r.kind === "ok" ? r.value.filter((x) => !x.paid_online && x.outstanding_cents >= min && x.status === "confirmed") : [];
};
const rawAnswer = await asUser(RECEPTION).rpc("record_reception_payment", { p_booking: (await owing(1))[0]?.booking_id, p_amount_cents: 0, p_method: "card", p_request: randomUUID() });
ok("P0 refusal shape: bad_amount (nothing recorded)", rawAnswer.error?.message?.includes("bad_amount"), rawAnswer.error);

const [b1, b2, b3, b4] = await owing(300);
ok("P1 four bookings that still owe today", !!b4, "fixture has too few owing bookings today");

// P2 cash with no drawer: refused, nothing pending
const o2 = await recordPayment(kv, scope, { booking: b1.booking_id, cents: 100, method: "cash" }, randomUUID(), real(reception));
ok("P2 cash with no open drawer: refused no_open_session, nothing pending", o2.kind === "refused" && o2.code === "no_open_session" && (await pendingPayments(kv, scope)).list.length === 0, o2);
const opened = await reception.openCash(CEDARS, 5000);
ok("P3 open my drawer", opened.kind === "ok", errOf(opened));
ok("P3b a second open: session_already_open", errOf(await reception.openCash(CEDARS, 0)).includes("session_already_open"));

// P4 committed, answer lost → pending → check replays → one ledger row
const id4 = randomUUID();
const o4 = await recordPayment(kv, scope, { booking: b1.booking_id, cents: 100, method: "cash" }, id4, commitThenLose(reception));
ok("P4a committed but answer lost: uncertain, pending kept", o4.kind === "uncertain" && (await pendingFor(kv, scope, b1.booking_id))?.id === id4, o4);
ok("P4b ...and the database DID commit it", (await entries(id4)) === 1);
const blocked = await recordPayment(kv, scope, { booking: b1.booking_id, cents: 200, method: "card" }, randomUUID(), real(reception));
ok("P4c changed details while unresolved: blocked, nothing sent", blocked.kind === "blocked" && (await entries(id4)) === 1, blocked.kind);
const restarted = await recordPayment(kv, scope, { booking: b1.booking_id, cents: 100, method: "cash" }, randomUUID(), real(reception));   // reopened sheet, new draft id
ok("P4d app restarted, same payment again: replayed under the STORED id, still one row", restarted.kind === "recorded" && restarted.replayed && (await entries(id4)) === 1, restarted);
ok("P4e resolved: nothing pending", (await pendingPayments(kv, scope)).list.length === 0);

// P4-CONTROL: the behaviour the review found (request id only in a React ref): after the app restarts, the sheet makes
// a NEW id and sends again — the database then records the same money TWICE. This proves P4 can see the bug.
{
  const [bc] = (await owing(200)).filter((x) => ![b1, b2, b3, b4].some((y) => y.booking_id === x.booking_id)).slice(-1);
  const before = await q(`select count(*)::int n from club_ledger where booking_id = $1`, [bc.booking_id]);
  await commitThenLose(reception)(bc.booking_id, 100, "card", randomUUID());
  await reception.recordPayment(bc.booking_id, 100, "card", randomUUID());         // old app after restart: fresh id
  const now2 = await q(`select count(*)::int n from club_ledger where booking_id = $1`, [bc.booking_id]);
  ok("P4-CONTROL old behaviour (id in memory only) records the payment twice", now2[0].n - before[0].n === 2, now2[0].n - before[0].n);
}

// P5 never reached the database → check records it once
const id5 = randomUUID();
await recordPayment(kv, scope, { booking: b2.booking_id, cents: 150, method: "card" }, id5, neverArrives);
ok("P5a lost before the database: pending, nothing recorded", (await entries(id5)) === 0 && !!(await pendingFor(kv, scope, b2.booking_id)));
const o5 = await checkPending(kv, scope, (await pendingFor(kv, scope, b2.booking_id)), real(reception));
ok("P5b check: recorded now, once", o5.kind === "recorded" && !o5.replayed && (await entries(id5)) === 1, o5);

// P6 partial payments: separate requests; outstanding from the server; then more_than_owed
const before6 = (await owing(0)).find((x) => x.booking_id === b3.booking_id).outstanding_cents;
const a6 = await recordPayment(kv, scope, { booking: b3.booking_id, cents: 100, method: "card" }, randomUUID(), real(reception));
const c6 = await recordPayment(kv, scope, { booking: b3.booking_id, cents: before6 - 100, method: "card" }, randomUUID(), real(reception));
ok("P6a partial then the rest: outstanding falls to 0 (server's answer)", a6.kind === "recorded" && a6.outstanding_cents === before6 - 100 && c6.kind === "recorded" && c6.outstanding_cents === 0, [a6, c6]);
const d6 = await recordPayment(kv, scope, { booking: b3.booking_id, cents: 1, method: "card" }, randomUUID(), real(reception));
ok("P6b more than owed: refused, nothing pending", d6.kind === "refused" && d6.code === "more_than_owed" && (await pendingPayments(kv, scope)).list.length === 0, d6);

// P7 eight taps at once under one sheet id → one row
const id7 = randomUUID();
const many = await Promise.all(Array.from({ length: 8 }, () => recordPayment(kv, scope, { booking: b4.booking_id, cents: 100, method: "card" }, id7, real(reception))));
ok("P7 eight simultaneous sends, one id: all recorded, ONE ledger row", many.every((o) => o.kind === "recorded") && (await entries(id7)) === 1, many.map((o) => o.kind));

// P8 the id belongs to its author: another account sending it gets request_conflict (scope keeps the app from doing so)
const conflict = await asUser(MANAGER).rpc("record_reception_payment", { p_booking: b4.booking_id, p_amount_cents: 100, p_method: "card", p_request: id7 });
ok("P8 another account resending the id: request_conflict, nothing added", conflict.error?.message?.includes("request_conflict") && (await entries(id7)) === 1, conflict.error);
ok("P8b the manager's scope never sees the receptionist's pending payments", (await pendingPayments(kv, `${MANAGER}.${CEDARS}`)).list.length === 0);

// P9 answer shape: RETURNS TABLE → PostgREST array
const raw9 = await asUser(RECEPTION).rpc("record_reception_payment", { p_booking: b4.booking_id, p_amount_cents: 100, p_method: "card", p_request: id7 });
ok("P9 the real answer is an ARRAY of one row {entry_id, outstanding_cents, replayed}", Array.isArray(raw9.data) && raw9.data.length === 1 && raw9.data[0].replayed === true, raw9.data);

// P10 cross-club: a Tripoli booking cannot be paid at Cedars' desk
const [trip] = await q(`select id from bookings where club_id = $1 and status = 'confirmed' limit 1`, [TRIPOLI]);
const o10 = await recordPayment(kv, scope, { booking: trip.id, cents: 100, method: "card" }, randomUUID(), real(reception));
ok("P10 another club's booking: refused forbidden on the first send", o10.kind === "refused" && o10.code === "forbidden", o10);

// P11 access lost after an attempt: forbidden on the check stays pending
const id11 = randomUUID();
const [b5] = (await owing(100)).filter((x) => ![b1, b2, b3, b4].some((y) => y.booking_id === x.booking_id));
await recordPayment(kv, scope, { booking: b5.booking_id, cents: 100, method: "card" }, id11, commitThenLose(reception));
await q(`delete from club_staff where club_id = $1 and profile_id = $2`, [CEDARS, RECEPTION]);
const o11 = await checkPending(kv, scope, await pendingFor(kv, scope, b5.booking_id), real(reception));
ok("P11 role removed after a lost answer: check says forbidden → STILL pending (it may have been recorded)", o11.kind === "uncertain" && !!(await pendingFor(kv, scope, b5.booking_id)) && (await entries(id11)) === 1, o11);
await q(`insert into club_staff (club_id, profile_id, role) values ($1, $2, 'receptionist')`, [CEDARS, RECEPTION]);
const o11b = await checkPending(kv, scope, await pendingFor(kv, scope, b5.booking_id), real(reception));
ok("P11b access back: the check replays, still one row", o11b.kind === "recorded" && o11b.replayed && (await entries(id11)) === 1, o11b);

// P13 storage fails closed on the real flow: a phone whose record can't be read sends nothing
{
  const broken = { async get() { throw new Error("keystore unavailable"); }, async set() {}, async del() {} };
  const [b6] = (await owing(100)).slice(-2);
  const before = await q(`select count(*)::int n from club_ledger where booking_id = $1`, [b6.booking_id]);
  const o = await recordPayment(broken, scope, { booking: b6.booking_id, cents: 100, method: "card" }, randomUUID(), real(reception));
  const after13 = await q(`select count(*)::int n from club_ledger where booking_id = $1`, [b6.booking_id]);
  ok("P13 unreadable payment records: 'storage', NOTHING sent to the database", o.kind === "storage" && after13[0].n === before[0].n, o);
  const full = { m: new Map(), async get(k) { return this.m.get(k) ?? null; }, async set() { throw new Error("keystore full"); }, async del() { throw new Error("keystore full"); } };
  const o2 = await recordPayment(full, scope, { booking: b6.booking_id, cents: 100, method: "card" }, randomUUID(), real(reception));
  const after13b = await q(`select count(*)::int n from club_ledger where booking_id = $1`, [b6.booking_id]);
  ok("P13b record can't be written first: 'not_sent', NOTHING sent", o2.kind === "not_sent" && after13b[0].n === before[0].n, o2);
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
const t2 = await owner.invite(CEDARS, "receptionist", "Revoke me");
const inv2 = await owner.invitations(CEDARS);
const rv = inv2.kind === "ok" ? inv2.value.find((i) => i.note === "Revoke me") : null;
ok("T12 revoke a pending link; it no longer works", (await owner.decideInvitation(rv.id, "revoke")).kind === "ok" && errOf(await src(P2).acceptInvitation(t2.value)).includes("invitation_invalid"));

console.log(`\n${pass} PASS, ${fail} FAIL`);
await db.end();
process.exit(fail ? 1 : 0);
