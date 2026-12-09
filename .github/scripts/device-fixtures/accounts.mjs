// Staging device fixtures: project identity and the five fixture sign-ins (Main, 8 Dec; reviewed with #378).
//   node accounts.mjs identity   positive proof that the database, the API address and the service key are ALL the
//                                 staging project pwznauyioqykdwodwpvx, and that the database and the API are the same
//                                 project (one existing account read from the database must come back from the API)
//   node accounts.mjs tokenlife  sign in one not-yet-retired fixture account (its password; STAGING_ANON_KEY) and
//                                 refuse if staging's access tokens live longer than fixture-ids.sql allows (3600 s)
//   node accounts.mjs ensure     the five fixture accounts, as staging email/password accounts with their fixed ids
//                                 (Supabase Auth admin API, email confirmed, no email or SMS sent, no phone)
// The password is the GitHub secret STAGING_DEVICE_PASSWORD (Paul sets it); it is never printed.
// Env: DB (= STAGING_DB_URL), STAGING_SUPABASE_URL, STAGING_SERVICE_ROLE_KEY, STAGING_DEVICE_PASSWORD (ensure only).
// Rehearsal only: FX_REHEARSAL=1 with a LOCAL database sends the API calls to FX_API_BASE (a local stand-in) and skips
// the database-address check; every other check runs unchanged. The workflow never sets it.
import { execFileSync } from "node:child_process";

const STAGING_REF = "pwznauyioqykdwodwpvx";
const LIVE_REF = "lgujfbwunokobjxlvpuf";
export const ACCOUNTS = [
  ["de00000a-0000-4000-8000-0000000000da", "device.alpha@courtbook.test"],    // Galaxy A17
  ["de00000b-0000-4000-8000-0000000000db", "device.bravo@courtbook.test"],    // iPhone 11
  ["de00000c-0000-4000-8000-0000000000dc", "device.charlie@courtbook.test"],  // account switching
  ["de00000d-0000-4000-8000-0000000000dd", "device.staff@courtbook.test"],    // club staff (fixture clubs only)
  ["de00000e-0000-4000-8000-0000000000de", "device.admin@courtbook.test"],    // no admin role on staging
];

let changed = false;   // after the first account change, a failure says so instead of "nothing was changed"
const die = (m) => {
  console.error(`::error::${m} ${changed ? "Some fixture accounts were already changed (the admin API is one call per account, never all or nothing): run the same action again to finish, or device_fixtures_remove to delete them with any fixture data, in one transaction; both are safe to repeat." : "Nothing was changed."}`);
  process.exit(1);
};
const { DB, STAGING_SUPABASE_URL: URL_, STAGING_SERVICE_ROLE_KEY: KEY, STAGING_DEVICE_PASSWORD: PASSWORD } = process.env;
const mode = process.argv[2];
if (!["identity", "ensure", "tokenlife"].includes(mode)) die("mode must be identity, ensure or tokenlife.");
for (const [k, v] of Object.entries({ DB, STAGING_SUPABASE_URL: URL_, STAGING_SERVICE_ROLE_KEY: KEY })) if (!v) die(`${k} is not set.`);
if ((DB + URL_ + KEY).includes(LIVE_REF)) die("a setting mentions the LIVE project.");

// --- 1. the addresses, positively ---------------------------------------------------------------------------------
let db;
try { db = new URL(DB.trim()); } catch { die("the database address cannot be read."); }
const localDb = ["127.0.0.1", "localhost", "[::1]"].includes(db.hostname);
const rehearsal = process.env.FX_REHEARSAL === "1" && localDb;
if (!rehearsal) {
  const pooler = decodeURIComponent(db.username) === `postgres.${STAGING_REF}` && /^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(db.hostname);
  const direct = decodeURIComponent(db.username) === "postgres" && db.hostname === `db.${STAGING_REF}.supabase.co`;
  if (!["postgres:", "postgresql:"].includes(db.protocol) || !(pooler || direct)) die(`the database address is not the staging project ${STAGING_REF}.`);
}
let api;
try { api = new URL(URL_.trim()); } catch { die("the API address cannot be read."); }
if (api.protocol !== "https:" || api.host !== `${STAGING_REF}.supabase.co` || (api.pathname !== "/" && api.pathname !== "")) {
  die(`the API address is not https://${STAGING_REF}.supabase.co.`);
}
const parts = KEY.trim().split(".");
if (parts.length === 3) {
  let claims;
  try { claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")); } catch { die("the service key cannot be read."); }
  if (claims.ref !== STAGING_REF || claims.role !== "service_role") die("the service key is not the staging project's service key.");
} else if (!/^sb_secret_[A-Za-z0-9_-]+$/.test(KEY.trim())) {
  die("the service key is neither a project JWT nor a secret key.");
}
const base = rehearsal && process.env.FX_API_BASE ? process.env.FX_API_BASE.replace(/\/$/, "") : api.origin;
const headers = { apikey: KEY.trim(), authorization: `Bearer ${KEY.trim()}`, "content-type": "application/json" };
const call = async (method, path, body) => {
  let r;
  try { r = await fetch(`${base}/auth/v1/admin/users${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }); }
  catch { die(`the staging API did not answer (${method}).`); }
  return r;
};
// identity only reads: its sessions start read only (FX_READ_ONLY_SQL from rel080-preflight.sh, or the SET itself);
// PGOPTIONS is not relied on (Supavisor ignores the 'options' startup parameter)
const RO = mode === "identity" ? ["-q", "-c", process.env.FX_READ_ONLY_SQL || "set default_transaction_read_only = on"] : [];
const sql = (q, ...vars) => execFileSync("psql", [DB, "-X", "-v", "ON_ERROR_STOP=1", "-At", "-F", "\t", ...vars.flatMap((v, i) => ["-v", `v${i}=${v}`]), ...RO, "-c", q],
  { encoding: "utf8" }).trim();
const sqlf = (q, ...vars) => execFileSync("psql", [DB, "-X", "-v", "ON_ERROR_STOP=1", "-At", "-F", "\t", ...vars.flatMap((v, i) => ["-v", `v${i}=${v}`])],
  { encoding: "utf8", input: q }).trim();

// --- 2. the key opens this project's API, and the database and the API are the same project ----------------------
{
  const r = await call("GET", "?page=1&per_page=1");
  if (r.status !== 200) die(`the service key was refused by the staging API (HTTP ${r.status}).`);
  const ref = sql("select id::text || chr(9) || lower(email) from auth.users where email is not null and email <> '' and id::text not like 'de00000_-0000-4000-8000-0000000000d_' order by created_at, id limit 1");
  if (!ref) die("no existing account to compare the database with the API (run the 'tester' action first).");
  const [id, email] = ref.split("\t");
  const u = await call("GET", `/${id}`);
  const got = u.status === 200 ? String((await u.json()).email || "").toLowerCase() : "";
  if (got !== email) die("the database and the API are not the same project (one account differs).");
}
if (mode === "identity") { console.log(`staging project ${STAGING_REF}: database, API address and service key verified, and the same project`); process.exit(0); }

// --- 3. the fixture accounts ---------------------------------------------------------------------------------------
const row = (id) => sqlf("select coalesce(email, '') || chr(9) || coalesce(phone, '') from auth.users where id = :'v0'::uuid", id);
const byEmail = (email) => sqlf("select id from auth.users where lower(email) = lower(:'v0')", email);

if (mode === "ensure") {
  if (!PASSWORD || PASSWORD.length < 12) die("STAGING_DEVICE_PASSWORD must be set, at least 12 characters.");
  for (const [id, email] of ACCOUNTS) {               // refuse before changing any account
    const owner = byEmail(email);
    if (owner && owner !== id) die(`another account already uses ${email}.`);
    const cur = row(id);
    if (cur) { const [e] = cur.split("\t"); if (e && e.toLowerCase() !== email) die(`fixture id ${id.slice(0, 8)} has another email.`); }
  }
  for (const [id, email] of ACCOUNTS) {
    const exists = !!row(id);
    changed = true;
    const r = exists
      ? await call("PUT", `/${id}`, { email, password: PASSWORD, email_confirm: true, ban_duration: "none" })
      : await call("POST", "", { id, email, password: PASSWORD, email_confirm: true });
    if (!r.ok) {
      // Each call is separate, so an answer can be lost after Supabase made the change. A create is one call (email and
      // password together): if the account is now there with its email, it was made. An update cannot be confirmed
      // (the password is not readable), so it fails and the next run sets it again.
      const now = row(id).split("\t")[0].toLowerCase();
      if (!exists && now === email) console.log(`account ${email}: created (the answer was lost; the account is there)`);
      else die(`account ${email}: ${exists ? "update" : "create"} failed (HTTP ${r.status}).`);
    } else console.log(`account ${email}: ${exists ? "existed, password set from the secret" : "created"}`);
  }
  for (const [id, email] of ACCOUNTS) {
    const ok = sqlf("select (lower(email) = lower(:'v1') and email_confirmed_at is not null and coalesce(phone, '') = '')::text from auth.users where id = :'v0'::uuid", id, email);
    if (ok !== "true") die(`account ${email} is not a confirmed email account without a phone.`);
  }
  console.log("fixture accounts ready: 5 email/password accounts (password from STAGING_DEVICE_PASSWORD, not printed)");
}
// The accounts are deleted by remove itself, in the same database transaction as their data (end-remove.sql).

if (mode === "tokenlife") {
  const TOKEN_MAX_SECONDS = 3600;   // = fixture-ids.sql pg_temp.fx_token_wait() minus its 300 s margin
  const ANON = process.env.STAGING_ANON_KEY;
  if (!PASSWORD || !ANON) die("tokenlife needs STAGING_DEVICE_PASSWORD and STAGING_ANON_KEY.");
  const who = ACCOUNTS.find(([id]) => sqlf("select (banned_until is null or banned_until < now() + interval '99 years')::text from auth.users where id = :'v0'::uuid", id) === "true");
  if (!who) { console.log("token life: no fixture account left to sign in (all retired or none)"); process.exit(0); }
  let r;
  try {
    r = await fetch(`${base}/auth/v1/token?grant_type=password`, { method: "POST",
      headers: { apikey: ANON.trim(), "content-type": "application/json" }, body: JSON.stringify({ email: who[1], password: PASSWORD }) });
  } catch { die("the staging API did not answer the sign-in."); }
  if (!r.ok) die(`signing in ${who[1]} to measure the token life failed (HTTP ${r.status}).`);
  const life = Number((await r.json()).expires_in);
  if (!Number.isFinite(life) || life <= 0) die("the sign-in answer has no token life.");
  if (life > TOKEN_MAX_SECONDS) die(`staging access tokens live ${life} s, longer than the ${TOKEN_MAX_SECONDS} s the remove wait allows.`);
  console.log(`token life on staging: ${life} s (at most ${TOKEN_MAX_SECONDS} s allowed); the session just made is deleted by retire`);
}
