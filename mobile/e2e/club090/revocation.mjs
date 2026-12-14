// 13 Dec (Paul, item 3): a club member whose account closure starts, or who is suspended by the platform, must lose club
// powers AT ONCE in the app as well: on an already-open desk, for a pending request and for a late answer. The app's
// own server source (lib/desk/source.ts), payment safety (lib/desk/payments.ts) and access rule (lib/desk/access.ts)
// on the LOCAL disposable API built from the drafts (+ AFTER_SQL for a trial of a proposal). LOCAL ONLY.
//   JOURNEY=revocation.mjs [AFTER_SQL=<proposal.sql>] PORTAL=<repo> PSQL="sudo -u postgres psql" bash mobile/e2e/club090/run.sh
// How the app closes the desk (lib/desk/context.tsx): every screen shows only what the LATEST membership read
// (my_clubs) still allows; an access refusal triggers a fresh membership read; a club missing from it drops every cached
// read of that club and discards late answers as they land. So the app is safe only when BOTH hold: every club call is
// refused (access refusal), AND my_clubs no longer lists the club. Removal from the club already does both (P11, V*).
import { createRequire } from "node:module";
import { midnightIn, atMinute } from "../../lib/desk/format.ts";   // the club day in Beirut, DST-safe (14 Dec, T2)
import { randomUUID } from "node:crypto";
import { API_URL, API_DB, asUser } from "../../../supabase/tests/api/lib.mjs";
import { serverSource } from "../../lib/desk/source.ts";
import { checkPending, pendingFor, recordPayment } from "../../lib/desk/payments.ts";
import { isAccessRefusal, resolveClub } from "../../lib/desk/access.ts";
const require = createRequire(import.meta.url);
if (!/^http:\/\/127\.0\.0\.1:\d+/.test(API_URL) || API_DB !== "courtbook_api") { console.error(`refusing: ${API_URL} / ${API_DB} is not the local test API`); process.exit(2); }
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const db = new Client({ connectionString: `postgresql:///${API_DB}?host=/var/run/postgresql` }); await db.connect();
const q = async (sql, a = []) => (await db.query(sql, a)).rows;
const CEDARS = "c9000000-0000-4000-8000-0000000c0001", ADMIN = "c9000000-0000-4000-8000-00000000a005";
let pass = 0, fail = 0;
const ok = (id, cond, info = "") => { if (cond) { pass++; console.log(`PASS  ${id}`); } else { fail++; console.log(`FAIL  ${id} ${typeof info === "string" ? info : JSON.stringify(info)}`); } };
const errOf = (r) => (r.kind === "error" ? r.message : r.kind === "ok" ? "ok" : `${r.kind}:${r.reason ?? r.message ?? ""}`);
const refused = (r) => r.kind !== "ok" && isAccessRefusal(errOf(r));
const [{ today }] = await q(`select (now() at time zone 'Asia/Beirut')::date::text as today`);
const kvStore = () => { const m = new Map(); return { async get(k) { return m.get(k) ?? null; }, async set(k, v) { m.set(k, v); }, async del(k) { m.delete(k); } }; };
const entries = async (req) => Number((await q(`select count(*) from club_ledger where request_id = $1`, [req]))[0].count);

// two receptionists of Cedars made for this journey (server work), one per kind of revocation
const K = "c9000000-0000-4000-8000-00000000e0a1", S = "c9000000-0000-4000-8000-00000000e0a2";
for (const [id, ph] of [[K, "+96170990101"], [S, "+96170990102"]]) {
  await q(`insert into auth.users (id, phone) values ($1, $2) on conflict do nothing`, [id, ph]);
  await q(`update profiles set name = 'Revocation ' || right($1::text, 2), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1`, [id]);
  await q(`insert into club_staff (club_id, profile_id, role) values ($1, $2, 'receptionist') on conflict do nothing`, [CEDARS, id]);
}
const owingBooking = async (s) => {
  const r = await s.moneyDay(CEDARS, today);
  return r.kind === "ok" ? r.value.find((x) => !x.paid_online && x.outstanding_cents >= 100 && x.status === "confirmed") : null;
};
const seenRev = async (s, booking) => { const r = await s.moneyDay(CEDARS, today); const x = r.kind === "ok" ? r.value.find((y) => y.booking_id === booking) : null; return { seen: x?.outstanding_cents ?? 0, rev: x?.ledger_rev ?? 0 }; };
const real = (s) => (b, c, m, id, seen, rev) => s.recordPayment(b, c, m, id, seen, rev);
const commitThenLose = (s) => async (b, c, m, id, seen, rev) => { await s.recordPayment(b, c, m, id, seen, rev); return { networkLost: true, error: { message: "TypeError: Network request failed" } }; };
const from = midnightIn(today, "Asia/Beirut").toISOString(), to = atMinute(today, 23 * 60 + 59, "Asia/Beirut").toISOString();   // DST-safe (was a fixed +02:00)

for (const [kind, who, mark] of [
  ["closing", K, () => q(`insert into account_deletions (subject_id, requested_via, status, closing_at) values ($1, 'app', 'closing', now())`, [K])],
  ["suspended", S, () => q(`insert into account_suspensions (profile_id, reason, suspended_by) values ($1, 'revocation journey', $2)`, [S, ADMIN])],
]) {
  const s = serverSource(asUser(who)), V = kind === "closing" ? "VK" : "VS";
  // the desk is open: memberships, the day, customers with phones, money
  const before = await s.memberships();
  ok(`${V}0 ${kind}: before, the desk opens (Cedars listed, day and customers readable)`,
    before.kind === "ok" && !!resolveClub(before.value, CEDARS) && (await s.day(CEDARS, from, to)).kind === "ok" && (await s.customers(CEDARS, "")).kind === "ok", errOf(before));
  // a payment sent just before the change whose answer is lost (it IS recorded): pending on the phone
  const kv = kvStore(), scope = `${who}.${CEDARS}`, id = randomUUID();
  const b = await owingBooking(s);
  if (b) await recordPayment(kv, scope, { booking: b.booking_id, cents: 100, method: "card", ...(await seenRev(s, b.booking_id)) }, id, commitThenLose(s));
  await mark();                                                          // the closure starts / the suspension is made
  // every club read and write of an already-open desk: refused as an ACCESS refusal (so the desk re-reads memberships)
  const reads = { day: await s.day(CEDARS, from, to), customers: await s.customers(CEDARS, ""), overview: await s.overview(CEDARS, today), money: await s.moneyDay(CEDARS, today), find: await s.find(CEDARS, "70990"), liveCheck: await s.dayVersion(CEDARS, from, to) };
  const through = Object.entries(reads).filter(([, r]) => !refused(r)).map(([k, r]) => `${k}=${errOf(r)}`);
  ok(`${V}1 ${kind}: every read of the open desk refused at once (day, customers with phones, overview, money, find, 3-second live check)`, through.length === 0, through.join(" "));
  const b2 = await owingBooking(serverSource(asUser("c9000000-0000-4000-8000-00000000a003")));   // a booking still owing (read by the fixture's receptionist)
  const w = b2 ? await recordPayment(kvStore(), scope, { booking: b2.booking_id, cents: 100, method: "card", seen: b2.outstanding_cents, rev: b2.ledger_rev }, randomUUID(), real(s)) : null;
  ok(`${V}2 ${kind}: a new payment is refused, nothing recorded`, !!w && w.kind === "refused" && isAccessRefusal(w.code ?? w.message ?? ""), w);
  // the membership read the app makes after a refusal: the club must be GONE, else the desk stays open on its cache
  const after = await s.memberships();
  ok(`${V}3 ${kind}: my_clubs no longer lists the club (the app drops every cached screen and late answer of it)`,
    after.kind === "ok" && !resolveClub(after.value, CEDARS), after.kind === "ok" ? after.value.map((m) => m.slug) : errOf(after));
  // the pending payment: never claimed recorded or failed from a refusal; still exactly one ledger entry
  if (b) {
    const o = await checkPending(kv, scope, await pendingFor(kv, scope, b.booking_id), real(s));
    ok(`${V}4 ${kind}: the payment sent before the change stays pending (never "recorded" or "failed" from a refusal); 1 entry`,
      o.kind === "uncertain" && !!(await pendingFor(kv, scope, b.booking_id)) && (await entries(id)) === 1, o);
  } else ok(`${V}4 ${kind}: an owing booking to pay`, false, "fixture has no owing booking today");
  // restored access (a suspension is lifted by deleting its row; a closing account is not reopened in the product)
  if (kind === "suspended") {
    await q(`delete from account_suspensions where profile_id = $1`, [S]);
    const back = await s.memberships();
    const reads2 = { day: await s.day(CEDARS, from, to), customers: await s.customers(CEDARS, ""), liveCheck: await s.dayVersion(CEDARS, from, to) };
    const notOk = Object.entries(reads2).filter(([, r]) => r.kind !== "ok").map(([k, r]) => `${k}=${errOf(r)}`);
    ok(`${V}5 ${kind}: suspension lifted: Cedars listed again and the desk reads work normally`,
      back.kind === "ok" && !!resolveClub(back.value, CEDARS) && notOk.length === 0, notOk.join(" ") || errOf(back));
  }
}
console.log(`\nREVOCATION: ${pass} passed, ${fail} failed`);
await db.end();
process.exit(fail ? 1 : 0);
