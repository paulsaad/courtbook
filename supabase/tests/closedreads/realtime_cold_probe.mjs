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

// As on staging: two clients one after the other, three listeners each, everything in one tick, first subscriber of a
// Realtime nobody uses. With either kind of public key.
const PUB = process.env.PUBLISHABLE_KEY; console.log("publishable key available:", !!PUB);
const sub = (u, tag, key, how) => new Promise((resolve) => {
  const seen = [], w = []; const t0 = Date.now(), at = () => ((Date.now() - t0) / 1000).toFixed(1);
  class T extends WebSocket { constructor(a, b) { super(a, b); this.addEventListener("message", (e) => { const s = String(e.data); if (/"system"/.test(s)) w.push(`${at()} <- ${/"message":"(.{0,150})/.exec(s)?.[1]}`); }); }
    send(d) { const s = String(d), m = /"access_token":"([^"]+)"/.exec(s), ev = /"(phx_join|access_token)"/.exec(s)?.[1]; if (ev) w.push(`${at()} -> ${ev} as ${m ? role(m[1]) : "none"}`); super.send(d); } }
  const c = how === "new" ? createClient(API_URL, key, { accessToken: async () => u.token, realtime: { transport: T } })
    : createClient(API_URL, key, { ...opts, realtime: { transport: T }, global: { headers: { Authorization: `Bearer ${u.token}` } } });
  if (how === "old") c.realtime.setAuth(u.token);
  const go = () => { const ch = c.channel(`p-${tag}-${randomUUID().slice(0, 6)}`).on("system", {}, () => {}); for (const event of ["INSERT", "UPDATE"]) ch.on("postgres_changes", { event, schema: "public", table: "notices", filter: `profile_id=eq.${u.id}` }, () => seen.push(`${event}@${at()}`));
    ch.on("postgres_changes", { event: "DELETE", schema: "public", table: "notices" }, () => seen.push(`DELETE@${at()}`)); ch.subscribe((s) => { if (s === "SUBSCRIBED") resolve({ seen, w, stop: () => c.removeChannel(ch) }); }); };
  how === "new" ? c.realtime.setAuth().then(go) : go();
});
const X = await mk(), O = await mk(); let n = 0;
for (const [how, kind, key] of [["old", "publishable", PUB], ["old", "publishable", PUB], ["old", "publishable", PUB], ["old", "legacy", ANON_KEY], ["old", "legacy", ANON_KEY], ["new", "publishable", PUB], ["new", "publishable", PUB], ["new", "legacy", ANON_KEY], ["new", "legacy", ANON_KEY]]) {
  if (n++) execFileSync("bash", ["-c", "docker restart $(docker ps -qf name=supabase_realtime) >/dev/null"]);
  for (let i = 0; i < 60; i++) { const r = await fetch(`${API_URL}/realtime/v1/api/ping`, { headers: { apikey: ANON_KEY } }).catch(() => null); if (r && r.status < 500) break; await sleep(1000); }
  const x = await sub(X, "x", key, how), o = await sub(O, "o", key, how);
  const put = (u) => sql(`insert into public.notices (profile_id) values ('${u.id}') returning id`), touch = (ids) => sql(`update public.notices set read_at = now() where id in ('${ids.join("','")}')`);
  const a = [put(X), put(O)]; await sleep(8000); touch(a); await sleep(7000); const b = [put(X), put(O)]; await sleep(17000); touch(b); await sleep(4000); sql(`delete from public.notices`); await sleep(3000);
  console.log(`TRIAL ${n} ${how} code, ${kind} key; Realtime's table: ${sql("select string_agg(claims_role::text, ',') from realtime.subscription")}\n  X ${x.w.join(" | ")} => ${x.seen.join(" ") || "NOTHING"}\n  O ${o.w.join(" | ")} => ${o.seen.join(" ") || "NOTHING"}`);
  await x.stop(); await o.stop();
}
process.exit(0);
