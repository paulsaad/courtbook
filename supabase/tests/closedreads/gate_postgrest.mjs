// Draft 128 against the REAL PostgREST (12.2.3, as supabase/tests/api/start.sh runs it), not an emulated request.path:
// the gate as pgrst.db_pre_request, its allowlist, and the paths around it (GET RPC, HEAD, the OpenAPI root, query
// strings, a trailing slash, letter case). LOCAL ONLY (API_DB must be courtbook_api). Run by gate_postgrest.sh.
//   CONTROL=nodraft: the same requests without the draft; the closed-account checks must then fail (the suite asserts it)
import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";

const { API_URL, API_JWT_SECRET: SECRET, API_DB } = process.env;
const CONTROL = process.env.CONTROL ?? "";
if (API_DB !== "courtbook_api" || !/^http:\/\/127\.0\.0\.1:/.test(API_URL ?? "")) { console.log("refusing: not the local API"); process.exit(2); }
const PSQL = (process.env.PSQL ?? "psql").split(" ");
const sql = (q) => execFileSync(PSQL[0], [...PSQL.slice(1), "-X", "-At", "-v", "ON_ERROR_STOP=1", "-d", API_DB, "-c", q], { encoding: "utf8" }).trim();
const results = [];
const ok = (id, name, pass, detail = "") => { results.push(pass); console.log(`${pass ? "ok  " : "FAIL"} ${id} ${name}${CONTROL ? " [control: where it differs, the gap is shown]" : ""}${detail ? ` — ${detail}` : ""}`); };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (sub) => {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub, role: "authenticated", aud: "authenticated", iat: now, exp: now + 3600, amr: [{ method: "password", timestamp: now }], session_id: randomUUID() })}`;
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
};
const ANON = (() => { const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ role: "anon", iat: 0, exp: 4102444800 })}`; return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`; })();
async function req(token, path, { method, body } = {}) {
  const m = method ?? (body === undefined ? "GET" : "POST");
  const r = await fetch(`${API_URL}/rest/v1/${path}`, { method: m, headers: { apikey: ANON, authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = m === "HEAD" ? "" : await r.text();
  return { status: r.status, closed: /account_closed/.test(text), text };
}

// three ordinary players made here (auth.users → profile by the replica's trigger), each with a notice and a level
const mk = (tag) => {
  const id = randomUUID();
  sql(`insert into auth.users (id, email) values ('${id}', 'gate-${tag}-${id.slice(0, 8)}@courtbook.test')`);
  sql(`update profiles set name = 'gate ${tag}', age_confirmed_at = now(), age_confirmed_via = 'web', rules_accepted_at = now(), email_notifications = false where id = '${id}'`);
  sql(`insert into notifications (profile_id, kind, body) values ('${id}', 'booking_confirmed', 'gate probe')`);
  sql(`insert into player_levels (profile_id, sport, level) values ('${id}', 'padel', 3) on conflict do nothing`);
  return { id, t: jwt(id) };
};
const X = mk("x"), O = mk("o"), K = mk("k");
const surface = (me) => [
  ["profiles", `profiles?select=id&id=eq.${me}`, undefined, (r) => r.status === 200 && JSON.parse(r.text).length === 1],
  ["notifications", `notifications?select=id&profile_id=eq.${me}`, undefined, (r) => r.status === 200 && JSON.parse(r.text).length >= 1],
  ["player_levels", `player_levels?select=sport&profile_id=eq.${me}`, undefined, (r) => r.status === 200 && JSON.parse(r.text).length >= 1],
  ["clubs", "clubs?select=id&limit=2", undefined, (r) => r.status === 200 && JSON.parse(r.text).length >= 1],
  ["rpc my_levels", "rpc/my_levels", {}, (r) => r.status === 200 && JSON.parse(r.text).length >= 1],
  ["rpc credit_balance", "rpc/credit_balance", { p_profile: me }, (r) => r.status === 200 && typeof JSON.parse(r.text) === "number"],
  ["rpc my_account_status", "rpc/my_account_status", {}, (r) => r.status === 200 && JSON.parse(r.text) === "active"],
  ["rpc coach_search", "rpc/coach_search", {}, (r) => r.status === 200 && Array.isArray(JSON.parse(r.text))],
  ["GET rpc my_account_status", "rpc/my_account_status", "GET", (r) => r.status === 200 && JSON.parse(r.text) === "active"],
];
async function sweep(u) {
  const out = [];
  for (const [n, p, b, open] of surface(u.id)) {
    const r = b === "GET" ? await req(u.t, p, { method: "GET" }) : await req(u.t, p, b === undefined ? {} : { body: b });
    out.push({ n, r, open: open(r) });
  }
  return out;
}
const notOpen = (sw) => sw.filter((x) => !x.open).map((x) => `${x.n}=${x.r.status}`);
const notRefused = (sw) => sw.filter((x) => !(x.r.status === 403 && x.r.closed)).map((x) => `${x.n}=${x.r.status}`);

// no role-wide setting may exist: it would apply to every database of the cluster
const roleWide = sql("select count(*) from pg_db_role_setting s join pg_roles r on r.oid = s.setrole, unnest(s.setconfig) c where r.rolname = 'authenticator' and s.setdatabase = 0 and c like 'pgrst.db_pre_request=%'");
ok("P0a", "no role-wide pre-request setting (the gate is scoped to this database)", roleWide === "0", roleWide);
const gate = sql("select coalesce((select setting from pg_db_role_setting s join pg_roles r on r.oid = s.setrole, unnest(s.setconfig) setting where r.rolname = 'authenticator' and s.setdatabase = (select oid from pg_database where datname = current_database()) and setting like 'pgrst.db_pre_request=%'), 'none')");
ok("P0", `the gate setting on authenticator (${CONTROL || "draft"})`, CONTROL ? gate === "none" : gate === "pgrst.db_pre_request=private.request_gate", gate);
for (const u of [["X", X], ["O", O], ["K", K]]) { const bad = notOpen(await sweep(u[1])); ok(`P1${u[0]}`, `open ${u[0]}: every path answers with content through PostgREST`, bad.length === 0, bad.join(" ")); }

// requested
const rq = await req(X.t, "rpc/request_account_deletion", { body: { p_via: "web" } });
const swR = await sweep(X);
const gapR = notRefused(swR);
ok("P2", "requested: every path refused by PostgREST (403 account_closed), GET RPC included", CONTROL ? gapR.length > 0 : gapR.length === 0, `request ${rq.status}; ${gapR.join(" ") || "all refused"}`);
const head = await req(X.t, `profiles?select=id&id=eq.${X.id}`, { method: "HEAD" });
const root = await req(X.t, "");
ok("P3", "requested: HEAD and the OpenAPI root are refused too", CONTROL ? head.status === 200 : head.status === 403 && root.status === 403, `HEAD ${head.status}, root ${root.status}`);
const st = await req(X.t, "rpc/my_account_deletion", { body: {} });
const stQ = await req(X.t, "rpc/my_account_deletion?select=status", { body: {} });
const stGet = await req(X.t, "rpc/my_account_deletion", { method: "GET" });
// with a query string the path is the same, so the gate lets it through; PostgREST then answers on its own terms (a
// select on a scalar result is its 400), never with the gate's refusal
ok("P4", "requested: deletion status answers (POST and GET); a query string does not change the gate's decision", st.status === 200 && /requested/.test(st.text) && stGet.status === 200 && !stQ.closed, `${st.status}/${stGet.status}; with ?select ${stQ.status} ${stQ.closed ? "account_closed" : "not the gate"}`);
const slash = await req(X.t, "rpc/my_levels/", { body: {} });
const upper = await req(X.t, "rpc/MY_ACCOUNT_DELETION", { body: {} });
const near = await req(X.t, "rpc/my_account_deletion_x", { body: {} });
ok("P5", "requested: a trailing slash, other letter case or a near name is not treated as allowlisted", CONTROL || (slash.status !== 200 && upper.status !== 200 && near.status !== 200 && !(/requested/.test(upper.text))), `slash ${slash.status}, case ${upper.status}, near ${near.status}`);

// Keep my account (K)
await req(K.t, "rpc/request_account_deletion", { body: { p_via: "web" } });
const kBlocked = notRefused(await sweep(K));
const keep = await req(K.t, "rpc/cancel_account_deletion", { body: {} });
const kBack = notOpen(await sweep(K));
ok("P6", "requested → Keep my account answers through the gate; afterwards every path works again", (CONTROL || kBlocked.length === 0) && keep.status >= 200 && keep.status < 300 && kBack.length === 0, `blocked: ${kBlocked.join(" ") || "all"}; keep ${keep.status}; after: ${kBack.join(" ") || "all work"}`);

// closing (the token carries a fresh amr timestamp, as a re-sign-in gives)
const cl = await req(X.t, "rpc/close_my_account", { body: { p_via: "web" } });
const cl2 = await req(X.t, "rpc/close_my_account", { body: { p_via: "web" } });
const swC = notRefused(await sweep(X));
const fg = await req(X.t, "rpc/forget_push_device", { body: { p_installation: randomUUID(), p_device_secret: "0".repeat(64) } });
const cancelC = await req(X.t, "rpc/cancel_account_deletion", { body: {} });
const status = sql(`select status from account_deletions where subject_id = '${X.id}' order by requested_at desc limit 1`);
ok("P7", "closing: close and a second close answer; forget-push answers", cl.status === 200 && cl2.status === 200 && fg.status === 200, `${status}; close ${cl.status}/${cl2.status}; forget ${fg.status}`);
ok("P8", "closing: every path refused; Keep my account refused", CONTROL ? swC.length > 0 : swC.length === 0 && cancelC.status === 403 && cancelC.closed, `${swC.join(" ") || "all refused"}; keep ${cancelC.status}`);
// an anonymous visitor and the open account are untouched
const anon = await req(ANON, "clubs?select=id&limit=1");
const oAfter = notOpen(await sweep(O));
ok("P9", "anonymous visitor and the open account unchanged afterwards", anon.status === 200 && oAfter.length === 0, `anon ${anon.status}; O ${oAfter.join(" ") || "all work"}`);

const failed = results.filter((p) => !p).length;
console.log(`gate through PostgREST (${CONTROL || "draft"}): ${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
