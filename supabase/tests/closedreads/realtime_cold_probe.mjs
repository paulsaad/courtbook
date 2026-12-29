// Why was X's channel silent on staging (run 52554798170) while O's worked? Tried on a REAL Realtime server (supabase
// start, on the runner), each trial after restarting it, so that X is the first subscriber of a server with nobody on it.
// Prints what each channel was told and what it received. LOCAL stack only.
import { createClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
const { API_URL, ANON_KEY, SERVICE_ROLE_KEY } = process.env;
if (!/^http:\/\/127\.0\.0\.1:/.test(API_URL ?? "")) { console.log("local stack only"); process.exit(2); }
const DB = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const sql = (q) => execFileSync("psql", [DB, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(API_URL, SERVICE_ROLE_KEY, opts);
const mk = async (tag) => {
  const email = `${tag}-${randomUUID()}@t.test`, password = randomUUID();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error;
  const s = await createClient(API_URL, ANON_KEY, opts).auth.signInWithPassword({ email, password });
  return { id: data.user.id, token: s.data.session.access_token };
};
sql(`create table if not exists public.notices (id uuid primary key default gen_random_uuid(), profile_id uuid not null, read_at timestamptz);
 alter table public.notices enable row level security; drop policy if exists own on public.notices; create policy own on public.notices for select to authenticated using (profile_id = auth.uid());
 grant select on public.notices to authenticated; `);
if (sql("select count(*) from pg_publication where pubname = 'supabase_realtime'") === "0") sql("create publication supabase_realtime");
if (sql("select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'notices'") === "0") sql("alter publication supabase_realtime add table public.notices");
console.log("published:", sql("select string_agg(schemaname || '.' || tablename, ',') from pg_publication_tables where pubname = 'supabase_realtime'"), "| wal_level", sql("show wal_level"));
const subs = () => sql("select count(*) from realtime.subscription");
const sub = (u, tag, t0) => new Promise((resolve) => {
  const o = { seen: [], log: [], ready: null }; const at = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
  const c = createClient(API_URL, ANON_KEY, { ...opts, global: { headers: { Authorization: `Bearer ${u.token}` } } }); c.realtime.setAuth(u.token);
  const ch = c.channel(`p-${tag}-${randomUUID().slice(0, 6)}`)
    .on("system", {}, (m) => { o.log.push(`${at()} system ${m.extension} ${m.status}: ${m.message}`); if (m.extension === "postgres_changes" && m.status === "ok") o.ready = Date.now(); })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "notices", filter: `profile_id=eq.${u.id}` }, () => o.seen.push(`INSERT ${at()}`))
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notices", filter: `profile_id=eq.${u.id}` }, () => o.seen.push(`UPDATE ${at()}`));
  const give = setTimeout(() => { o.log.push("not subscribed in 40 s"); resolve(o); }, 40000);
  ch.subscribe((s) => { o.log.push(`${at()} ${s}`); if (s === "SUBSCRIBED") { clearTimeout(give); resolve(o); } });
  o.stop = () => c.removeChannel(ch);
});
const X = await mk("x"), O = await mk("o");
let n = 0;
for (const wait of [true, false, false, false, false, true, true]) {
  n++;
  if (n > 1) execFileSync("bash", ["-c", "docker restart $(docker ps -qf name=supabase_realtime) >/dev/null"]);
  for (let i = 0; i < 60; i++) { const r = await fetch(`${API_URL}/realtime/v1/api/ping`, { headers: { apikey: ANON_KEY } }).catch(() => null); if (r && r.status < 500) break; await sleep(1000); }
  const t0 = Date.now(); const x = await sub(X, "x", t0), o = await sub(O, "o", t0);
  if (wait) for (let i = 0; i < 80 && !(x.ready && o.ready); i++) await sleep(500);
  const put = (u) => sql(`insert into public.notices (profile_id) values ('${u.id}') returning id`);
  const w0 = ((Date.now() - t0) / 1000).toFixed(1); const ids = [put(X), put(O)]; await sleep(6000);
  sql(`update public.notices set read_at = now() where id in ('${ids[0]}','${ids[1]}')`); await sleep(12000); put(X); put(O); await sleep(8000);
  console.log(`TRIAL wait_for_ready=${wait} rows in realtime.subscription (4 expected) ${subs()}; first write at ${w0}s, then +6 s, +18 s\n  X ${x.log.join(" | ")} => ${x.seen.join(", ") || "NOTHING"}\n  O ${o.log.join(" | ")} => ${o.seen.join(", ") || "NOTHING"}`);
  if (n <= 2) {
    console.log("DIAG slots", sql("select string_agg(slot_name || ' ' || plugin || ' active=' || active, ';') from pg_replication_slots"));
    console.log("DIAG filters", sql("select string_agg(filters::text || ' ' || claims_role::text, ' ; ') from realtime.subscription"));
    console.log("DIAG log", execFileSync("bash", ["-c", "docker logs --since 60s $(docker ps -qf name=supabase_realtime) 2>&1 | grep -v 'GET\\|Sent' | tail -25 | cut -c1-500"], { encoding: "utf8" }).replace(/\n/g, "\nDIAG log "));
  }
  await x.stop(); await o.stop();
}
process.exit(0);
