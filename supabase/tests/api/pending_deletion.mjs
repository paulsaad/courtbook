// 0175 (28 Dec, Aux's question): "Delete my account now…" while the 24-hour request runs, through the website's REAL
// Apple routes and the REAL database with its gate live. Faked: Supabase Auth (token check: shims/authjs.mjs; admin
// calls: below) and Apple (the fallback method exchanges nothing with it). LOCAL ONLY.
//   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh && SCRIPT=pending_deletion.mjs PSQL="sudo -u postgres psql" bash supabase/tests/api/journey.sh
import { createRequire } from "node:module";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { API_URL, API_DB, ANON_KEY, asUser, jwt } from "./lib.mjs";
const require = createRequire(import.meta.url);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: API_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON_KEY, APPLE_TEAM_ID: "ABCDE12345",
  APPLE_KEY_ID: "KEY1234567", APPLE_CLIENT_ID: "app.courtbook.mobile", DELETION_INTENT_SECRET: "i".repeat(40),
  APPLE_SIGNIN_KEY: generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString() });
const db = new Client({ connectionString: `postgresql:///${API_DB}?host=/var/run/postgresql` }); await db.connect();
const one = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] ?? {})[0];

// Supabase Auth's admin calls (no Auth server here): every account has an Apple identity
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input.url ?? String(input);
  if (/appleid\.apple\.com/.test(url)) throw new Error("Apple must not be asked");
  const m = /\/auth\/v1\/admin\/users\/([0-9a-f-]+)/.exec(url);
  if (!m) return realFetch(input, init);
  const b = init?.body ? JSON.parse(init.body) : {};
  return new Response(JSON.stringify({ id: m[1], identities: [{ provider: "apple", identity_data: { sub: "apple-x" } }], app_metadata: b.app_metadata ?? {} }), { status: 200, headers: { "content-type": "application/json" } });
};
const intentRoute = await import("../../../src/app/api/account/apple-delete/intent/route.ts");
const deleteRoute = await import("../../../src/app/api/account/apple-delete/route.ts");
await db.query("insert into deletion_worker (last_run_at) values (now()) on conflict do nothing").catch(() => {});   // the automatic processing runs
await db.query("update deletion_worker set last_run_at = now()");
let oks = 0, fails = 0;
const rep = (n, c, d) => { c ? oks++ : fails++; console.log(`${c ? "ok   " : "FAIL "} ${n}${c ? "" : `  [${JSON.stringify(d)}]`}`); };
const token = (id, ago) => jwt({ sub: id, role: "authenticated", amr: [{ method: "oauth", timestamp: Math.floor(Date.now() / 1000) - ago }], session_id: randomUUID() });
const post = async (route, tok, body) => { const r = await route.POST(new Request("https://courtbook.example/x", { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body: JSON.stringify(body ?? {}) })); return { status: r.status, body: await r.json() }; };
async function person() {
  const id = randomUUID();
  await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${id}@pending.test`]);
  await db.query("update profiles set name = 'Pending', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1", [id]);
  const { error } = await asUser(id).rpc("request_account_deletion", { p_via: "app" });
  if (error) throw new Error(error.message);
  return id;
}
const stateOf = (id) => one("select status from account_deletions where subject_id = $1 order by requested_at desc limit 1", [id]);

const a = await person();
rep("N1 the gate is live: the recent-sign-in call itself is refused for a requested account", (await asUser(a).rpc("recently_authenticated")).error?.message === "account_closed");
const t = token(a, 5);
const i = await post(intentRoute, t);
rep("N2 the intent route answers a requested account", i.status === 200 && Boolean(i.body.intent), i);
const d = await post(deleteRoute, t, { method: "fallback", intent: i.body.intent });
rep("N3 'delete now' through the Apple route closes the account", d.status === 200 && d.body.closed === true && !["requested", "cancelled"].includes(await stateOf(a)), { d, st: await stateOf(a) });
const b = await person(), old = token(b, 3600);
const e = await post(deleteRoute, old, { method: "fallback", intent: (await post(intentRoute, old)).body.intent });
rep("N4 an old sign-in is asked to sign in again; still requested", e.status === 409 && e.body.error === "reauth_required" && (await stateOf(b)) === "requested", { e, st: await stateOf(b) });
const c = await person();
const k = await asUser(c, 3600).rpc("close_my_account", { p_via: "app" });
rep("N5 the database itself refuses an old sign-in on the direct close", /reauth_required/.test(k.error?.message ?? ""), k);
const w = await asUser(c, 5).rpc("close_my_account", { p_via: "app" });
rep("N6 the direct close (Android, email code) works from the requested state", !w.error && !["requested", "cancelled"].includes(await stateOf(c)), w);
console.log(`summary: ${oks} ok, ${fails} FAIL`);
await db.end(); process.exit(fails ? 1 : 0);
