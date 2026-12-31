// F-R1 / R-2 / F-A1 (13 Dec), through the real API (PostgREST on a copy of club090, revocation_api.sh): one access
// token per person, signed ONCE at the start and valid for an hour, is used before and after the change. The database
// must refuse the very next sensitive read and write, with that same, still valid token.
//   S  suspension (admin_suspend through the API, as the admin page does it): the receptionist's token is refused at once
//      for customer lists, Find, contacts, the desk calendar, a walk-in and a payment, and lists no club (my_clubs, her own
//      club_staff rows); after admin_unsuspend it works again
//   C  closure started for the manager (the product refuses a staff member's own request, 0086 staff_role, so the state
//      is written directly, as an admin-recorded request on someone later added would leave it): refused at once for
//      money, invitations, drawers and customers
//   K  control: the owner's token, unaffected throughout
//   A  F-A1: the admin (not a member) reads customer lists, Find, contacts, recent guests and the desk calendar with
//      phones masked (recent guests: none) and positional keys, each read recorded in admin_support_access; no phone
//      search (digits only: refused; digits in a mixed search: ignored); the owner reads the same unmasked, unrecorded
//   X  no "or is_admin()" around the read gate: on a retired device-test fixture the admin is refused like everyone
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { jwt, API_URL, API_DB, ANON_KEY } from "../api/lib.mjs";

const sql = (q) => execFileSync("sudo", ["-u", "postgres", "psql", "-X", "-At", "-d", API_DB, "-c", q]).toString().trim();
let n = 0, fails = 0;
const ok = (name, pass, detail = "") => { n++; if (!pass) fails++; console.log(`${pass ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`); };
const U = { owner: "c9000000-0000-4000-8000-00000000a001", manager: "c9000000-0000-4000-8000-00000000a002",
  reception: "c9000000-0000-4000-8000-00000000a003", admin: "c9000000-0000-4000-8000-00000000a005" };
const CED = "c9000000-0000-4000-8000-0000000c0001";
// one token each, signed now, reused for every call below (no refresh, no new sign-in)
const token = Object.fromEntries(Object.entries(U).map(([k, id]) => [k, jwt({ sub: id, role: "authenticated",
  amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: crypto.randomUUID() })]));
const client = Object.fromEntries(Object.entries(token).map(([k, t]) => [k, createClient(API_URL, ANON_KEY,
  { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${t}` } } })]));
const rpc = async (who, fn, args) => { const { data, error } = await client[who].rpc(fn, args); return error ? { err: error.message } : { data }; };
const refused = (r) => !!r.err && /forbidden|not_authenticated|permission denied/.test(r.err);
const day = (d) => sql(`select ((now() at time zone 'Asia/Beirut')::date + ${d})::text`);
const court = sql(`select id from courts where club_id = '${CED}' and active order by sort limit 1`);
const slot = (d, h) => [sql(`select (((now() at time zone 'Asia/Beirut')::date + ${d}) + make_time(${h}, 0, 0)) at time zone 'Asia/Beirut'`),
  sql(`select (((now() at time zone 'Asia/Beirut')::date + ${d}) + make_time(${h + 1}, 0, 0)) at time zone 'Asia/Beirut'`)];
const bookingIds = sql(`select string_agg(id::text, ',') from (select id from bookings where club_id = '${CED}' and status = 'confirmed' order by start_at desc limit 3) x`).split(",");
const from = sql(`select now()`), to = sql(`select now() + interval '7 days'`);
// a confirmed desk booking with money still owed, for the payment call
const owed = sql(`select b.id from bookings b cross join lateral booking_money(b.id) m where b.club_id = '${CED}' and b.status = 'confirmed' and b.start_at > now() and m.outstanding_cents > 0 order by b.start_at limit 1`);

const reads = {
  customers: (w) => rpc(w, "club_customers", { p_club: CED, p_search: null, p_limit: 20, p_offset: 0 }),
  find: (w) => rpc(w, "club_find_bookings", { p_club: CED, p_search: "71300", p_limit: 10, p_offset: 0 }),
  contacts: (w) => rpc(w, "club_booking_contacts", { p_club: CED, p_bookings: bookingIds }),
  desk: (w) => rpc(w, "desk_bookings", { p_club: CED, p_from: from, p_to: to, p_court: null }),
  money_day: (w) => rpc(w, "club_money_day", { p_club: CED, p_day: day(0) }),
};
const walkIn = (w, d, h) => { const [s, e] = slot(d, h); return rpc(w, "staff_book_req", { p_club: CED, p_court: court, p_start: s, p_end: e, p_name: "Revocation Test", p_phone: "+96170999123", p_request: crypto.randomUUID() }); };
// card: no open drawer needed; the screen's seen values (outstanding and the ledger revision) are read just before
const pay = (w) => rpc(w, "record_reception_payment", { p_booking: owed, p_amount_cents: 100, p_method: "card", p_request: crypto.randomUUID(),
  p_seen_outstanding_cents: Number(sql(`select outstanding_cents from booking_money('${owed}')`)),
  p_seen_ledger_rev: Number(sql(`select count(*) from club_ledger where booking_id = '${owed}'`)) });
const invite = (w) => rpc(w, "create_club_invitation", { p_club: CED, p_role: "receptionist", p_note: "revocation test" });

// ---- S: suspension of the receptionist
for (const k of ["customers", "find", "contacts", "desk"]) { const r = await reads[k]("reception"); ok(`S0 ${k}: the receptionist reads with her token`, !r.err, r.err); }
let r = await walkIn("reception", 20, 9); ok("S0 walk-in: the receptionist books", !r.err, r.err);
if (owed) { r = await pay("reception"); ok("S0 payment: the receptionist records a payment", !r.err, r.err); }
r = await rpc("admin", "admin_suspend", { p_profile: U.reception, p_reason: "revocation test" }); ok("S1 the admin suspends her through the API", !r.err, r.err);
for (const k of ["customers", "find", "contacts", "desk"]) { const x = await reads[k]("reception"); ok(`S2 ${k}: refused at once, same token`, refused(x), x.err ?? "answered"); }
// review of #458 (Aux, 13 Dec): the club list and her own membership rows, same token (what an open club screen re-reads)
const mine = async (w) => { const a = await rpc(w, "my_clubs", {}); const b = await client[w].from("club_staff").select("club_id").eq("profile_id", U[w]);
  return `${a.err ? "err" : a.data.length}|${b.error ? "err" : b.data.length}`; };
ok("S2 my_clubs and her own club_staff rows: empty at once, same token", (await mine("reception")) === "0|0", await mine("reception"));
r = await walkIn("reception", 20, 11); ok("S2 walk-in: refused at once, same token", refused(r), r.err ?? "booked");
if (owed) { r = await pay("reception"); ok("S2 payment: refused at once, same token", refused(r), r.err ?? "recorded"); }
r = await rpc("admin", "admin_unsuspend", { p_profile: U.reception, p_reason: "revocation test over" }); ok("S3 the admin lifts the suspension", !r.err, r.err);
r = await reads.customers("reception"); ok("S3 the same token reads again (membership was never touched)", !r.err, r.err);
ok("S3 my_clubs and her own rows back, same token", (await mine("reception")) === "1|1", await mine("reception"));

// ---- C: closure started for the manager
for (const k of ["money_day", "customers"]) { const x = await reads[k]("manager"); ok(`C0 ${k}: the manager reads with his token`, !x.err, x.err); }
r = await invite("manager"); ok("C0 the manager creates an invitation", !r.err, r.err);
sql(`insert into account_deletions (subject_id, requested_via, status, closing_at) values ('${U.manager}', 'web', 'closing', now())`);
for (const k of ["money_day", "customers", "find", "desk"]) { const x = await reads[k]("manager"); ok(`C1 ${k}: refused at once, same token`, refused(x), x.err ?? "answered"); }
r = await invite("manager"); ok("C1 invitation: refused at once, same token", refused(r), r.err ?? "created");
r = await rpc("manager", "open_cash_session", { p_club: CED, p_float_cents: 0 }); ok("C1 drawer: refused at once, same token", refused(r) || /account_closed/.test(r.err ?? ""), r.err ?? "opened");
r = await walkIn("manager", 21, 9); ok("C1 walk-in: refused at once, same token", refused(r) || /account_closed/.test(r.err ?? ""), r.err ?? "booked");

// ---- K: the owner, untouched
for (const k of ["money_day", "customers", "desk"]) { const x = await reads[k]("owner"); ok(`K ${k}: the owner's token keeps working`, !x.err, x.err); }

// ---- A: F-A1, admin reads masked and recorded; owner unmasked; nothing rebuilds a hidden number (review of #458)
const before = Number(sql(`select count(*) from admin_support_access where admin_id = '${U.admin}' and club_id = '${CED}'`));
let recorded = 0;                                    // the admin's reads that answered (a refused one rolls back with its record)
const A = async (fn, args) => { const x = await rpc("admin", fn, args); if (!x.err) recorded++; return x; };
const digits = (p) => (p ?? "").replace(/\D/g, "");
const masked = (p) => /^•••\d{0,3}$/.test(p);
const md5 = (t) => crypto.createHash("md5").update(t).digest("hex");
const ac = await A("club_customers", { p_club: CED, p_search: null, p_limit: 20, p_offset: 0 }), oc = await reads.customers("owner");
const phonesA = (ac.data ?? []).map((x) => x.phone).filter(Boolean), phonesO = (oc.data ?? []).map((x) => x.phone).filter(Boolean);
ok("A1 admin's customer list: every phone masked (•••123), none in full", phonesA.length > 0 && phonesA.every(masked), phonesA.slice(0, 3).join(" "));
const keysA = (ac.data ?? []).map((x) => x.customer_key), keysO = (oc.data ?? []).map((x) => x.customer_key);
ok("A2 admin's customer keys are positions (masked:1 … masked:20), nothing derived from a name or a number",
  keysA.length === 20 && keysA.every((k, i) => k === `masked:${i + 1}`), keysA.slice(0, 3).join(" "));
const allO = await rpc("owner", "club_customers", { p_club: CED, p_search: null, p_limit: 200, p_offset: 0 });
const oldKeys = new Set((allO.data ?? []).map((x) => `masked:${md5(x.customer_key)}`));
ok("A2b no admin key is the former md5(name|digits) key of any customer", keysA.every((k) => !oldKeys.has(k)) && oldKeys.size > 20, `${oldKeys.size} customers`);
const ac2 = await A("club_customers", { p_club: CED, p_search: null, p_limit: 20, p_offset: 20 });
ok("A2c page 2 continues the positions (masked:21 …), so a key never repeats across pages",
  (ac2.data ?? []).length > 0 && (ac2.data ?? []).every((x, i) => x.customer_key === `masked:${21 + i}`), ac2.err ?? (ac2.data ?? []).slice(0, 2).map((x) => x.customer_key).join(" "));
ok("A3 the owner's list: the same number of customers, phones in full, real keys", phonesO.length === phonesA.length && phonesO.some((p) => digits(p).length >= 7)
  && keysO.every((k) => /^(player|guest):/.test(k)), `${phonesO.length} vs ${phonesA.length}`);
// a stored walk-in number at this club, and the first 5 of its digits as the desk types them
const gph = sql(`select guest_phone from bookings where club_id = '${CED}' and guest_phone is not null and status in ('confirmed','no_show') and customer_removed_at is null and guest_name is not null order by start_at desc limit 1`);
const pre = sql(`select left(phone_digits('${gph}'), 5)`), full = sql(`select phone_digits('${gph}')`);
for (const [label, fn, args] of [
  ["customers, 5 digits", "club_customers", { p_club: CED, p_search: pre, p_limit: 20, p_offset: 0 }],
  ["customers, the full number", "club_customers", { p_club: CED, p_search: gph, p_limit: 20, p_offset: 0 }],
  ["customers, +961 and 3 digits", "club_customers", { p_club: CED, p_search: "+961 " + pre.slice(0, 3), p_limit: 20, p_offset: 0 }],
  ["Find, 5 digits", "club_find_bookings", { p_club: CED, p_search: pre, p_limit: 10, p_offset: 0 }],
  ["Find, the full number", "club_find_bookings", { p_club: CED, p_search: full, p_limit: 10, p_offset: 0 }]]) {
  const x = await A(fn, args); ok(`A4 admin's phone search refused (${label})`, /phone_search_members_only/.test(x.err ?? ""), x.err ?? `${(x.data ?? []).length} rows`);
  const m = await rpc("owner", fn, args); ok(`A4m the owner's same phone search answers (${label})`, !m.err && (m.data ?? []).length > 0, m.err ?? "0 rows");
}
// a mixed search: letters that match no name, plus the digits: a member finds the number, an admin finds nothing
for (const fn of ["club_customers", "club_find_bookings"]) {
  const args = { p_club: CED, p_search: `qxz ${pre}`, p_limit: 20, p_offset: 0 };
  const m = await rpc("owner", fn, args), x = await A(fn, args);
  ok(`A5 ${fn}: digits inside a mixed search are ignored for the admin (owner ${(m.data ?? []).length} rows, admin ${(x.data ?? []).length})`,
    !m.err && (m.data ?? []).length > 0 && !x.err && (x.data ?? []).length === 0, m.err ?? x.err);
}
// name search still works for support, masked
const nm = sql(`select left(coalesce(b.guest_name, p.name), 4) from bookings b left join profiles p on p.id = b.player_id where b.club_id = '${CED}' and b.status = 'confirmed' and b.start_at > now() - interval '30 days' and coalesce(b.guest_name, p.name) ~ '^[A-Za-z]{4}' order by b.start_at limit 1`);
const af = await A("club_find_bookings", { p_club: CED, p_search: nm, p_limit: 30, p_offset: 0 }), of = await rpc("owner", "club_find_bookings", { p_club: CED, p_search: nm, p_limit: 30, p_offset: 0 });
ok(`A6 admin's Find by name ("${nm}"): the same bookings as the owner's, phones masked`, !af.err && (af.data ?? []).length > 0
  && (af.data ?? []).length === (of.data ?? []).length && (af.data ?? []).filter((x) => x.phone).every((x) => masked(x.phone)), af.err ?? `${(af.data ?? []).length} vs ${(of.data ?? []).length}`);
const ak = await A("club_booking_contacts", { p_club: CED, p_bookings: bookingIds });
ok("A7 admin's contacts: phones masked", !ak.err && (ak.data ?? []).filter((x) => x.phone).every((x) => masked(x.phone)), ak.err);
const rg = await A("club_recent_guests", { p_club: CED, p_query: null }), rgo = await rpc("owner", "club_recent_guests", { p_club: CED, p_query: null });
ok("A8 admin's recent guests: names, no phone at all (a suggestion's phone is copied into a new walk-in)",
  !rg.err && (rg.data ?? []).length > 0 && (rg.data ?? []).every((x) => x.phone === null), rg.err ?? JSON.stringify((rg.data ?? [])[0]));
ok("A8m the owner's recent guests keep their phones", !rgo.err && (rgo.data ?? []).some((x) => x.phone), rgo.err);
ok("A8b admin's recent guest names are unique (no row per hidden number)", new Set((rg.data ?? []).map((x) => x.name)).size === (rg.data ?? []).length);
const dk = await A("desk_bookings", { p_club: CED, p_from: from, p_to: to, p_court: null }), dko = await reads.desk("owner");
const gA = (dk.data ?? []).filter((x) => x.guest_phone), gO = (dko.data ?? []).filter((x) => x.guest_phone);
ok("A9 admin's desk calendar: the same bookings, walk-in phones masked", !dk.err && gA.length > 0 && gA.length === gO.length
  && gA.every((x) => masked(x.guest_phone)) && gO.every((x) => !masked(x.guest_phone)), dk.err ?? `${gA.length} vs ${gO.length}`);
const one = gO[0]?.id;
const d1 = await A("desk_booking", { p_booking: one }), d1o = await rpc("owner", "desk_booking", { p_booking: one });
ok("A10 admin's single desk booking: phone masked; the owner's in full", !d1.err && masked(d1.data?.[0]?.guest_phone ?? "") && !masked(d1o.data?.[0]?.guest_phone ?? "•••"), d1.err ?? d1.data?.[0]?.guest_phone);
ok("A10b ...recorded with the booking, as 0125 recorded it", sql(`select count(*) from admin_support_access where admin_id = '${U.admin}' and action = 'desk_booking' and booking_id = '${one}'`) === "1");
const after = Number(sql(`select count(*) from admin_support_access where admin_id = '${U.admin}' and club_id = '${CED}'`));
ok(`A11 each admin read that answered is recorded once (${recorded}); the refused ones read nothing`, after - before === recorded, `${after - before} rows`);
const ownerRows = Number(sql(`select count(*) from admin_support_access where admin_id = '${U.owner}'`));
ok("A12 the owner's reads are not recorded as admin support", ownerRows === 0, String(ownerRows));

// ---- B: the attack the review describes — a known customer name and the last 3 digits, then repeated prefix queries
const gname = sql(`select guest_name from bookings where club_id = '${CED}' and guest_phone = '${gph}' and guest_name is not null limit 1`);
const shapes = [];
for (const fn of ["club_customers", "club_find_bookings"]) {
  const answers = [], member = [];
  for (const d of ["0", "3", "7", "70", "71", pre.slice(0, 2), pre]) {
    const x = await A(fn, { p_club: CED, p_search: `${gname} ${d}`, p_limit: 30, p_offset: 0 });
    answers.push(x.err ? `err:${x.err}` : JSON.stringify((x.data ?? []).map((y) => [y.name, y.phone, y.start_at ?? y.last_visit])));
    const m = await rpc("owner", fn, { p_club: CED, p_search: `${gname} ${d}`, p_limit: 30, p_offset: 0 });
    member.push(JSON.stringify((m.data ?? []).map((y) => y.phone)));
  }
  ok(`B0 ${fn}: control — for a member the same queries DO depend on the digits (the test would see an oracle)`, new Set(member).size > 1, `${new Set(member).size}`);
  shapes.push(new Set(answers).size);
  ok(`B1 ${fn}: "${gname}" followed by any digits gives the admin the same answer (no oracle on the hidden digits)`, new Set(answers).size === 1, `${new Set(answers).size} different answers`);
}
const bkeys = await A("club_customers", { p_club: CED, p_search: gname, p_limit: 30, p_offset: 0 });
ok(`B2 the name search's keys are positions too (nothing to recompute from "${gname}" and a guessed number)`,
  !bkeys.err && (bkeys.data ?? []).length > 0 && (bkeys.data ?? []).every((x, i) => x.customer_key === `masked:${i + 1}`), bkeys.err);

// ---- M: an admin who is also a member of this club is a member (unmasked, not recorded); of another club, still masked
const TRI = "c9000000-0000-4000-8000-0000000c0002";
sql(`insert into club_staff (club_id, profile_id, role) values ('${CED}', '${U.admin}', 'receptionist')`);
const b0 = Number(sql(`select count(*) from admin_support_access where admin_id = '${U.admin}'`));
const mc = await rpc("admin", "club_customers", { p_club: CED, p_search: pre, p_limit: 20, p_offset: 0 });
ok("M1 admin as a receptionist of this club: phone search answers, phones and keys in full", !mc.err && (mc.data ?? []).length > 0
  && (mc.data ?? []).every((x) => !x.phone || !masked(x.phone)) && (mc.data ?? []).every((x) => /^(player|guest):/.test(x.customer_key)), mc.err);
const mt = await rpc("admin", "club_customers", { p_club: TRI, p_search: null, p_limit: 20, p_offset: 0 });
ok("M2 the same admin at another club (not a member there): masked and positional", !mt.err && (mt.data ?? []).filter((x) => x.phone).every((x) => masked(x.phone))
  && (mt.data ?? []).every((x) => x.customer_key.startsWith("masked:")), mt.err);
const b1 = Number(sql(`select count(*) from admin_support_access where admin_id = '${U.admin}'`));
ok("M3 only the other club's read is recorded", b1 - b0 === 1 && sql(`select club_id from admin_support_access where admin_id = '${U.admin}' order by id desc limit 1`) === TRI, `${b1 - b0}`);
sql(`delete from club_staff where club_id = '${CED}' and profile_id = '${U.admin}'`);
// ---- Z: cross-club — a member of this club is no one at another club
for (const fn of ["club_customers", "club_find_bookings", "club_recent_guests", "desk_bookings"]) {
  const args = fn === "desk_bookings" ? { p_club: TRI, p_from: from, p_to: to, p_court: null } : fn === "club_recent_guests" ? { p_club: TRI, p_query: null }
    : { p_club: TRI, p_search: fn === "club_customers" ? null : "Fadi", p_limit: 10, p_offset: 0 };
  const x = await rpc("owner", fn, args); ok(`Z1 ${fn}: this club's owner is refused at another club`, refused(x), x.err ?? "answered");
}

// ---- X: no admin bypass around the read gate (review of #458): an admin is admitted by club_rank_at_least itself,
// so a retired device-test fixture is closed to the admin as to everyone; before retirement the same calls answer
const gateCalls = [["club_booking_contacts", { p_club: CED, p_bookings: bookingIds }], ["club_recent_guests", { p_club: CED, p_query: null }],
  ["club_common_duration", { p_club: CED }], ["club_courts_free_now", { p_club: CED }], ["club_readiness", { p_club: CED }]];
for (const [fn, args] of gateCalls) { const x = await rpc("admin", fn, args); ok(`X0 ${fn}: the admin is admitted (ordinary support)`, !x.err, x.err); }
ok("X1 no function keeps a \"club_rank_at_least(…) or is_admin()\" gate", sql(`select count(*) from pg_proc where prosrc ~ 'club_rank_at_least\\([^)]*\\) or is_admin\\(\\)\\) then raise'`) === "0");
sql(`update clubs set active = false, fixture_generation = 'dfx-090-club.1-g99', fixture_retired_at = now() where id = '${CED}'`);
for (const [fn, args] of gateCalls) { const x = await rpc("admin", fn, args); ok(`X2 ${fn}: refused to the admin on a retired fixture`, refused(x), x.err ?? "answered"); }
const xd = await rpc("admin", "desk_bookings", { p_club: CED, p_from: from, p_to: to, p_court: null }); ok("X2 desk_bookings: refused to the admin on a retired fixture", refused(xd), xd.err ?? "answered");

console.log(`\n${n} checks, ${fails} failed`);
console.log(fails ? "REVOCATION API: FAIL" : "REVOCATION API: PASS");
process.exit(fails ? 1 : 0);
