// What identity does a channel really carry, on the wire and in Realtime's own table? LOCAL stack only.
import { createClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
const { API_URL, ANON_KEY, SERVICE_ROLE_KEY } = process.env;
if (!/^http:\/\/127\.0\.0\.1:/.test(API_URL ?? "")) process.exit(2);
const sql = (q) => execFileSync("psql", ["postgresql://postgres:postgres@127.0.0.1:54322/postgres", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
console.log("node", process.version, "native WebSocket", typeof WebSocket);
const role = (t) => { try { const [h, b] = t.split("."); return `${JSON.parse(Buffer.from(b, "base64url")).role}(${JSON.parse(Buffer.from(h, "base64url")).alg})`; } catch { return String(t).slice(0, 14); } };
const wire = []; class Spy extends WebSocket {
  constructor(u, p) { super(u, p); wire.push(`open apikey=${role(new URL(u).searchParams.get("apikey"))}`); this.addEventListener("message", (e) => { const s = String(e.data); if (/system|error|presence_state/.test(s) || /phx_reply/.test(s)) wire.push(`<- ${s.slice(0, 230)}`); }); }
  send(d) { const s = String(d), m = /"access_token":"([^"]+)"/.exec(s); wire.push(`-> ${/"(phx_join|access_token|heartbeat|phx_leave)"/.exec(s)?.[1]} token=${m ? role(m[1]) : "none"}`); super.send(d); } }
const opts = { auth: { persistSession: false, autoRefreshToken: false } }, rt = { realtime: { transport: Spy } };
const admin = createClient(API_URL, SERVICE_ROLE_KEY, opts);
const mk = async () => { const email = `u-${randomUUID()}@t.test`, password = randomUUID(); const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error;
  const s = await createClient(API_URL, ANON_KEY, opts).auth.signInWithPassword({ email, password }); return { id: data.user.id, token: s.data.session.access_token }; };
sql(`create table public.notices (id uuid primary key default gen_random_uuid(), profile_id uuid not null, read_at timestamptz); alter table public.notices enable row level security;
 create policy own on public.notices for select to authenticated using (profile_id = auth.uid()); revoke all on public.notices from anon, authenticated; grant select on public.notices to authenticated;`);
if (sql("select count(*) from pg_publication where pubname = 'supabase_realtime'") === "0") sql("create publication supabase_realtime");
sql("alter publication supabase_realtime add table public.notices");
console.log("filter check:", sql("select pg_get_functiondef('realtime.subscription_check_filters'::regproc)").split("\n").filter((l) => /privilege|claims|role/i.test(l)).join(" | "));
const ways = {
  "A setAuth(token) without waiting (the staging check so far)": (u) => { const c = createClient(API_URL, ANON_KEY, { ...opts, ...rt, global: { headers: { Authorization: `Bearer ${u.token}` } } }); c.realtime.setAuth(u.token); return c; },
  "B accessToken hook": (u) => createClient(API_URL, ANON_KEY, { ...rt, accessToken: async () => u.token }),
  "C setAuth awaited": async (u) => { const c = createClient(API_URL, ANON_KEY, { ...opts, ...rt }); await c.realtime.setAuth(u.token); return c; },
  "D a signed-in client, as the app and the website": async (u) => { const c = createClient(API_URL, ANON_KEY, { ...opts, ...rt }); await c.auth.setSession({ access_token: u.token, refresh_token: "x" }); return c; },
};
for (const [name, f] of Object.entries(ways)) {
  wire.length = 0; const u = await mk(), seen = [], c = await f(u);
  const ch = c.channel(`w-${randomUUID().slice(0, 6)}`).on("system", {}, () => {}).on("postgres_changes", { event: "INSERT", schema: "public", table: "notices", filter: `profile_id=eq.${u.id}` }, () => seen.push("INSERT"));
  ch.subscribe(); await sleep(9000);
  const rows = sql("select string_agg(claims_role::text || ' ' || (claims->>'role'), ', ') from realtime.subscription");
  sql(`insert into public.notices (profile_id) values ('${u.id}')`); await sleep(5000);
  console.log(`WAY ${name}\n  received: ${seen.join(",") || "NOTHING"}; realtime.subscription: ${rows || "no row"}\n  ${wire.join("\n  ")}`);
  await c.removeChannel(ch); await sleep(1500);
}
process.exit(0);
