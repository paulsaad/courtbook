// Deterministic two-session race (10 Dec night): replaces "hold a transaction with pg_sleep and hope the other call
// arrives in time". Session A runs its statement INSIDE an open transaction; session B's statement is started; the
// helper waits until B is proven blocked on a lock (pg_stat_activity.wait_event_type = 'Lock'); only then is A
// committed (or rolled back), and B's answer collected. If B never blocks (it finished, or 10 s passed), the result
// says waited=false and the caller's check fails: an interleaving is never assumed.
//   node lockstep.mjs <db> <a_sub|-> <a_sql> <b_sub|-> <b_sql> [commit|rollback]
// <sub> = the signed-in user (role authenticated, request.jwt.claim.sub), or - for the database owner.
// Prints one JSON line: {"waited": bool, "a": {"ok": bool, "value"|"error"}, "b": {...}}. LOCAL ONLY (socket, postgres).
import { createRequire } from "node:module";
const { Client } = createRequire(import.meta.url)(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const [db, aSub, aSql, bSub, bSql, end = "commit"] = process.argv.slice(2);
const conn = async (sub) => {
  const c = new Client({ host: process.env.PGSOCKET ?? "/var/run/postgresql", database: db, user: "postgres" });
  await c.connect();
  if (sub && sub !== "-") { await c.query("set role authenticated"); await c.query("select set_config('request.jwt.claim.sub', $1, false)", [sub]); }
  c.pid = (await c.query("select pg_backend_pid() p")).rows[0].p;
  return c;
};
const val = (r) => { const row = r.rows[0]; return row ? Object.values(row)[0] : null; };
const run = async (c, sql) => { try { return { ok: true, value: val(await c.query(sql)) }; } catch (e) { return { ok: false, error: e.message }; } };
const watch = await conn("-"), a = await conn(aSub), b = await conn(bSub);
await a.query("begin");
const ra = await run(a, aSql);
let doneB = false;
const pb = run(b, bSql).then((r) => { doneB = true; return r; });
let waited = false;
for (let i = 0; i < 1000 && !doneB; i++) {
  const w = (await watch.query("select wait_event_type from pg_stat_activity where pid = $1", [b.pid])).rows[0];
  if (w?.wait_event_type === "Lock") { waited = true; break; }
  await new Promise((r) => setTimeout(r, 10));
}
await a.query(end === "rollback" ? "rollback" : (ra.ok ? "commit" : "rollback"));
const rb = await pb;
console.log(JSON.stringify({ waited, a: ra, b: rb }));
for (const c of [a, b, watch]) await c.end();
