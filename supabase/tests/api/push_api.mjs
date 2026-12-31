// 0124 through the real API path (PostgREST, as Supabase runs it): the exact answer SHAPES the app parses
// (CONTRACT-080 §3, §4), the anon forget, and the push_sender role's reach. LOCAL ONLY.
//   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh && PSQL="sudo -u postgres psql" bash supabase/tests/api/push_api.sh
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createRequire } from "node:module";
import { API_URL, ANON_KEY, API_DB, jwt, asAnon } from "./lib.mjs";
const require = createRequire(import.meta.url);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const db = new Client({ connectionString: `postgresql:///${API_DB}?host=/var/run/postgresql` }); await db.connect();
const delivery = async (v) => db.query("update app_settings set value = $1 where key = 'push_delivery'", [v]);   // the database owner only

let fails = 0, n = 0;
const ok = (name, cond, detail = "") => { n++; if (cond) console.log(`ok   ${name}`); else { fails++; console.log(`FAIL ${name}${detail ? `: ${detail}` : ""}`); } };
const opts = (token) => ({ auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
const session = (id, sid = randomUUID()) => createClient(API_URL, ANON_KEY, opts(jwt({ sub: id, role: "authenticated", session_id: sid })));
const sender = () => createClient(API_URL, ANON_KEY, opts(jwt({ role: "push_sender" })));
const P1 = "11111111-1111-1111-1111-111111111111", P2 = "22222222-2222-2222-2222-222222222222";
const inst = randomUUID(), tok = "ExponentPushToken[api-shape-test-0001]";

const a = session(P1, randomUUID());
// A1 (8 Dec): while delivery is off (0135's default), registration is refused with the code the app reads, nothing is
// stored, and unregister still answers
await delivery("off");
const r0 = await a.rpc("register_push_device", { p_installation: inst, p_token: tok, p_platform: "android", p_build: "0.8.0" });
const stored0 = (await db.query("select count(*)::int c from push_devices where installation = $1", [inst])).rows[0].c;
ok("API0 delivery off: register answers the error message 'push_disabled' (the code) and stores nothing", r0.error?.message === "push_disabled" && stored0 === 0, JSON.stringify([r0, stored0]));
const f0 = await asAnon().rpc("forget_push_device", { p_installation: inst, p_device_secret: "0".repeat(64) });
ok("API0b delivery off: unregister still answers (the plain string 'stale' for a device that is not there)", !f0.error && f0.data === "stale", JSON.stringify(f0));
await delivery("on");   // the 0124 shapes below are what the app reads once push is activated
const r1 = await a.rpc("register_push_device", { p_installation: inst, p_token: tok, p_platform: "android", p_build: "0.8.0" });
ok("API1 register (bind): a JSON object {device_secret: 64-hex string, badge: integer, g: integer}",
   !r1.error && r1.data && Object.keys(r1.data).sort().join() === "badge,device_secret,g" && /^[0-9a-f]{64}$/.test(r1.data.device_secret)
   && Number.isInteger(r1.data.badge) && Number.isInteger(r1.data.g), JSON.stringify(r1));
const r2 = await a.rpc("register_push_device", { p_installation: inst, p_token: tok, p_platform: "android", p_build: "0.8.0" });
ok("API2 heartbeat: device_secret is JSON null (not absent), g grows", !r2.error && r2.data.device_secret === null && "device_secret" in r2.data && r2.data.g > r1.data.g, JSON.stringify(r2));
const r3 = await a.rpc("register_push_device", { p_installation: inst, p_token: tok, p_platform: "android", p_build: "0.8.0", p_rotate: true });
ok("API3 p_rotate: a new secret", !r3.error && /^[0-9a-f]{64}$/.test(r3.data.device_secret) && r3.data.device_secret !== r1.data.device_secret);
const b = session(P2);
const r4 = await b.rpc("register_push_device", { p_installation: inst, p_token: tok, p_platform: "android", p_build: "0.8.0" });
ok("API4 another account without proof: error message 'installation_bound' (the code)", r4.error?.message === "installation_bound", JSON.stringify(r4.error));
const f1 = await asAnon().rpc("forget_push_device", { p_installation: inst, p_device_secret: r1.data.device_secret });
ok("API5 forget with an OLD secret, as a visitor (no session): the plain string 'stale'", !f1.error && f1.data === "stale", JSON.stringify(f1));
const f2 = await asAnon().rpc("forget_push_device", { p_installation: inst, p_device_secret: r3.data.device_secret });
ok("API6 forget with the current secret: 'forgotten'", !f2.error && f2.data === "forgotten", JSON.stringify(f2));
const reg = await asAnon().rpc("register_push_device", { p_installation: inst, p_token: tok, p_platform: "ios", p_build: null });
ok("API7 a visitor cannot register", !!reg.error);
const p = await a.rpc("push_preferences");
ok("API8 push_preferences: ONE JSON object {messages, games, bookings} (not a list)", !p.error && !Array.isArray(p.data) && JSON.stringify(p.data) === JSON.stringify({ messages: true, games: true, bookings: true }), JSON.stringify(p));
const s = await a.rpc("set_push_preferences", { p_messages: true, p_games: false, p_bookings: true });
ok("API9 set_push_preferences returns the same object", !s.error && !Array.isArray(s.data) && JSON.stringify(s.data) === JSON.stringify({ messages: true, games: false, bookings: true }), JSON.stringify(s));
await a.rpc("set_push_preferences", { p_messages: true, p_games: true, p_bookings: true });
const m0 = await a.rpc("mark_notices_read_v", { p_items: [] });
const m1 = await a.rpc("mark_notices_read_v", { p_items: [], p_read_via: "app-activity" });
const m2 = await a.rpc("mark_notices_read_v", { p_items: [], p_read_via: "nope" });
ok("API10 mark_notices_read_v: old callers (items only) and p_read_via both resolve; same shape; an unknown via is 'bad_items'",
   !m0.error && !m1.error && JSON.stringify(m0.data) === JSON.stringify({ stale: [], marked: 0, unknown: [] }) && m2.error?.message === "bad_items",
   JSON.stringify([m0, m1, m2.error]));
const sp = sender();
const prep = await sp.rpc("push_prepare", { p_accounts: 10 });
ok("API11 push_sender (its own JWT role) runs push_prepare", !prep.error, JSON.stringify(prep.error));
const bk = await sp.rpc("t_book_at_desk", { p_court: randomUUID(), p_start: new Date().toISOString(), p_end: new Date().toISOString(), p_token: randomUUID() });
const rd = await sp.from("bookings").select("id").limit(1);
const pay = await sp.from("payments").select("id").limit(1);
ok("API12 push_sender is refused a booking function and the bookings and payments tables", !!bk.error && !!rd.error && !!pay.error, JSON.stringify([bk.error?.code, rd.error?.code, pay.error?.code]));
await delivery("off"); await db.end();
console.log(fails === 0 ? `PASSED ${n} of ${n}` : `FAILED ${fails} of ${n}`);
process.exit(fails === 0 ? 0 : 1);
