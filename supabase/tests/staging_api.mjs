// Staging checks through Supabase's own API (PostgREST + Auth), the way the website and the app
// actually call the database, plus the web payment route with app (bearer) and website (cookie)
// sign-ins. Throwaway players api-*@courtbook.test are created and removed; the demo club's payment
// mode is restored. Refuses to run against anything but the expected staging project.
//
// Env: STAGING_SUPABASE_URL, STAGING_ANON_KEY, STAGING_SERVICE_ROLE_KEY, DB (pooler URL),
//      EXPECTED_REF, LIVE_REF, APP_URL (the web app built from this branch, pointed at staging).
//
// Post-S1 (11 Dec, run #349): players book through booking_quote → reserve_quoted, the 0.8.0 website's and app's path,
// whatever the legacy doors (app_settings legacy_booking) say. The doors themselves have their own section, L: with the
// doors closed (after S1) book_at_desk and hold_slot must answer update_required and record nothing; with them open
// (before S1) the old website hold checks run as before. Every concurrency, retry, token, row-level-security, hold,
// payment and move assertion is kept, now made through reserve_quoted.
// LOCAL_REHEARSAL=1 (supabase/tests/legacy/post_s1_verify_local.sh only): the local API on 127.0.0.1 and a local
// database socket; the staging-credential checks C1–C6 cannot apply and are reported as not run, never as passed.
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";

const { STAGING_SUPABASE_URL: RAW_URL, STAGING_ANON_KEY: ANON, STAGING_SERVICE_ROLE_KEY: SERVICE, DB, EXPECTED_REF, LIVE_REF, APP_URL } = process.env;
const URL_ = new URL(RAW_URL.trim()).origin;
const results = [];
const record = (id, name, pass, detail = "") => {
  results.push({ id, name, pass, detail });
  console.log(`  ${pass ? "ok  " : "FAIL"}  ${id} ${name}${detail ? ` — ${detail}` : ""}`);
};
const sql = (q) => execFileSync("psql", [DB, "-At", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const PW = `T-${randomUUID()}`;

function keyInfo(key) {
  if (key.startsWith("eyJ")) {
    const p = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString());
    return { kind: "jwt", ref: p.ref, role: p.role };
  }
  return { kind: key.startsWith("sb_publishable_") ? "publishable" : key.startsWith("sb_secret_") ? "secret" : "unknown" };
}

// ---------------------------------------------------------------- C. credentials
console.log("--- C. every credential belongs to the staging project");
const host = new URL(URL_).host;
const LOCAL = process.env.LOCAL_REHEARSAL === "1";
const admin = createClient(URL_, SERVICE, opts);
const anon = createClient(URL_, ANON, opts);
if (LOCAL && !(/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) && /\/var\/run\/postgresql|host=\/tmp\/clockmatrix\.[A-Za-z0-9]+\/sock&|host=localhost|@localhost|@127\.0\.0\.1/.test(DB))) {
  console.log("LOCAL_REHEARSAL=1 is only for a local API and a local database: refusing"); process.exit(1);
}
if (LOCAL) console.log("  (local rehearsal: C1–C6 not run — they check staging credentials; nothing here can reach staging)");
else {
const urlRef = host.split(".")[0];
record("C1", "API URL is the staging project", urlRef === EXPECTED_REF && host === `${EXPECTED_REF}.supabase.co`, host);
record("C2", "no credential mentions the live project", ![RAW_URL, ANON, SERVICE, DB].some((v) => v.includes(LIVE_REF)));
const ai = keyInfo(ANON), si = keyInfo(SERVICE);
record("C3", "anon key is an anon key for staging", ai.kind === "publishable" || (ai.kind === "jwt" && ai.ref === EXPECTED_REF && ai.role === "anon"), JSON.stringify(ai));
record("C4", "service key is a service key for staging", si.kind === "secret" || (si.kind === "jwt" && si.ref === EXPECTED_REF && si.role === "service_role"), JSON.stringify(si));
if (results.some((r) => !r.pass)) { console.log("credential checks failed: stopping before any write"); process.exit(1); }
{ const r = await fetch(`${URL_}/rest/v1/clubs?select=id&limit=1`, { headers: { apikey: ANON } });
  record("C5", "staging accepts the anon key", r.status === 200, `HTTP ${r.status}`); }
const ADMIN_LIST = await admin.auth.admin.listUsers({ page: 1, perPage: 1 });
record("C6", "staging accepts the service key (admin API)", !ADMIN_LIST.error, ADMIN_LIST.error?.message ?? "");
if (results.some((r) => !r.pass)) process.exit(1);
}

// ---------------------------------------------------------------- setup
// Review of #430/#431 (11 Dec): this suite runs on its OWN temporary club (supabase/tests/lib/temp_club.sh, the same
// helper smoke and cancel use since #393): no other club's settings, holds, bookings or payments are read or changed
// (U1 proves it), and its times are the club's own local times, in a fixed-offset zone where now is near local noon,
// so nothing depends on Beirut's offset or daylight saving. It modifies no database function (F1 proves it): the
// overload control that used to be created here is in the local rehearsal only.
// The expected door state is explicit (EXPECT_DOORS, default closed: S1 is done). A door in any other state stops
// the run before its first write (D0) and is checked again after clean-up (D9).
const SLUG = "zz-api-club";
const MINE = "(select id from auth.users where email like 'api-%@courtbook.test')";
const LIB = new URL("./lib/temp_club.sh", import.meta.url).pathname;
const tc = (script) => execFileSync("bash", ["-c", `set -e; PSQL="psql $DB -v ON_ERROR_STOP=1"; q() { psql "$DB" -At -v ON_ERROR_STOP=1 -c "$2"; }; . "$LIB"; ${script}`],
  { encoding: "utf8", env: { ...process.env, DB, LIB } }).trim();
const FUNCS = `select md5(coalesce(string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '') || ':' || p.prosecdef::text
  || ':' || p.provolatile::text || ':' || coalesce(array_to_string(p.proconfig, ','), ''), '|' order by p.oid::regprocedure::text), ''))
  || '/' || count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace`;
const EXPECT = (process.env.EXPECT_DOORS ?? "closed").trim();
const doorNow = () => sql("select coalesce((select value from app_settings where key = 'legacy_booking'), '(no setting)')");
const doorIs = (d) => (EXPECT === "closed" ? d === "refused" : EXPECT === "open" ? d === "allowed" : false);
console.log(`--- D. legacy booking doors: expected ${EXPECT}`);
record("D0", `the legacy doors are ${EXPECT} as expected (checked before any write)`, doorIs(doorNow()), `legacy_booking = ${doorNow()}`);
if (results.some((r) => !r.pass)) { console.log(`FAILED: ${results.filter((r) => !r.pass).map((r) => r.id).join(", ")}`); console.log("stopping before any write"); process.exit(1); }
const FUNCS_BEFORE = sql(FUNCS);
function cleanup() {
  sql(`delete from payments where booking_id in (select id from bookings where player_id in ${MINE} or created_by in ${MINE});
       delete from bookings where player_id in ${MINE} or created_by in ${MINE};
       ${tc(`tc_cleanup_sql ${SLUG}`)}
       delete from club_staff where profile_id in ${MINE};
       delete from auth.users where email like 'api-%@courtbook.test';`);
}
cleanup();
const UNRELATED_BEFORE = sql(tc(`q() { echo "$2"; }; tc_unrelated ${SLUG} "${MINE}"`));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { try { cleanup(); } finally { process.exit(130); } });
const [CLUB, TZ] = tc(`tc_setup ${SLUG} "zz api test club (temporary)" >/dev/null; echo "$TC_CLUB $TC_TZ"`).split(" ");
console.log(`test club ${SLUG} (temporary): zone ${TZ}, now ${sql(`select to_char(now() at time zone '${TZ}', 'HH24:MI')`)} local`);
// a fixed local time three days ahead, in the test club's own calendar (its zone has no daylight saving)
const atCache = new Map();
const at = (hhmm) => {
  if (!atCache.has(hhmm)) atCache.set(hhmm, sql(`select to_char(((((now() at time zone '${TZ}')::date + 3) + time '${hhmm}') at time zone '${TZ}') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS".000Z"')`));
  return atCache.get(hhmm);
};
sql(`insert into courts (club_id, name, sport, surface, sort) values ('${CLUB}','zz-api-1','padel','test',1), ('${CLUB}','zz-api-2','padel','test',2), ('${CLUB}','zz-api-3','padel','test',3)`);
const COURT = sql(`select id from courts where club_id='${CLUB}' and name='zz-api-1'`);
const COURT2 = sql(`select id from courts where club_id='${CLUB}' and name='zz-api-2'`);
const COURT3 = sql(`select id from courts where club_id='${CLUB}' and name='zz-api-3'`);
console.log("test courts: zz-api-1..3 in the test club (temporary, removed at the end)");

async function player(n) {
  if (LOCAL) {   // local rehearsal only: no Auth server here; the account row and a token signed with the local API's secret
    const { jwt } = await import("./api/lib.mjs");
    const id = randomUUID(), email = `api-${n}-${Date.now()}@courtbook.test`;
    sql(`insert into auth.users (id, email) values ('${id}', '${email}')`);
    const token = jwt({ sub: id, role: "authenticated", email });
    return { client: createClient(URL_, ANON, { ...opts, global: { headers: { Authorization: `Bearer ${token}` } } }), email, token, id };
  }
  const email = `api-${n}-${Date.now()}@courtbook.test`;
  const { error } = await admin.auth.admin.createUser({ email, password: PW, email_confirm: true });
  if (error) throw new Error(`createUser: ${error.message}`);
  const client = createClient(URL_, ANON, opts);
  const { data, error: e2 } = await client.auth.signInWithPassword({ email, password: PW });
  if (e2) throw new Error(`signIn: ${e2.message}`);
  return { client, email, token: data.session.access_token, id: data.user.id };
}

let exitCode = 0;
try {
  const U1 = await player(1), U2 = await player(2);
  if (LOCAL) console.log("  (local rehearsal: C7 not run — the players were not made through Supabase Auth)");
  else record("C7", "the API and the database are the same project (a user made through the API is in the database)",
    sql(`select count(*) from auth.users where id in ('${U1.id}','${U2.id}')`) === "2");

  const errOf = (r) => r.error ? (r.error.message ?? String(r.error)) : null;
  const rowOf = (r) => (Array.isArray(r.data) ? r.data[0] : r.data);
  const DOOR = doorNow();   // equals EXPECT: D0 stopped the run otherwise
  // reserve_quoted books only what booking_quote can quote: a published club a player can see. The demo club is hidden
  // from players only when hide_demo_clubs is on (a live-only switch): then this suite cannot book there, and says so.
  record("Q0", "the demo club is visible to players (hide_demo_clubs not on), so booking_quote can quote the test courts",
    sql("select coalesce((select value from app_settings where key = 'hide_demo_clubs'), 'false')") !== "true", "hide_demo_clubs is on");
  // the 0.8.0 path: the player is shown booking_quote and sends that same quote back to reserve_quoted. Answers in the
  // shape the checks below read: [{ booking_id, payment_id, already }] or { error }. price_changed (nothing recorded)
  // becomes an error so it can never pass as a booking.
  const reserve = async (u, court, s, e, token) => {
    const q = await u.client.rpc("booking_quote", { p_court: court, p_start: at(s), p_end: at(e) });
    if (q.error) return { data: null, error: q.error };
    const r = await u.client.rpc("reserve_quoted", { p_court: court, p_start: at(s), p_end: at(e), p_token: token, p_quote: q.data });
    if (r.error) return r;
    const d = r.data ?? {};
    if (d.result === "price_changed" || !d.booking_id) return { data: null, error: { message: `price_changed ${JSON.stringify(d.quote ?? {})}` } };
    return { data: [{ booking_id: d.booking_id, payment_id: d.payment_id ?? null, already: d.replayed === true, hold_expires_at: d.hold_expires_at ?? null }], error: null };
  };

  // ---------------------------------------------------------------- A. pay at the club, over HTTP
  console.log("--- A. booking_quote → reserve_quoted through the API (the 0.8.0 app's and website's path, pay-at-the-club clubs)");
  sql(`update clubs set payment_mode='at_desk' where id='${CLUB}'`);
  const desk = (u, court, s, e, token) => reserve(u, court, s, e, token);
  const T1 = randomUUID(), T2 = randomUUID();
  const [a1, a2] = await Promise.all([desk(U1, COURT, "10:00", "11:30", T1), desk(U2, COURT, "10:00", "11:30", T2)]);
  const okA = [a1, a2].filter((r) => !r.error), badA = [a1, a2].filter((r) => r.error);
  record("A1", "two players, same court and time, at the same moment: one booking, the other slot_taken",
    okA.length === 1 && badA.length === 1 && errOf(badA[0]).includes("slot_taken"), `${okA.length} ok, ${badA.map(errOf).join(",")}`);
  const winner = okA[0] === a1 ? { u: U1, t: T1 } : { u: U2, t: T2 };
  const loser = winner.u === U1 ? U2 : U1;
  const B = rowOf(okA[0]).booking_id;
  const a3 = await desk(winner.u, COURT, "10:00", "11:30", winner.t);
  record("A2", "a retry with the same token returns the same booking, marked as a replay", rowOf(a3)?.booking_id === B && rowOf(a3)?.already === true);
  const burst = await Promise.all([1, 2, 3].map(() => desk(winner.u, COURT, "10:00", "11:30", winner.t)));
  record("A3", "three simultaneous retries with that token: all get the same booking, one row exists",
    burst.every((r) => rowOf(r)?.booking_id === B) && sql(`select count(*) from bookings where client_token='${winner.t}'`) === "1");
  const a4 = await desk(winner.u, COURT, "14:00", "15:00", winner.t);
  record("A4", "same token, different time: refused", errOf(a4)?.includes("token_reused"), errOf(a4) ?? "no error");
  const own = await winner.u.client.from("bookings").select("id, status").eq("client_token", winner.t);
  record("A5", "the player finds the booking by its token (the app's check after a lost reply)", own.data?.length === 1 && own.data[0].id === B);
  const theirs = await loser.client.from("bookings").select("id").eq("client_token", winner.t);
  record("A6", "another player finds nothing with that token", theirs.data?.length === 0, errOf(theirs) ?? "");
  record("A7", "price stored is the server's (1 h 30 off-peak at $20/h)", sql(`select price_usd from bookings where id='${B}'`) === "30.00");

  // ---------------------------------------------------------------- R. other players' bookings
  console.log("--- R. row-level security: nobody reads or changes another player's booking");
  const r1 = await loser.client.from("bookings").select("id").eq("id", B);
  record("R1", "read another player's booking by id: nothing", r1.data?.length === 0, errOf(r1) ?? "");
  const r2 = await loser.client.from("bookings").update({ status: "cancelled" }).eq("id", B).select("id");
  record("R2", "update another player's booking: refused or no rows", (r2.error || r2.data?.length === 0) && sql(`select status from bookings where id='${B}'`) === "confirmed", errOf(r2) ?? "0 rows");
  const r3 = await loser.client.from("bookings").delete().eq("id", B).select("id");
  record("R3", "delete another player's booking: refused or no rows", (r3.error || r3.data?.length === 0) && sql(`select count(*) from bookings where id='${B}'`) === "1", errOf(r3) ?? "0 rows");
  const r4 = await loser.client.rpc("cancel_booking", { p_booking: B, p_club_caused: false });
  // M1: 'forbidden' before 0126, 'not_found' after it (cancel_booking is owner-only and reveals nothing)
  record("R4", "cancel another player's booking: refused (forbidden, or not_found after M1 restrict)", /forbidden|not_found/.test(errOf(r4) ?? ""), errOf(r4) ?? "no error");
  const r5 = await loser.client.from("bookings").insert({ club_id: CLUB, court_id: COURT2, player_id: winner.u.id, start_at: at("16:00"), end_at: at("17:00"), status: "confirmed" }).select("id");
  record("R5", "write a booking directly (bypassing the functions): refused", !!r5.error, errOf(r5) ?? "inserted!");
  const r6 = await winner.u.client.from("bookings").update({ price_usd: 0 }).eq("id", B).select("id");
  record("R6", "even the owner cannot edit their booking directly (price)", (r6.error || r6.data?.length === 0) && sql(`select price_usd from bookings where id='${B}'`) === "30.00", errOf(r6) ?? "0 rows");
  const r7 = await loser.client.rpc("my_agenda");
  record("R7", "another player's agenda does not include it", !r7.error && !(r7.data ?? []).some((x) => x.id === B));
  const r8 = await anon.from("bookings").select("id").eq("id", B);
  record("R8", "a visitor (not signed in) reads nothing", (r8.error || r8.data?.length === 0), errOf(r8) ?? "0 rows");
  const q9 = await anon.rpc("booking_quote", { p_court: COURT2, p_start: at("18:00"), p_end: at("19:00") });
  const r9 = await anon.rpc("reserve_quoted", { p_court: COURT2, p_start: at("18:00"), p_end: at("19:00"), p_token: randomUUID(), p_quote: q9.data ?? {} });
  record("R9", "a visitor cannot book (reserve_quoted)", !!r9.error && sql(`select count(*) from bookings where court_id='${COURT2}' and start_at='${at("18:00")}'`) === "0", errOf(r9) ?? "booked!");
  const r10 = await winner.u.client.rpc("cancel_booking", { p_booking: B, p_club_caused: false });
  record("R10", "the owner can cancel", !r10.error && sql(`select status from bookings where id='${B}'`) === "cancelled", errOf(r10) ?? "");
  const r11 = await winner.u.client.rpc("cancel_booking", { p_booking: B, p_club_caused: false });
  record("R11", "cancelling again: not_confirmed (the app re-reads the booking on this)", errOf(r11)?.includes("not_confirmed"), errOf(r11) ?? "no error");

  // ---------------------------------------------------------------- B. hold_slot after 0065
  // ---------------------------------------------------------------- L. the legacy doors (hold_slot, book_at_desk)
  const web = (u, court, s, e) => u.client.rpc("hold_slot", { p_club: CLUB, p_court: court, p_start: at(s), p_end: at(e) }); // the pre-0.8.0 website's call
  const legacyHold = (u, court, s, e, token) => u.client.rpc("hold_slot", { p_club: CLUB, p_court: court, p_start: at(s), p_end: at(e), p_token: token });
  const legacyDesk = (u, court, s, e, token) => u.client.rpc("book_at_desk", { p_court: court, p_start: at(s), p_end: at(e), p_token: token });
  const slotRows = (court, s) => sql(`select count(*) from bookings where court_id='${court}' and start_at='${at(s)}'`);
  if (EXPECT === "closed") {
    console.log("--- L. legacy doors CLOSED (after S1): every pre-0.8.0 booking call answers update_required and records nothing");
    sql(`update clubs set payment_mode='at_desk' where id='${CLUB}'`);
    const l1 = await legacyDesk(U1, COURT2, "12:00", "13:00", randomUUID());
    record("L1", "book_at_desk (0.7.x app, pay at the club): update_required, nothing booked", errOf(l1)?.includes("update_required") && slotRows(COURT2, "12:00") === "0", errOf(l1) ?? "booked!");
    sql(`update clubs set payment_mode='simulated' where id='${CLUB}'`);
    const l2 = await legacyHold(U1, COURT2, "13:00", "14:00", randomUUID());
    record("L2", "hold_slot with a token (0.7.x app): update_required, nothing held", errOf(l2)?.includes("update_required") && slotRows(COURT2, "13:00") === "0", errOf(l2) ?? "held!");
    const l3 = await web(U2, COURT2, "14:00", "15:00");
    record("L3", "hold_slot with 4 named arguments (the pre-0.8.0 website): update_required, nothing held", errOf(l3)?.includes("update_required") && slotRows(COURT2, "14:00") === "0", errOf(l3) ?? "held!");
    const l4 = await anon.rpc("book_at_desk", { p_court: COURT2, p_start: at("15:00"), p_end: at("16:00"), p_token: randomUUID() });
    record("L4", "a visitor's book_at_desk: refused, nothing booked", !!l4.error && slotRows(COURT2, "15:00") === "0", errOf(l4) ?? "booked!");
    record("L5", "the doors stay closed: the setting still says refused after the run's calls", sql("select value from app_settings where key = 'legacy_booking'") === DOOR, DOOR);
  } else {
    console.log("--- L. legacy doors OPEN (before S1): the pre-0.8.0 calls still book (they stop at S1)");
    sql(`update clubs set payment_mode='at_desk' where id='${CLUB}'`);
    const l1 = await legacyDesk(U1, COURT2, "12:00", "13:00", randomUUID());
    record("L1o", "book_at_desk still books while the doors are open", !l1.error && !!rowOf(l1)?.booking_id, errOf(l1) ?? "");
  }

  console.log("--- B. holds through the API: reserve_quoted at an online-payment club (0.8.0 website and app)");
  sql(`update clubs set payment_mode='simulated' where id='${CLUB}'`);
  const app = (u, court, s, e, token) => reserve(u, court, s, e, token);
  if (EXPECT === "closed") console.log("  (B1–B3 test the pre-0.8.0 website's hold_slot call, closed after S1: not run; L3 checks it is refused)");
  else {
  const b0 = await web(U2, COURT3, "09:00", "10:00");
  record("B1", "the website's call (4 named arguments) works: no 'could not choose' ambiguity", !b0.error && !!rowOf(b0)?.booking_id, errOf(b0) ?? `status ${b0.status}`);
  // B1m (an old-style 4-argument overload added for a moment, so B1 can fail) changed a database function: it now runs
  // only in the local rehearsal (supabase/tests/legacy/post_s1_verify_local.sh, control "overload"), never on staging.
  const b0b = await web(U2, COURT3, "12:00", "13:00");
  record("B2", "a second website hold replaces the first, as before",
    !b0b.error && sql(`select status from bookings where id='${rowOf(b0).booking_id}'`) === "expired" && sql(`select status from bookings where id='${rowOf(b0b).booking_id}'`) === "pending");
  record("B3", "website holds carry no token", sql(`select count(*) from bookings where id in ('${rowOf(b0).booking_id}','${rowOf(b0b).booking_id}') and client_token is not null`) === "0");
  }
  const T3 = randomUUID();
  const h1 = await app(U1, COURT2, "18:00", "19:00", T3);
  const h2 = await app(U1, COURT2, "18:00", "19:00", T3);
  record("B4", "the app's call with a token: new, then the retry returns the same hold marked as a replay",
    rowOf(h1)?.already === false && rowOf(h2)?.booking_id === rowOf(h1)?.booking_id && rowOf(h2)?.already === true, errOf(h1) ?? errOf(h2) ?? "");
  record("B5", "one pending booking and one pending payment for that token",
    sql(`select count(*)||'/'||max(b.status::text)||'/'||max(p.status::text) from bookings b join payments p on p.booking_id=b.id where b.client_token='${T3}'`) === "1/pending/pending");
  const T4 = randomUUID();
  const hb = await Promise.all([1, 2, 3].map(() => app(U1, COURT2, "20:00", "21:00", T4)));
  const ids = new Set(hb.map((r) => rowOf(r)?.booking_id));
  record("B6", "three simultaneous app calls with one token: one booking", ids.size === 1 && !ids.has(undefined) && sql(`select count(*) from bookings where client_token='${T4}'`) === "1", hb.map((r) => errOf(r) ?? "ok").join(","));
  const h3 = await app(U1, COURT3, "20:00", "21:00", T4);
  record("B7", "same token, different court: refused", errOf(h3)?.includes("token_reused"), errOf(h3) ?? "no error");
  const busy = sql(`select (select count(*) from blocks where court_id='${COURT}' and period && tstzrange('${at("15:00")}','${at("16:00")}')) || ' block(s), ' || (select count(*) from bookings where court_id='${COURT}' and status in ('confirmed','pending') and tstzrange(start_at, end_at) && tstzrange('${at("15:00")}','${at("16:00")}')) || ' booking(s)'`);
  if (busy !== "0 block(s), 0 booking(s)") throw new Error(`B8 needs test court zz-api-1 free on ${day} 15:00–16:00 Beirut; it has ${busy} (staging data, not a test result)`);
  const [c1, c2] = await Promise.all([app(U1, COURT, "15:00", "16:00", randomUUID()), app(U2, COURT, "15:00", "16:00", randomUUID())]);
  const okB = [c1, c2].filter((r) => !r.error);
  record("B8", "two players hold the same slot at the same moment: one hold, the other slot_taken",
    okB.length === 1 && [c1, c2].some((r) => errOf(r)?.includes("slot_taken")), [c1, c2].map((r) => errOf(r) ?? "ok").join(","));
  const holder = okB[0] === c1 ? U1 : U2, other = holder === U1 ? U2 : U1;
  const hold = rowOf(okB[0]);
  const p1 = await other.client.from("payments").select("id").eq("id", hold.payment_id);
  record("R12", "another player cannot read that player's payment", p1.data?.length === 0, errOf(p1) ?? "");
  const p2 = await other.client.from("payments").update({ status: "paid" }).eq("id", hold.payment_id).select("id");
  record("R13", "nor mark it paid", (p2.error || p2.data?.length === 0) && sql(`select status from payments where id='${hold.payment_id}'`) === "pending", errOf(p2) ?? "0 rows");
  const p3 = await holder.client.rpc("confirm_payment", { p_payment: hold.payment_id, p_provider_ref: "x", p_total_usd: 21 });
  record("R14", "the owner cannot confirm their own payment directly (server only)", !!p3.error && sql(`select status from payments where id='${hold.payment_id}'`) === "pending", errOf(p3) ?? "confirmed!");

  // P needs the app sign-in on the payment routes (G1), kept on branch payments-g1 until in-app
  // payment is built; M2 leaves the website's routes as they are on main.
  const G1 = existsSync(new URL("../../src/lib/supabase/request.ts", import.meta.url));
  if (!G1) console.log("--- P. skipped: this branch's website has no app sign-in on the payment routes (G1 is on branch payments-g1)");
  if (G1) {
    // ---------------------------------------------------------------- P. the web payment route
    console.log(`--- P. /api/pay/simulate and /api/notify/email (this branch's web app at ${APP_URL}, pointed at staging)`);
    const pay = (body, headers = {}) => fetch(`${APP_URL}/api/pay/simulate`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    const bearer = (t) => ({ authorization: `Bearer ${t}` });
    const PAY = hold.payment_id;
    const status = () => sql(`select p.status||'/'||b.status from payments p join bookings b on b.id=p.booking_id where p.id='${PAY}'`);
    let r = await pay({ paymentId: PAY });
    record("P1", "no sign-in at all: 401", r.status === 401, `HTTP ${r.status} ${await r.text()}`);
    r = await pay({ paymentId: PAY }, { authorization: "Bearer not-a-token" });
    record("P2", "malformed bearer token: 401", r.status === 401, `HTTP ${r.status}`);
    r = await pay({ paymentId: PAY }, { authorization: `Basic ${Buffer.from("a:b").toString("base64")}` });
    record("P3", "'Basic' credentials: 401", r.status === 401, `HTTP ${r.status}`);
    const [h, , sig] = holder.token.split(".");
    const forged = `${h}.${Buffer.from(JSON.stringify({ sub: holder.id, role: "authenticated", aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.${sig}`;
    r = await pay({ paymentId: PAY }, bearer(forged));
    record("P4", "a token that decodes but is not signed by staging (owner's id inside): 401", r.status === 401, `HTTP ${r.status}`);
    r = await pay({ paymentId: PAY }, bearer(other.token));
    record("P5", "another player's real token for this payment: 404, nothing changes", r.status === 404 && status() === "pending/pending", `HTTP ${r.status}, ${status()}`);
    r = await pay({ paymentId: PAY, user_id: holder.id, profile_id: holder.id, userId: holder.id }, bearer(other.token));
    record("P6", "...even with the owner's id in the body: 404 (identity is never read from the body)", r.status === 404 && status() === "pending/pending", `HTTP ${r.status}`);
    const U3 = await player(3);
    await admin.auth.admin.deleteUser(U3.id);
    r = await pay({ paymentId: PAY }, bearer(U3.token));
    record("P7", "the token of a deleted account: 401", r.status === 401, `HTTP ${r.status}`);
    r = await pay({ paymentId: PAY }, bearer(holder.token));
    const body7 = await r.text();
    record("P8", "the owner's app token: paid, booking confirmed", r.status === 200 && status() === "paid/confirmed", `HTTP ${r.status} ${body7}, ${status()}`);
    r = await pay({ paymentId: PAY }, bearer(holder.token));
    record("P9", "paying again: 409 not_payable, still one payment", r.status === 409 && status() === "paid/confirmed", `HTTP ${r.status}`);

    // the website: cookie session made by the same library the web app uses
    const jar = new Map();
    const ssr = createServerClient(URL_, ANON, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (cs) => cs.forEach(({ name, value }) => jar.set(name, value)) } });
    const s1 = await ssr.auth.signInWithPassword({ email: other.email, password: PW });
    const cookie = [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
    const wh = await app(other, COURT3, "21:00", "22:00", randomUUID());   // post-S1: reserve_quoted (the website's path since 0130)
    const WPAY = rowOf(wh)?.payment_id;
    r = await pay({ paymentId: WPAY }, { cookie, authorization: "Bearer not-a-token" });
    record("P10", "website cookie plus a bad Authorization header: 401 (never falls back to the cookie)", r.status === 401, `HTTP ${r.status}`);
    r = await pay({ paymentId: WPAY }, { cookie });
    record("P11", "the website's cookie sign-in, unchanged: paid", !s1.error && r.status === 200 && sql(`select status from payments where id='${WPAY}'`) === "paid", `HTTP ${r.status} ${await r.text()}`);
    const n1 = await fetch(`${APP_URL}/api/notify/email`, { method: "POST", headers: bearer(holder.token) });
    const n2 = await fetch(`${APP_URL}/api/notify/email`, { method: "POST", headers: { authorization: "Bearer x.y.z" } });
    record("P12", "/api/notify/email: app token accepted, invalid token 401", n1.status === 200 && n2.status === 401, `${n1.status} / ${n2.status}`);
  }
  // ---------------------------------------------------------------- M. staff moves (0066)
  console.log("--- M. move_booking through the API: staff moves keep the club's length limits (0066) and the slot rules");
  // after P: switching the club to pay-at-the-club expires every open hold, by design
  sql(`update clubs set payment_mode='at_desk' where id='${CLUB}'; insert into club_staff (club_id, profile_id) values ('${CLUB}', '${U1.id}') on conflict do nothing;`);
  const limits = sql(`select slot_minutes||'/'||min_booking_minutes||'/'||max_booking_minutes from clubs where id='${CLUB}'`);
  record("M0", "club limits for this test (grid / minimum / maximum, minutes)", limits === "30/60/180", limits);
  const wk = await U1.client.rpc("staff_book", { p_club: CLUB, p_court: COURT3, p_start: at("09:00"), p_end: at("10:00"), p_name: "api-move", p_phone: null });
  const MB = wk.data;
  record("M1", "staff books a 1 h walk-in through the API", !wk.error && typeof MB === "string", errOf(wk) ?? "");
  // F1 (0099): the desk's call carries the price it shows and what it saw (court, start, end); here the booking's
  // current court and time (a fresh view). Since 0091 a move that changes a walk-in's price must be confirmed at the
  // price the database computes (quote_move shows it); a null price only moves when the price stays the same.
  // Since 0099 the older 4- and 5-argument calls refuse with move_needs_reload (a page from before 0099 reloads).
  const seenNow = () => { const [c, s, e] = sql(`select court_id||'|'||(to_json(start_at)#>>'{}')||'|'||(to_json(end_at)#>>'{}') from bookings where id='${MB}'`).split("|"); return { p_seen_court: c, p_seen_start: s, p_seen_end: e }; };
  const priced = (u, court, s0, e0, p, seen = seenNow()) =>
    u.client.rpc("move_booking_priced", { p_booking: MB, p_court: court, p_start: at(s0), p_end: at(e0), p_expected_price: p, ...seen });
  const move = (u, court, s0, e0) => priced(u, court, s0, e0, null);
  const span = () => sql(`select to_char(start_at at time zone '${TZ}','HH24:MI')||'-'||to_char(end_at at time zone '${TZ}','HH24:MI') from bookings where id='${MB}'`);
  const price = () => Number(sql(`select price_usd from bookings where id='${MB}'`));
  let m = await move(U1, COURT3, "09:00", "09:30");
  record("M2", "move to 30 min (below the 1 h minimum): bad_duration", errOf(m)?.includes("bad_duration"), errOf(m) ?? "moved!");
  m = await move(U1, COURT3, "09:00", "13:00");
  record("M3", "move to 4 h (above the 3 h maximum): bad_duration", errOf(m)?.includes("bad_duration"), errOf(m) ?? "moved!");
  record("M4", "...booking unchanged", span() === "09:00-10:00", span());
  // 14:00 onwards is free on test court 3 whether or not section P ran (P replaces a player's 12:00 hold).
  const p0 = price();
  m = await U1.client.rpc("move_booking", { p_booking: MB, p_court: COURT3, p_start: at("14:00"), p_end: at("15:00") });
  record("M5r", "the pre-0099 4-argument call is refused: move_needs_reload", errOf(m)?.includes("move_needs_reload"), errOf(m) ?? "moved!");
  m = await U1.client.rpc("move_booking_priced", { p_booking: MB, p_court: COURT3, p_start: at("14:00"), p_end: at("15:00"), p_expected_price: p0 });
  record("M5r2", "the pre-0099 5-argument call is refused: move_needs_reload", errOf(m)?.includes("move_needs_reload") && span() === "09:00-10:00", errOf(m) ?? "moved!");
  m = await move(U1, COURT3, "14:00", "15:30");
  record("M5a", "a move that would change the walk-in's price (1 h → 1 h 30) without a confirmed price: price_confirmation_needed",
    errOf(m)?.includes("price_confirmation_needed"), errOf(m) ?? "moved!");
  record("M5b", "...nothing moved, price unchanged", span() === "09:00-10:00" && price() === p0, `${span()} $${price()}`);
  const qm = await U1.client.rpc("quote_move", { p_booking: MB, p_court: COURT3, p_start: at("14:00"), p_end: at("15:30") });
  const qNew = Number(qm.data?.new), qCur = Number(qm.data?.current);
  const dbPrice = Number(sql(`select quote_price('${COURT3}', '${at("14:00")}', '${at("15:30")}')`));
  record("M5c", "quote_move shows the desk the current and the new price (the club's price for 1 h 30)",
    !qm.error && qCur === p0 && qNew === dbPrice && qNew !== p0 && qm.data?.kind === "reprice", errOf(qm) ?? JSON.stringify(qm.data));
  m = await priced(U1, COURT3, "14:00", "15:30", qNew + 1);
  record("M5d", "confirming a price that is not the database's: price_changed, nothing moved",
    errOf(m)?.includes("price_changed") && span() === "09:00-10:00" && price() === p0, errOf(m) ?? `moved! ${span()}`);
  m = await priced(U1, COURT3, "14:00", "15:30", qNew, { p_seen_court: COURT3, p_seen_start: at("08:00"), p_seen_end: at("09:00") });
  record("M5e", "a desk that saw an older court or time: booking_changed_elsewhere, nothing moved",
    errOf(m)?.includes("booking_changed_elsewhere") && span() === "09:00-10:00" && price() === p0, errOf(m) ?? `moved! ${span()}`);
  m = await priced(U1, COURT3, "14:00", "15:30", qNew);
  record("M5", "move to 1 h 30 at another time, confirmed at the quoted price: accepted, booking repriced",
    !m.error && span() === "14:00-15:30" && price() === qNew, errOf(m) ?? `${span()} $${price()}`);
  // M6: the slot grid (bookings_slot_validation) still refuses an off-grid move. The price is confirmed first, so the
  // grid check itself is what is reached and must refuse.
  const q6 = await U1.client.rpc("quote_move", { p_booking: MB, p_court: COURT3, p_start: at("14:10"), p_end: at("15:40") });
  m = await priced(U1, COURT3, "14:10", "15:40", Number(q6.data?.new));
  record("M6", "off the grid (14:10–15:40), price confirmed: not_on_grid (slot trigger), nothing moved",
    !q6.error && errOf(m)?.includes("not_on_grid") && span() === "14:00-15:30" && price() === qNew, `${errOf(q6) ?? ""}${errOf(m) ?? "moved!"} ${span()}`);
  m = await move(U2, COURT3, "16:00", "17:00");
  record("M7", "a player who is not staff: forbidden", errOf(m)?.includes("forbidden"), errOf(m) ?? "moved!");
  m = await priced(U2, COURT3, "16:00", "17:00", qNew);
  record("M7b", "...nor with a confirmed price", errOf(m)?.includes("forbidden") && span() === "14:00-15:30", errOf(m) ?? "moved!");
  sql(`delete from club_staff where profile_id='${U1.id}'`);

} catch (e) {
  record("X", "test run stopped", false, e.message);
} finally {
  cleanup();
  const left = sql(`select (select count(*) from auth.users where email like 'api-%@courtbook.test') + (select count(*) from clubs where slug = '${SLUG}')
                         + (select count(*) from courts where name like 'zz-api-%')`);
  record("Z1", "clean-up: no test players, test club, courts, bookings or payments left", left === "0", `left: ${left}`);
  const unrelated = sql(tc(`q() { echo "$2"; }; tc_unrelated ${SLUG} "${MINE}"`));
  record("U1", "nothing outside this run's fixtures changed: every other club, court, price, block, staff row, booking, payment, account count and setting identical",
    unrelated === UNRELATED_BEFORE, `${UNRELATED_BEFORE} → ${unrelated}`);
  const funcsAfter = sql(FUNCS);
  record("F1", "no database function changed: every public function's definition, privileges, security mode, settings and overload signature identical",
    funcsAfter === FUNCS_BEFORE, `${FUNCS_BEFORE} → ${funcsAfter}`);
  record("D9", `the legacy doors are still ${EXPECT} after clean-up`, doorIs(doorNow()), `legacy_booking = ${doorNow()}`);
}
const failed = results.filter((r) => !r.pass);
console.log(`\nchecks: ${results.length}, failures: ${failed.length}`);
if (failed.length) { console.log("FAILED: " + failed.map((f) => f.id).join(", ")); exitCode = 1; } else console.log("STAGING API OK");
process.exit(exitCode);
