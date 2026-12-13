// F-R1 / R-2 / F-A1 (13 Dec), through the real API (PostgREST on a copy of club090, revocation_api.sh): one access
// token per person, signed ONCE at the start and valid for an hour, is used before and after the change. The database
// must refuse the very next sensitive read and write, with that same, still valid token.
//   S  suspension (admin_suspend through the API, as the admin page does it): the receptionist's token is refused at once
//      for customer lists, Find, contacts, the desk calendar, a walk-in and a payment; after admin_unsuspend it works again
//   C  closure started for the manager (the product refuses a staff member's own request, 0086 staff_role, so the state
//      is written directly, as an admin-recorded request on someone later added would leave it): refused at once for
//      money, invitations, drawers and customers
//   K  control: the owner's token, unaffected throughout
//   A  F-A1: the admin (not a member) reads customer lists with phones masked and opaque walk-in keys, each read
//      recorded in admin_support_access; the owner reads the same lists unmasked, nothing recorded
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
r = await walkIn("reception", 20, 11); ok("S2 walk-in: refused at once, same token", refused(r), r.err ?? "booked");
if (owed) { r = await pay("reception"); ok("S2 payment: refused at once, same token", refused(r), r.err ?? "recorded"); }
r = await rpc("admin", "admin_unsuspend", { p_profile: U.reception, p_reason: "revocation test over" }); ok("S3 the admin lifts the suspension", !r.err, r.err);
r = await reads.customers("reception"); ok("S3 the same token reads again (membership was never touched)", !r.err, r.err);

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

// ---- A: F-A1, admin reads masked and recorded; owner unmasked
const before = Number(sql(`select count(*) from admin_support_access where admin_id = '${U.admin}' and club_id = '${CED}'`));
const digits = (p) => (p ?? "").replace(/\D/g, "");
const ac = await reads.customers("admin"), oc = await reads.customers("owner");
const phonesA = (ac.data ?? []).map((x) => x.phone).filter(Boolean), phonesO = (oc.data ?? []).map((x) => x.phone).filter(Boolean);
ok("A1 admin's customer list: every phone masked (•••123), none in full", phonesA.length > 0 && phonesA.every((p) => /^•••\d{0,3}$/.test(p)), phonesA.slice(0, 3).join(" "));
ok("A2 ...and no customer key carries a phone (opaque masked: keys)", (ac.data ?? []).every((x) => x.customer_key.startsWith("masked:") && !/\d{7,}/.test(x.customer_key.replace(/^masked:[0-9a-f]{32}$/, ""))));
ok("A3 the owner's list: the same customers, phones in full", phonesO.length === phonesA.length && phonesO.some((p) => digits(p).length >= 8), `${phonesO.length} vs ${phonesA.length}`);
const af = await reads.find("admin"), ak = await reads.contacts("admin");
ok("A4 admin's Find and contacts: phones masked", [...(af.data ?? []), ...(ak.data ?? [])].filter((x) => x.phone).every((x) => /^•••\d{0,3}$/.test(x.phone)) && (af.data ?? []).length > 0, af.err ?? ak.err ?? `find ${(af.data ?? []).length} rows: ${(af.data ?? []).slice(0, 2).map((x) => x.phone).join(" ")}; contacts ${(ak.data ?? []).map((x) => x.phone).join(" ")}`);
const rg = await rpc("admin", "club_recent_guests", { p_club: CED, p_query: null });
ok("A5 admin's recent guests: phones masked", !rg.err && (rg.data ?? []).filter((x) => x.phone).every((x) => /^•••\d{0,3}$/.test(x.phone)), rg.err);
const after = Number(sql(`select count(*) from admin_support_access where admin_id = '${U.admin}' and club_id = '${CED}'`));
const actions = sql(`select string_agg(distinct action, ',' order by action) from admin_support_access where admin_id = '${U.admin}' and club_id = '${CED}' and id > (select coalesce(max(id), 0) - ${after - before} from admin_support_access)`);
ok("A6 each of the admin's four reads is recorded (admin_support_access)", after - before === 4, `${after - before} rows: ${actions}`);
const ownerRows = Number(sql(`select count(*) from admin_support_access where admin_id = '${U.owner}'`));
ok("A7 the owner's reads are not recorded as admin support", ownerRows === 0, String(ownerRows));

console.log(`\n${n} checks, ${fails} failed`);
console.log(fails ? "REVOCATION API: FAIL" : "REVOCATION API: PASS");
process.exit(fails ? 1 : 0);
