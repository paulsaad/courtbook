// See activation.sh. Every step is the real file, applied as staging-db applies it (one transaction, psql -1).
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { jwt, API_URL, API_DB, ANON_KEY } from "../api/lib.mjs";
const P = (process.env.PSQL ?? "psql").split(" ");
const args = (db, ...a) => [...P.slice(1), "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-d", db, ...a];
const psql = (...a) => { const r = spawnSync(P[0], args(API_DB, ...a), { encoding: "utf8" }); return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() }; };
const q = (sql) => { const r = psql("-c", sql); if (!r.ok) throw new Error(r.err); return r.out; };
const file = (f) => psql("-1", "-f", f);
const M75 = "supabase/migrations/0175_closed_account_reads.sql", M76 = "supabase/migrations/0176_s18_internal_helper_grants.sql", D75 = "supabase/rollback/0175_down.sql", D76 = "supabase/rollback/0176_down.sql";
const fp = () => (psql("-f", "supabase/tools/attest/schema_fingerprint.sql").out.match(/^schema (\w+)/m) ?? [])[1];
const gateSet = () => q("select coalesce(string_agg(d.datname || ':' || c, ' '), 'none') from pg_db_role_setting s join pg_roles r on r.oid = s.setrole and r.rolname = 'authenticator' left join pg_database d on d.oid = s.setdatabase, unnest(s.setconfig) c where c like 'pgrst.db_pre_request%'");
const policies = () => q("select count(*) from pg_policy where polname = 'closed accounts read nothing'");
let pass = 0, fail = 0;
const ok = (n, c, d = "") => { c ? pass++ : fail++; console.log(`${c ? "ok  " : "FAIL"} ${n}${d !== "" ? `  [${String(d).slice(0, 400)}]` : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const token = (id) => jwt({ sub: id, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }], session_id: randomUUID() });
const call = async (tok, path, body) => {
  const t0 = performance.now();
  try {
    const r = await fetch(`${API_URL}/rest/v1/${path}`, { method: body === undefined ? "GET" : "POST", headers: { apikey: ANON_KEY, authorization: `Bearer ${tok ?? ANON_KEY}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, json, ms: performance.now() - t0 };
  } catch (e) { return { status: 0, json: String(e), ms: performance.now() - t0 }; }
};
function person() {
  const id = randomUUID();
  q(`insert into auth.users (id, email) values ('${id}', '${id}@act.test'); update profiles set name = 'Act', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = '${id}'; insert into notifications (profile_id, kind, body) values ('${id}', 'booking_confirmed', 'b')`);
  return { id, tok: token(id) };
}
const request = (p) => q(`select set_config('request.jwt.claim.sub', '${p.id}', false), request_account_deletion('app')`);
const gated = (r) => r.status === 403 && r.json?.message === "account_closed";
/** What one account sees, status and body: compared before the gate and after its undo. */
const LOOK = ["notifications?select=kind,body", "profiles?select=name,roles&limit=3&order=id", "clubs?select=slug&order=slug&limit=5", "bookings?select=id", "rpc/my_levels", "rpc/unread_notice_counts", "rpc/my_account_deletion", "rpc/my_clubs"];
const look = async (tok) => { const o = {}; for (const p of LOOK) { const r = await call(tok, p, p.startsWith("rpc/") ? {} : undefined); const b = JSON.stringify(r.json); o[p] = `${r.status} ${p.includes("deletion") ? "" : b}`; } return JSON.stringify(o); };
/** Traffic: open accounts and visitors, reads and a write each, until stopped. */
function traffic(people, extra = []) {
  let on = true; const seen = [];
  const one = async (tok, path, body, who) => { while (on) { const r = await call(tok, path, body); seen.push({ ...r, path, who, at: Date.now() }); } };
  const jobs = [...people.flatMap((p) => [one(p.tok, "notifications?select=body", undefined, "open"), one(p.tok, "rpc/unread_notice_counts", {}, "open"), one(p.tok, "rpc/set_player_level", { p_sport: "padel", p_level: 3 }, "open")]), one(null, "clubs?select=slug&limit=5", undefined, "visitor"), ...extra.map((p) => one(p.tok, "notifications?select=body", undefined, "requested"))];
  return { seen, stop: async () => { on = false; await Promise.all(jobs); return seen; } };
}
const bad = (s, who) => s.filter((r) => (who ? r.who === who : r.who !== "requested") && !(r.status >= 200 && r.status < 300));
const worst = (s) => `${s.length} requests, longest ${Math.round(Math.max(...s.map((r) => r.ms)))} ms`;

const people = [person(), person(), person()], late = person(), gone = person(), quiet = person();   // quiet: compared, so never written to
request(gone);
const fp0 = fp(), look0 = await look(quiet.tok), gone0 = await look(gone.tok);
ok("S0 start: 0174, no gate anywhere, all calls answered", gateSet() === "none" && policies() === "0" && !/"[45]\d\d /.test(look0), `${fp0} ${gateSet()}`);

// ---- a failed application, and one cut off half way
let t = traffic(people);
writeFileSync("/tmp/act_fail.sql", readFileSync(M75, "utf8") + "\nselect 1/0;\n");
const f1 = psql("-1", "-f", "/tmp/act_fail.sql");
ok("F1 an error at the very end of 0175: nothing of it stays", !f1.ok && fp() === fp0 && gateSet() === "none" && policies() === "0" && q("select count(*) from pg_namespace where nspname = 'private'") === "0", f1.err.split("\n").pop());
writeFileSync("/tmp/act_cut.sql", readFileSync(M75, "utf8") + "\nselect pg_sleep(30);\n");
const cut = spawn(P[0], args(API_DB, "-1", "-f", "/tmp/act_cut.sql"), { stdio: "ignore" }), cutEnd = new Promise((r) => cut.on("exit", r));
for (let i = 0; i < 100 && q("select count(*) from pg_stat_activity where query like '%pg_sleep(30)%' and pid <> pg_backend_pid() and state = 'active'") === "0"; i++) await sleep(50);
q("select pg_terminate_backend(pid) from pg_stat_activity where query like '%pg_sleep(30)%' and pid <> pg_backend_pid()"); await cutEnd;
ok("F2 the applying session is cut off just before its commit: nothing of it stays", fp() === fp0 && gateSet() === "none" && policies() === "0");
await sleep(500); let s = await t.stop();
ok("F3 no player's request failed through both", bad(s).length === 0, `${worst(s)}; ${JSON.stringify(bad(s)[0] ?? "")}`);
ok("F4 and everything answers as before", (await look(quiet.tok)) === look0 && (await look(gone.tok)) === gone0);

// ---- the application, with traffic
t = traffic(people, [gone]); await sleep(800);
const a75 = file(M75), committed = Date.now();
let firstGate = null; for (let i = 0; i < 200 && !firstGate; i++) { if (gated(await call(gone.tok, "rpc/my_levels", {}))) firstGate = Date.now() - committed; else await sleep(20); }
await sleep(1500); s = await t.stop();
ok("A1 0175 applies while requests run", a75.ok, a75.ok ? "" : a75.err.slice(-200));
ok("A2 no open account's or visitor's request failed, before, during or after", bad(s).length === 0, `${worst(s)}; ${JSON.stringify(bad(s)[0] ?? "")}`);
ok("A3 PostgREST takes the gate up by itself (the migration's own notify)", firstGate !== null, `${firstGate} ms after psql returned`);
const goneRows = s.filter((r) => r.who === "requested" && r.at > committed + 50 && r.status === 200 && Array.isArray(r.json) && r.json.length > 0);
ok("A4 until then the read policies already hide the requested account's rows", goneRows.length === 0, `${s.filter((r) => r.who === "requested" && r.at > committed && r.status === 200).length} answers in that moment, all empty`);
const many = await Promise.all(Array.from({ length: 60 }, () => call(gone.tok, "notifications?select=body")));
ok("A5 every pooled connection has the gate: 60 parallel requests refused", many.every(gated), JSON.stringify([...new Set(many.map((r) => r.status))]));
ok("A6 the setting is on this database only", gateSet() === `${API_DB}:pgrst.db_pre_request=private.request_gate`, gateSet());
q("select pg_terminate_backend(pid) from pg_stat_activity where usename = 'authenticator'"); await sleep(1500);
for (let i = 0; i < 60 && (await call(null, "clubs?select=slug&limit=1")).status !== 200; i++) await sleep(250);
ok("A7 after every connection was dropped, the new ones have the gate too", gated(await call(gone.tok, "rpc/my_levels", {})) && (await call(people[0].tok, "rpc/my_levels", {})).status === 200);

// ---- stopped between 0175 and 0176
ok("P1 0175 alone is complete: open accounts work, the gate holds, only the final check is missing", (await look(quiet.tok)) === look0 && gated(await call(gone.tok, "rpc/my_levels", {})));
{ const r = file(M76); ok("P2 0176 then applies", r.ok, r.err.slice(-300)); }

// ---- a request already running when its account asks for deletion
q(`create or replace function public.act_slow() returns setof text language plpgsql volatile security invoker as $f$ begin perform pg_sleep(1.5); return query select body from notifications; end $f$; grant execute on function public.act_slow() to authenticated; notify pgrst, 'reload schema'`); await sleep(1200);
const running = call(late.tok, "rpc/act_slow", {}); await sleep(500); request(late); const requestedAt = Date.now(), r1 = await running, r2 = await call(late.tok, "rpc/act_slow", {});
ok("R1 a call already running: its reads after the request find no row", r1.status === 200 && r1.json.length === 0, JSON.stringify(r1.json));
ok("R2 the very next call is refused", gated(r2), `${Date.now() - requestedAt} ms after the request`);
q("drop function public.act_slow()");
const keep = await call(late.tok, "rpc/cancel_account_deletion", {});
ok("R3 'Keep my account' and everything reads again at once", keep.status < 300 && (await call(late.tok, "notifications?select=body")).json?.length === 1);

// ---- the undo, twice, with traffic; then on again
t = traffic(people); await sleep(500);
const u1 = file(D76), u2 = file(D75); await sleep(1200);
const again = file(D75); await sleep(800); s = await t.stop();
ok("U1 the undo applies while requests run", u1.ok && u2.ok, u1.ok && u2.ok ? "" : u1.err + u2.err);
ok("U2 no request failed: PostgREST never calls a function that is gone", bad(s).length === 0, `${worst(s)}; ${JSON.stringify(bad(s)[0] ?? "")}`);
ok("U3 the setting is gone, the gate function is kept and empty", gateSet() === "none" && q("select to_regprocedure('private.request_gate()') is not null") === "t");
ok("U4 the undo run again does no harm", again.ok && fp() === fp0, again.ok ? "" : again.err.slice(-200));
ok("U5 the API answers exactly as before the gate, for an open and for a requested account", (await look(quiet.tok)) === look0 && (await look(gone.tok)) === gone0, (await look(gone.tok)) === gone0 ? "" : `${gone0} / ${await look(gone.tok)}`);
ok("U6 the schema is exactly 0174's", fp() === fp0, fp());
ok("U7 applied again: the gate is back", file(M75).ok && file(M76).ok && await (async () => { for (let i = 0; i < 100; i++) { if (gated(await call(gone.tok, "rpc/my_levels", {}))) return true; await sleep(50); } return false; })());

// ---- control: the wrong undo (function dropped while the setting names it) must show as failures
q("drop schema private cascade"); await sleep(300);
const broken = await call(people[0].tok, "clubs?select=slug&limit=1");
ok("C1 (control) dropping the function while PostgREST still names it fails every request: why the undo keeps it", broken.status >= 400, `${broken.status} ${broken.json?.message ?? ""}`);
console.log(`activation: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
