// Staging 0.9.0 club fixture dfx-090-club.1: the nine sign-ins of one generation (Main, 12 Dec; Paul's priority 2).
//   node accounts.mjs ensure <gen>   the nine accounts club.<role>.g<gen>@courtbook.test as staging email/password
//                                    accounts with fixed ids df09GG00-0000-4000-8000-0000000000KK (Supabase Auth admin API,
//                                    email confirmed, no email or SMS sent, no phone). Refuses before any change if an
//                                    e-mail or an id is taken by anything else.
// The project identity is proved first by ../device-fixtures/accounts.mjs identity (the same checks as 0.8.0).
// The password is the GitHub secret STAGING_DEVICE_PASSWORD (Paul sets it); it is never printed.
// Env: DB, STAGING_SUPABASE_URL, STAGING_SERVICE_ROLE_KEY, STAGING_DEVICE_PASSWORD. Rehearsal only: FX_REHEARSAL=1 with a
// LOCAL database sends the API calls to FX_API_BASE (a local stand-in).
import { execFileSync } from "node:child_process";

const STAGING_REF = "pwznauyioqykdwodwpvx", LIVE_REF = "lgujfbwunokobjxlvpuf";
export const ROLES = ["owner", "manager", "reception.a", "reception.i", "reception2", "revoked.a", "revoked.i", "player.a", "player.i"];
export const accountsOf = (gen) => ROLES.map((r, i) => [`df09${String(gen).padStart(2, "0")}00-0000-4000-8000-0000000000${String(i + 1).padStart(2, "0")}`, `club.${r}.g${gen}@courtbook.test`]);
let changed = false;
const die = (m) => { console.error(`::error::${m} ${changed ? "Some sign-ins were already made (one call per account): club_fixture_090_recover removes them, or load again." : "Nothing was changed."}`); process.exit(1); };
const { DB, STAGING_SUPABASE_URL: URL_, STAGING_SERVICE_ROLE_KEY: KEY, STAGING_DEVICE_PASSWORD: PASSWORD } = process.env;
const [mode, genRaw] = process.argv.slice(2);
if (mode !== "ensure") die("mode must be ensure.");
const gen = Number(genRaw);
if (!Number.isInteger(gen) || gen < 1 || gen > 99) die("generation must be 1..99.");
for (const [k, v] of Object.entries({ DB, STAGING_SUPABASE_URL: URL_, STAGING_SERVICE_ROLE_KEY: KEY })) if (!v) die(`${k} is not set.`);
if ((DB + URL_ + KEY).includes(LIVE_REF)) die("a setting mentions the LIVE project.");
if (!PASSWORD || PASSWORD.length < 12) die("STAGING_DEVICE_PASSWORD must be set, at least 12 characters.");
const local = ["127.0.0.1", "localhost", "[::1]"].includes(new URL(DB.trim()).hostname);
const rehearsal = process.env.FX_REHEARSAL === "1" && local;
const api = new URL(URL_.trim());
if (api.protocol !== "https:" || api.host !== `${STAGING_REF}.supabase.co`) die(`the API address is not https://${STAGING_REF}.supabase.co.`);
const base = rehearsal && process.env.FX_API_BASE ? process.env.FX_API_BASE.replace(/\/$/, "") : api.origin;
const headers = { apikey: KEY.trim(), authorization: `Bearer ${KEY.trim()}`, "content-type": "application/json" };
const sqlf = (q, ...vars) => execFileSync("psql", [DB, "-X", "-v", "ON_ERROR_STOP=1", "-At", "-F", "\t", ...vars.flatMap((v, i) => ["-v", `v${i}=${v}`])], { encoding: "utf8", input: q }).trim();
const ACC = accountsOf(gen);
for (const [id, email] of ACC) {                       // refuse before changing anything
  const byEmail = sqlf("select id from auth.users where lower(email) = lower(:'v0')", email);
  if (byEmail && byEmail !== id) die(`another account already uses ${email}.`);
  const byId = sqlf("select coalesce(email, '') from auth.users where id = :'v0'::uuid", id);
  if (byId && byId.toLowerCase() !== email) die(`fixture id ${id.slice(0, 13)} is another account.`);
}
for (const [id, email] of ACC) {
  if (sqlf("select 1 from auth.users where id = :'v0'::uuid", id)) { console.log(`account ${email}: exists`); continue; }
  changed = true;
  let r; try { r = await fetch(`${base}/auth/v1/admin/users`, { method: "POST", headers, body: JSON.stringify({ id, email, password: PASSWORD, email_confirm: true }) }); }
  catch { die("the staging API did not answer."); }
  if (!r.ok && sqlf("select lower(email) from auth.users where id = :'v0'::uuid", id) !== email) die(`account ${email}: create failed (HTTP ${r.status}).`);
  console.log(`account ${email}: created`);
}
for (const [id, email] of ACC) {
  const ok = sqlf("select (lower(email) = lower(:'v1') and email_confirmed_at is not null and coalesce(phone, '') = '')::text from auth.users where id = :'v0'::uuid", id, email);
  if (ok !== "true") die(`account ${email} is not a confirmed email account without a phone.`);
}
console.log(`generation ${gen}: 9 sign-ins ready (password from STAGING_DEVICE_PASSWORD, not printed)`);
