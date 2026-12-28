// DRAFT (28 Dec): real staging evidence that a deleted account reads nothing. NOT wired into staging-db.yml yet: the
// action `closed_reads_check` is added with the stage that applies supabase/drafts/128-closed-reads, after Aux's review
// and Paul's GO. It runs only against staging, with throwaway accounts (cr-*@courtbook.test, password sign-in made with
// the admin API, no email sent), removed at the end and on interruption.
//
//   Q0  every credential belongs to the staging project (as staging_auth.mjs)
//   Q1  the gate is live: pgrst.db_pre_request = private.request_gate on authenticator; the publication sends no deletes
//   Q2  account X requests deletion (the reversible 24 hours): with X's still-valid token
//       - 4 tables (profiles, notifications, matches, player_levels) and 4 RPCs (match_board/open_matches, coach_search,
//         club_discovery, credit_balance) are refused (403, account_closed) — through the REAL Data API
//       - rpc/my_account_deletion answers; rpc/cancel_account_deletion is allowed (not called here)
//       - graphql (rpc/graphql) is refused
//   Q3  X closes (close_my_account with a fresh sign-in): the same refusals in 'closing'; my_account_deletion answers;
//       cancel_account_deletion is refused
//   Q4  Realtime, an EXISTING subscription: X subscribes to its notifications (INSERT and UPDATE) BEFORE closing; after
//       closing the server inserts and then updates a notice for X → no event within 15 s each. Control: open account O
//       subscribed the same way receives both
//   Q5  Auth: X's access token after closing is refused by Auth's /user (session revoked); reported either way, never
//       relied on (the database decides)
//   Q6  O (open) reads and calls everything as before
import { createClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

const { STAGING_SUPABASE_URL: RAW_URL, STAGING_ANON_KEY: ANON, STAGING_SERVICE_ROLE_KEY: SERVICE, DB, EXPECTED_REF, LIVE_REF } = process.env;
for (const [k, v] of Object.entries({ RAW_URL, ANON, SERVICE, DB, EXPECTED_REF, LIVE_REF })) if (!v) { console.log(`missing ${k}`); process.exit(1); }
const URL_ = new URL(RAW_URL.trim()).origin;
const results = [];
const record = (id, name, pass, detail = "") => { results.push({ id, pass }); console.log(`  ${pass ? "ok  " : "FAIL"}  ${id} ${name}${detail ? ` — ${detail}` : ""}`); };
const sql = (q) => execFileSync("psql", [DB, "-At", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const PW = `T-${randomUUID()}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const host = new URL(URL_).host;
record("Q0a", "API URL is the staging project", host === `${EXPECTED_REF}.supabase.co`, host);
record("Q0b", "no credential mentions the live project", ![RAW_URL, ANON, SERVICE, DB].some((v) => v.includes(LIVE_REF)));
if (results.some((r) => !r.pass)) process.exit(1);
const admin = createClient(URL_, SERVICE, opts);
const MINE = "email like 'cr-%@courtbook.test'";
const cleanup = () => {
  sql(`delete from public.account_deletions where subject_id in (select id from auth.users where ${MINE})`);
  sql(`delete from auth.users where ${MINE}`);
};
cleanup();
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { try { cleanup(); } finally { process.exit(130); } });

async function makeUser(tag) {
  const email = `cr-${tag}-${Date.now()}@courtbook.test`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: PW, email_confirm: true });
  if (error) throw new Error(`createUser ${tag}: ${error.message}`);
  const c = createClient(URL_, ANON, opts);
  const s = await c.auth.signInWithPassword({ email, password: PW });
  if (s.error) throw new Error(`sign-in ${tag}: ${s.error.message}`);
  // the profile as a real sign-up completes it (age and rules), so the account is an ordinary player
  sql(`update public.profiles set name = 'cr ${tag}', age_confirmed_at = now(), age_confirmed_via = 'web', rules_accepted_at = now() where id = '${data.user.id}'`);
  return { id: data.user.id, email, c, token: s.data.session.access_token };
}
const rest = async (token, path, body) => {
  const r = await fetch(`${URL_}/rest/v1/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { apikey: ANON, authorization: `Bearer ${token}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let text = ""; try { text = await r.text(); } catch { /* none */ }
  return { status: r.status, closed: /account_closed/.test(text) };
};
const TABLES = ["profiles?select=id&limit=1", "notifications?select=id&limit=1", "matches?select=id&limit=1", "player_levels?select=profile_id&limit=1"];
const RPCS = [["rpc/coach_search", {}], ["rpc/club_discovery", {}], ["rpc/credit_balance", {}], ["rpc/push_preferences", {}], ["rpc/graphql", { query: "{ __typename }" }]];
async function refusedEverywhere(token) {
  const bad = [];
  for (const t of TABLES) { const r = await rest(token, t); if (!(r.status === 403 && r.closed)) bad.push(`${t.split("?")[0]}=${r.status}`); }
  for (const [p, b] of RPCS) { const r = await rest(token, p, b); if (!(r.status === 403 && r.closed)) bad.push(`${p}=${r.status}`); }
  return bad;
}
function subscribe(user) {  // an EXISTING subscription, as the app opens it (INSERT and UPDATE on its own notices)
  const seen = [];
  const c = createClient(URL_, ANON, { ...opts, global: { headers: { Authorization: `Bearer ${user.token}` } } });
  c.realtime.setAuth(user.token);
  const ch = c.channel(`cr-${user.id}`)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `profile_id=eq.${user.id}` }, (p) => seen.push(["INSERT", p.new?.id]))
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications", filter: `profile_id=eq.${user.id}` }, (p) => seen.push(["UPDATE", p.new?.id]));
  return new Promise((resolve) => ch.subscribe((s) => { if (s === "SUBSCRIBED") resolve({ seen, stop: () => c.removeChannel(ch) }); }));
}

try {
  const gate = sql("select coalesce((select setting from pg_db_role_setting s join pg_roles r on r.oid = s.setrole, unnest(s.setconfig) setting where r.rolname = 'authenticator' and setting like 'pgrst.db_pre_request=%'), 'none')");
  const pub = sql("select pubinsert || '/' || pubupdate || '/' || pubdelete from pg_publication where pubname = 'supabase_realtime'");
  record("Q1", "the gate is registered and the publication sends no deletes", gate === "pgrst.db_pre_request=private.request_gate" && pub === "true/true/false", `${gate}; ${pub}`);

  const X = await makeUser("x"), O = await makeUser("o");
  const subX = await subscribe(X), subO = await subscribe(O);

  // Q2 the reversible 24 hours
  const req = await rest(X.token, "rpc/request_account_deletion", { p_via: "web" });
  const barred2 = await refusedEverywhere(X.token);
  const status2 = await rest(X.token, "rpc/my_account_deletion", {});
  record("Q2", "requested: every protected path refused through the real Data API; deletion status answers", req.status === 200 && barred2.length === 0 && status2.status === 200, `request ${req.status}; ${barred2.join(" ")} status ${status2.status}`);

  // Q3 closing: a fresh sign-in (the close needs one), then close_my_account
  const fresh = await X.c.auth.signInWithPassword({ email: X.email, password: PW });
  const closeTok = fresh.data.session.access_token;
  const close = await rest(closeTok, "rpc/close_my_account", { p_via: "web" });
  const barred3 = await refusedEverywhere(X.token);
  const status3 = await rest(X.token, "rpc/my_account_deletion", {});
  const cancel3 = await rest(X.token, "rpc/cancel_account_deletion", {});
  record("Q3", "closing: refused everywhere; status answers; Keep my account refused", close.status === 200 && barred3.length === 0 && status3.status === 200 && cancel3.status === 403, `close ${close.status}; ${barred3.join(" ")} status ${status3.status} cancel ${cancel3.status}`);

  // Q4 the existing subscriptions
  const nX = sql(`insert into public.notifications (profile_id, kind, body) values ('${X.id}', 'booking_confirmed', 'cr probe') returning id`);
  const nO = sql(`insert into public.notifications (profile_id, kind, body) values ('${O.id}', 'booking_confirmed', 'cr probe') returning id`);
  await sleep(15000);
  sql(`update public.notifications set read_at = now() where id in ('${nX}', '${nO}')`);
  await sleep(15000);
  const gotX = subX.seen.length, gotO = subO.seen.map((e) => e[0]).sort().join(",");
  record("Q4", "Realtime: X's existing subscription received nothing (INSERT, UPDATE); O's received both (control)", gotX === 0 && gotO === "INSERT,UPDATE", `X ${gotX} events; O ${gotO}`);
  subX.stop(); subO.stop();

  // Q5 Auth, reported only
  const u = await createClient(URL_, ANON, opts).auth.getUser(X.token);
  console.log(`  info  Q5 Auth's answer for X's old token after closing: ${u.error ? `${u.error.status} ${u.error.code ?? u.error.message}` : "accepted (the database still refuses)"}`);

  // Q6 the open control
  const okO = [];
  for (const t of TABLES) { const r = await rest(O.token, t); if (r.status !== 200) okO.push(`${t.split("?")[0]}=${r.status}`); }
  record("Q6", "an open account reads as before", okO.length === 0, okO.join(" "));
} catch (e) {
  record("Q!", "the check ran to the end", false, String(e?.message ?? e).slice(0, 160));
} finally {
  cleanup();
}
const failed = results.filter((r) => !r.pass).length;
console.log(failed ? `closed reads check: ${failed} FAILED` : "closed reads check: all passed");
process.exit(failed ? 1 : 0);
