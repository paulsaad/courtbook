// Real staging evidence that a deleted account reads nothing (28-29 Dec). Run by staging-db.yml, action
// closed_reads_check, only on Paul's GO; stage s18 (0175-0176).
//
// Two modes, the same script:
//   BASELINE=1  before draft 128 is applied: every gap must still be there (the check would see the fix's absence),
//               so the test is shown to detect what it claims to detect, on staging itself
//   (default)   after draft 128: every gap must be closed
// Gap checks are recorded with gap(); everything else (target, controls, liveness) must hold in both modes.
//
// Writes: only throwaway accounts made by THIS run (cr-<run>-<role>@courtbook.test, password sign-in through the admin
// API, no e-mail sent, e-mail notices switched off), their notices and their deletion records; removed at the end and on
// interruption, by this run's tag and ids. A clean-up that fails, or any of its rows left, FAILS the run. Throwaway
// accounts left by an earlier run also fail it, before any write; they are never removed here.
import { createClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { LEFTOVER_ACCOUNTS, cleanupRun, modeOf, safeSqlError, stageCheck } from "./closedreads/staging_check_lib.mjs";

const { STAGING_SUPABASE_URL: RAW_URL, STAGING_ANON_KEY: ANON, STAGING_SERVICE_ROLE_KEY: SERVICE, DB, EXPECTED_REF, LIVE_REF } = process.env;
for (const [k, v] of Object.entries({ RAW_URL, ANON, SERVICE, DB, EXPECTED_REF, LIVE_REF })) if (!v) { console.log(`missing ${k}`); process.exit(1); }
let MODE; try { MODE = modeOf(process.env.BASELINE); } catch (e) { console.log(e.message); process.exit(1); }
const BASELINE = MODE === "baseline";
const URL_ = new URL(RAW_URL.trim()).origin;
const results = [];
const record = (id, name, pass, detail = "") => { results.push({ id, pass }); console.log(`  ${pass ? "ok  " : "FAIL"}  ${id} ${name}${detail ? ` — ${detail}` : ""}`); };
// a gap check: closed after the draft, open before it (BASELINE=1; for the surface sweeps: at least one path still works)
const gap = (id, name, closed, open, detail = "") => record(id, `${name} [${BASELINE ? "baseline: the gap is there" : "the gap is closed"}]`, BASELINE ? open : closed, detail);
const info = (id, text) => console.log(`  info  ${id} ${text}`);
// -q: without it an INSERT … RETURNING answers with its command tag too (staging, 29 Dec: the id was unusable)
const sql = (q) => {   // a failure never prints the command line: it holds the database address (safeSqlError)
  try { return execFileSync("psql", [DB, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(); }
  catch (e) { throw safeSqlError(e); }
};
const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const PW = `T-${randomUUID()}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RUN = randomBytes(4).toString("hex");                       // this run's tag: [0-9a-f]{8}
const created = [];                                                // ids this run created, the only ones cleanup touches

// ------------------------------------------------------------------ Q0 the target, positively
console.log(`--- Q0 the target is the staging project, API and database alike (run ${RUN}, ${BASELINE ? "BASELINE" : "after draft 128"})`);
const host = new URL(URL_).host;
record("Q0a", "API URL is the staging project", host === `${EXPECTED_REF}.supabase.co`, host);
record("Q0b", "no credential mentions the live project", ![RAW_URL, ANON, SERVICE, DB].some((v) => v.includes(LIVE_REF)));
let dbu; try { dbu = new URL(DB); } catch { dbu = null; }
const dbRef = dbu && (dbu.username === `postgres.${EXPECTED_REF}` ? "pooler" : dbu.hostname === `db.${EXPECTED_REF}.supabase.co` ? "direct" : null);
record("Q0c", "the database address names the staging project (pooler user postgres.<ref> or db.<ref>.supabase.co)", !!dbRef, dbRef ?? "neither");
if (results.some((r) => !r.pass)) { console.log("target checks failed: stopping before any read of data or any write"); process.exit(1); }
const admin = createClient(URL_, SERVICE, opts);
{
  // staging's own record of applied files (it exists only on staging) must be exactly the stage this mode is for
  const applied = sql('select name from staging_meta.applied order by name collate "C"').split("\n").filter(Boolean);
  const stage = stageCheck(MODE, applied, readdirSync(new URL("../migrations/", import.meta.url)));
  record("Q0d", `the database is at exactly the ${MODE} stage`, stage.ok, stage.detail);
  // the API and the database are the same database: the same club ids, read both ways (no personal data)
  const viaSql = sql("select coalesce(string_agg(id::text, ',' order by id), '') from (select id from public.clubs order by id limit 5) c");
  const { data, error } = await admin.from("clubs").select("id").order("id").limit(5);
  const viaApi = (data ?? []).map((r) => r.id).join(",");
  record("Q0e", "the API and the database answer with the same rows (5 club ids)", !error && viaSql !== "" && viaSql === viaApi, error ? error.message : `${viaSql.split(",").length} ids`);
  const fresh = sql(`select count(*) from auth.users where email like 'cr-${RUN}-%'`);
  record("Q0f", "nothing exists yet with this run's tag", fresh === "0", fresh);
  const old = sql(LEFTOVER_ACCOUNTS);
  record("Q0g", "no throwaway account is left from an earlier run (if any: remove them first, with approval; not touched here)", old === "0", old);
}
if (results.some((r) => !r.pass)) { console.log("target checks failed: stopping before any write"); process.exit(1); }

const cleanup = () => {
  const why = cleanupRun(sql, RUN, created);
  record("Q7", "clean-up: every account and row of this run is gone, read back", why.length === 0, why.join("; "));
};
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { try { cleanup(); } finally { process.exit(130); } });

async function makeUser(role) {
  const email = `cr-${RUN}-${role}@courtbook.test`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PW, email_confirm: true });
  if (error) throw new Error(`createUser ${role}: ${error.message}`);
  created.push(data.user.id);
  const c = createClient(URL_, ANON, opts);
  const s = await c.auth.signInWithPassword({ email, password: PW });
  if (s.error) throw new Error(`sign-in ${role}: ${s.error.message}`);
  // an ordinary player, as a real sign-up completes it; e-mail notices off, so the probes below send no e-mail
  sql(`update public.profiles set name = 'cr ${role}', age_confirmed_at = now(), age_confirmed_via = 'web', rules_accepted_at = now(), email_notifications = false where id = '${data.user.id}'`);
  sql(`insert into public.player_levels (profile_id, sport, level) values ('${data.user.id}', 'padel', 3) on conflict do nothing`);
  return { id: data.user.id, email, c, token: s.data.session.access_token };
}
const call = async (token, path, body, base = "/rest/v1/") => {
  const r = await fetch(`${URL_}${base}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { apikey: ANON, authorization: `Bearer ${token}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let text = ""; try { text = await r.text(); } catch { /* none */ }
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: r.status, closed: /account_closed/.test(text), json };
};
const rows = (r) => (Array.isArray(r.json) ? r.json.length : -1);

// The protected surface, each with what an OPEN account must get from it: a refusal of a call that never worked proves
// nothing, so every path is first shown to answer with real content for the open control O.
const surface = (me) => [
  { n: "profiles (own row)", p: `profiles?select=id&id=eq.${me}`, open: (r) => r.status === 200 && rows(r) === 1 },
  { n: "notifications (own)", p: `notifications?select=id&profile_id=eq.${me}`, open: (r) => r.status === 200 && rows(r) >= 1 },
  { n: "player_levels (own)", p: `player_levels?select=sport&profile_id=eq.${me}`, open: (r) => r.status === 200 && rows(r) >= 1 },
  { n: "clubs", p: "clubs?select=id&limit=3", open: (r) => r.status === 200 && rows(r) >= 1 },
  { n: "rpc club_discovery", p: "rpc/club_discovery", b: {}, open: (r) => r.status === 200 && rows(r) >= 1 },
  { n: "rpc coach_search", p: "rpc/coach_search", b: {}, open: (r) => r.status === 200 && rows(r) >= 1 },
  { n: "rpc open_matches", p: "rpc/open_matches", b: {}, open: (r) => r.status === 200 && rows(r) >= 0 },
  { n: "rpc my_levels", p: "rpc/my_levels", b: {}, open: (r) => r.status === 200 && rows(r) >= 1 },
  { n: "rpc credit_balance", p: "rpc/credit_balance", b: { p_profile: me }, open: (r) => r.status === 200 && typeof r.json === "number" },
  { n: "rpc my_account_status", p: "rpc/my_account_status", b: {}, open: (r) => r.status === 200 && r.json === "active" },
  { n: "rpc push_preferences", p: "rpc/push_preferences", b: {}, open: (r) => r.status === 200 && r.json && typeof r.json === "object" },
];
let graphqlOn = false;
const GQL = { query: "{ clubsCollection(first: 1) { edges { node { id } } } }" };
const gqlWorks = (r) => r.status === 200 && Array.isArray(r.json?.data?.clubsCollection?.edges) && r.json.data.clubsCollection.edges.length === 1;
async function sweep(token, me) {   // [{n, r}] for every protected path, GraphQL (the real endpoint) included
  const out = [];
  for (const s of surface(me)) out.push({ n: s.n, s, r: await call(token, s.p, s.b) });
  if (graphqlOn) out.push({ n: "GraphQL /graphql/v1", s: { open: gqlWorks }, r: await call(token, "", GQL, "/graphql/v1") });
  return out;
}
const refusedAll = (sw) => sw.filter((x) => !(x.r.status === 403 && x.r.closed)).map((x) => `${x.n}=${x.r.status}`);
const workingAll = (sw) => sw.filter((x) => !x.s.open(x.r)).map((x) => `${x.n}=${x.r.status}`);

// Realtime: one channel per account, as the app opens it (INSERT and UPDATE on its own notices, filtered), plus DELETE
// on the table (deletes cannot be filtered by a non-key column, so the listener is unfiltered: what it would leak is
// exactly what any subscriber gets). The status callback records whether the channel ever left SUBSCRIBED.
async function subscribe(user, tag) {
  const seen = [], states = [], told = []; let ready = false;
  // The channel must carry the ACCOUNT, for as long as it lives. realtime.setAuth(token) does not do that: right after the
  // join (and at every heartbeat) supabase-js asks the client for its session again, finds none here, and sends the
  // project's public key instead. With staging's legacy key that is the role anon, and Realtime then refuses the
  // listeners (run 52554798170; reproduced on a real Realtime, 29 Dec). The accessToken hook is asked every time; it is
  // awaited once before the join, or the join itself would go out without a token.
  const c = createClient(URL_, ANON, { accessToken: async () => user.token });
  await c.realtime.setAuth();
  const ch = c.channel(`cr-${RUN}-${tag}`)
    // SUBSCRIBED only means the channel is joined; the database half reports itself ready 1-3 s later
    .on("system", {}, (m) => { told.push(`${m.extension} ${m.status}: ${String(m.message).slice(0, 160)}`); if (m.extension === "postgres_changes" && m.status === "ok") ready = true; })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `profile_id=eq.${user.id}` }, (p) => seen.push(["INSERT", p.new?.id]))
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications", filter: `profile_id=eq.${user.id}` }, (p) => seen.push(["UPDATE", p.new?.id]))
    .on("postgres_changes", { event: "DELETE", schema: "public", table: "notifications" }, (p) => seen.push(["DELETE", p.old?.id]));
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Realtime ${tag}: not subscribed in 20 s`)), 20000);
    ch.subscribe(async (s) => {
      states.push(s); if (s !== "SUBSCRIBED" || states.length > 1) return;
      for (let ms = 0; ms < 15000 && !ready; ms += 250) await sleep(250);
      clearTimeout(t); resolve({ seen, states, ready, told, stop: () => c.removeChannel(ch) });
    });
  });
}
const notice = (who) => sql(`insert into public.notifications (profile_id, kind, body, emailed_at) values ('${who}', 'booking_confirmed', 'cr probe ${RUN}', now()) returning id`);
const touch = (ids) => sql(`update public.notifications set read_at = now() where id in (${ids.map((i) => `'${i}'`).join(",")})`);
const remove = (ids) => sql(`delete from public.notifications where id in (${ids.map((i) => `'${i}'`).join(",")})`);
const got = (sub, ev, id) => sub.seen.some(([e, i]) => e === ev && i === id);
// waits until the barrier event arrived (events come in commit order, so anything sent before it has arrived too)
async function until(sub, ev, id, ms = 20000) { for (let t = 0; t < ms; t += 500) { if (got(sub, ev, id)) return true; await sleep(500); } return false; }
const status = (id) => sql(`select coalesce((select status from public.account_deletions where subject_id = '${id}' order by requested_at desc limit 1), 'none')`);

try {
  // ---------------------------------------------------------------- Q1 the database layer as deployed
  // no role-wide setting may exist: it would apply to every database of the cluster
  const roleWide = sql("select count(*) from pg_db_role_setting s join pg_roles r on r.oid = s.setrole, unnest(s.setconfig) c where r.rolname = 'authenticator' and s.setdatabase = 0 and c like 'pgrst.db_pre_request=%'");
  record("Q1e", "no role-wide pre-request setting (the gate is scoped to this database)", roleWide === "0", roleWide);
  const gate = sql("select coalesce((select setting from pg_db_role_setting s join pg_roles r on r.oid = s.setrole, unnest(s.setconfig) setting where r.rolname = 'authenticator' and s.setdatabase = (select oid from pg_database where datname = current_database()) and setting like 'pgrst.db_pre_request=%'), 'none')");
  const pub = sql("select pubinsert || '/' || pubupdate || '/' || pubdelete from pg_publication where pubname = 'supabase_realtime'");
  const pubTables = sql("select coalesce(string_agg(schemaname || '.' || tablename, ',' order by 1), '-') from pg_publication_tables where pubname = 'supabase_realtime'");
  const restrictive = sql("select count(*) from pg_policy where polname = 'closed accounts read nothing'");
  gap("Q1a", "the gate is registered on authenticator", gate === "pgrst.db_pre_request=private.request_gate", gate === "none", gate);
  // the gate runs as the role of the request: a role that may not run it (the push worker's push_sender) would lose every call
  const shut = sql("select coalesce(string_agg(r.rolname, ','), '-') from pg_auth_members m join pg_roles a on a.oid = m.member and a.rolname = 'authenticator' join pg_roles r on r.oid = m.roleid where to_regprocedure('private.request_gate()') is null or not has_schema_privilege(r.oid, 'private', 'usage') or not has_function_privilege(r.oid, to_regprocedure('private.request_gate()'), 'execute')");
  gap("Q1f", "every role the API can become may run the gate", shut === "-", shut !== "-", shut === "-" ? "all" : `not: ${shut}`);
  gap("Q1b", "the publication sends no deletes", pub === "true/true/false", pub === "true/true/true", `insert/update/delete ${pub}; tables ${pubTables}`);
  gap("Q1c", "the restrictive read rule is present", Number(restrictive) > 0, restrictive === "0", restrictive);
  graphqlOn = sql("select count(*) from pg_extension where extname = 'pg_graphql'") === "1";
  info("Q1d", `pg_graphql ${graphqlOn ? "installed: the real /graphql/v1 endpoint is part of the surface" : "not installed: the GraphQL endpoint does not exist here (checked in Q2g)"}`);

  const X = await makeUser("x"), O = await makeUser("o"), K = await makeUser("k");
  for (const u of [X, O, K]) notice(u.id);                         // each has one notice and one level to read

  // ---------------------------------------------------------------- Q2 every path works for open accounts (controls)
  for (const [tag, u] of [["X", X], ["O", O], ["K", K]]) {
    const bad = workingAll(await sweep(u.token, u.id));
    record(`Q2${tag}`, `open account ${tag}: every tested table, RPC${graphqlOn ? " and GraphQL" : ""} answers with real content`, bad.length === 0, bad.join(" "));
  }
  if (!graphqlOn) {
    const g = await call(O.token, "", GQL, "/graphql/v1");
    record("Q2g", "without pg_graphql the GraphQL endpoint answers nothing for an open account either", !gqlWorks(g), `HTTP ${g.status}`);
  }

  // ---------------------------------------------------------------- Q3 Realtime is live for X and O BEFORE any request
  const subX = await subscribe(X, "x"), subO = await subscribe(O, "o");
  record("Q3r", "Realtime reports both subscriptions ready", subX.ready && subO.ready, `X ${subX.ready}, O ${subO.ready}${subX.ready && subO.ready ? "" : `; told: ${[...subX.told, ...subO.told].join(" | ").slice(0, 400) || "nothing"}`}`);
  const x0 = notice(X.id), o0 = notice(O.id);
  await until(subX, "INSERT", x0); await until(subO, "INSERT", o0);
  touch([x0, o0]);
  const live = (await until(subX, "UPDATE", x0)) && (await until(subO, "UPDATE", o0)) && got(subX, "INSERT", x0) && got(subO, "INSERT", o0);
  record("Q3a", "before any request, X's and O's subscriptions receive their own INSERT and UPDATE (the channels are live)", live, `X ${subX.seen.length} events, O ${subO.seen.length}`);
  // DELETE while X is still open, then a barrier insert for each: once the barrier arrives, a sent delete would have too
  remove([x0]); const xb0 = notice(X.id), ob0 = notice(O.id);
  const barrier0 = (await until(subX, "INSERT", xb0)) && (await until(subO, "INSERT", ob0));
  record("Q3b", "the barrier inserts after the delete arrive on both channels", barrier0);
  gap("Q3c", "a DELETE of X's notice reaches no subscriber (X itself or O)", !got(subX, "DELETE", x0) && !got(subO, "DELETE", x0),
      got(subO, "DELETE", x0), `X ${got(subX, "DELETE", x0)}, O ${got(subO, "DELETE", x0)} (O receiving another account's delete is the leak)`);

  // ---------------------------------------------------------------- Q4 the reversible 24 hours (requested)
  const req = await call(X.token, "rpc/request_account_deletion", { p_via: "web" });
  record("Q4a", "X's deletion request is accepted", req.status === 200 && status(X.id) === "requested", `HTTP ${req.status}, ${status(X.id)}`);
  const swReq = await sweep(X.token, X.id);
  gap("Q4b", "requested: every protected path is refused (403 account_closed) with X's existing token", refusedAll(swReq).length === 0,
      workingAll(swReq).length < swReq.length, refusedAll(swReq).join(" ") || "all refused");
  const st4 = await call(X.token, "rpc/my_account_deletion", {});
  record("Q4c", "requested: deletion status answers (allowlist)", st4.status === 200 && st4.json?.status === "requested", `HTTP ${st4.status} ${st4.json?.status}`);
  const x1 = notice(X.id), o1 = notice(O.id); await until(subO, "INSERT", o1); touch([x1, o1]);
  const ob1 = notice(O.id); const bar1 = await until(subO, "INSERT", ob1) && got(subO, "UPDATE", o1);
  record("Q4d", "requested: O (control) receives its INSERT and UPDATE in the same window", bar1);
  gap("Q4e", "requested: X's existing subscription receives nothing (INSERT, UPDATE)", !got(subX, "INSERT", x1) && !got(subX, "UPDATE", x1),
      got(subX, "INSERT", x1) && got(subX, "UPDATE", x1), `X got ${subX.seen.filter(([, i]) => i === x1).map(([e]) => e).join(",") || "nothing"}`);

  // Keep my account (K: request, refused, keep, reads again) — the allowlisted way back, used for real
  await call(K.token, "rpc/request_account_deletion", { p_via: "web" });
  const kBlocked = refusedAll(await sweep(K.token, K.id));
  const keep = await call(K.token, "rpc/cancel_account_deletion", {});
  const kBack = workingAll(await sweep(K.token, K.id));
  gap("Q4f", "requested → Keep my account answers, and afterwards every path works again", keep.status >= 200 && keep.status < 300 && kBack.length === 0 && kBlocked.length === 0,
      keep.status >= 200 && keep.status < 300 && kBack.length === 0, `keep HTTP ${keep.status}; blocked before: ${kBlocked.length ? kBlocked.join(" ") : "all"}; after: ${kBack.join(" ") || "all work"}`);

  // ---------------------------------------------------------------- Q5 closing (fresh sign-in, as the close needs)
  const fresh = await X.c.auth.signInWithPassword({ email: X.email, password: PW });
  const close = await call(fresh.data.session.access_token, "rpc/close_my_account", { p_via: "web" });
  const again = await call(fresh.data.session.access_token, "rpc/close_my_account", { p_via: "web" });
  record("Q5a", "X closes; a second close (a lost answer) is answered, not refused", close.status === 200 && again.status === 200 && again.json?.new === false, `HTTP ${close.status}/${again.status}, ${status(X.id)}`);
  const swClose = await sweep(X.token, X.id);
  gap("Q5b", "closing: every protected path refused with X's original (still unexpired) token", refusedAll(swClose).length === 0,
      workingAll(swClose).length < swClose.length, refusedAll(swClose).join(" ") || "all refused");
  const st5 = await call(X.token, "rpc/my_account_deletion", {});
  const fg5 = await call(X.token, "rpc/forget_push_device", { p_installation: randomUUID(), p_device_secret: "0".repeat(64) });
  const cancel5 = await call(X.token, "rpc/cancel_account_deletion", {});
  record("Q5c", "closing: deletion status and forget-push answer (allowlist)", st5.status === 200 && fg5.status === 200, `status ${st5.status} ${st5.json?.status}; forget ${fg5.status} ${fg5.json}`);
  gap("Q5d", "closing: Keep my account is refused (only while requested)", cancel5.status === 403 && cancel5.closed, cancel5.status !== 403 || !cancel5.closed, `HTTP ${cancel5.status}`);
  const x2 = notice(X.id), o2 = notice(O.id); await until(subO, "INSERT", o2); touch([x2, o2]);
  // the change must be delivered before the row goes: Realtime asks row security about the row as it is THEN, so an update
  // of a deleted row reaches nobody. O's (same statement) is the barrier for X's silence; before the gate X gets it as well.
  await until(subO, "UPDATE", o2); if (BASELINE) await until(subX, "UPDATE", x2);
  remove([x2, o2]); const ob2 = notice(O.id);
  const bar2 = (await until(subO, "INSERT", ob2)) && got(subO, "UPDATE", o2);
  record("Q5e", "closing: O (control) receives INSERT, UPDATE and the barrier in the same window", bar2);
  const xGot = subX.seen.filter(([, i]) => i === x2 || i === o2).map(([e]) => e);
  gap("Q5f", "closing: X's existing subscription receives nothing (INSERT, UPDATE, DELETE of its own or O's notice)", xGot.length === 0,
      xGot.includes("INSERT") && xGot.includes("UPDATE"), xGot.join(",") || "nothing");
  gap("Q5g", "closing: the DELETEs reach no subscriber (O does not see X's or its own delete)", !got(subO, "DELETE", x2) && !got(subO, "DELETE", o2),
      got(subO, "DELETE", x2), `O: X's ${got(subO, "DELETE", x2)}, own ${got(subO, "DELETE", o2)}`);
  record("Q5h", "X's channel never left SUBSCRIBED (silence is filtering, not a dropped socket)", subX.states.every((s) => s === "SUBSCRIBED"), subX.states.join(","));
  subX.stop(); subO.stop();

  // ---------------------------------------------------------------- Q6 Auth, reported only (the database decides)
  const u = await createClient(URL_, ANON, opts).auth.getUser(X.token);
  info("Q6", `Auth's answer for X's original token after closing: ${u.error ? `${u.error.status} ${u.error.code ?? u.error.message}` : "accepted"}; the checks above do not depend on it`);
} catch (e) {
  record("Q!", "the check ran to the end", false, String(e?.message ?? e).slice(0, 160));
}
cleanup();   // recorded as Q7, so a failed clean-up fails the run
const failed = results.filter((r) => !r.pass).length;
console.log(failed ? `closed reads check (${BASELINE ? "baseline" : "after"}): ${failed} FAILED` : `closed reads check (${BASELINE ? "baseline" : "after"}): all passed`);
process.exit(failed ? 1 : 0);
