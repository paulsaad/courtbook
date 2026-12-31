// Staging demo-093 (store review and demonstration club): the five sign-ins (Main, 19 Dec, WS7).
//   node accounts.mjs ensure   reviewer, manager, reception, maya, karim as staging email/password accounts with fixed ids
//                              d0930000-0000-4000-8000-0000000000KK (Supabase Auth admin API, email confirmed, no email
//                              or SMS sent, no phone). The addresses are plus-addresses of MatchSlot's contact mailbox, so
//                              anything staging sends them (and a password reset) reaches Paul, never a stranger.
//                              Refuses before any change if an address or an id is taken by anything else.
// The project identity is proved first by ../device-fixtures/accounts.mjs identity. The password is the GitHub secret
// STAGING_REVIEWER_PASSWORD (Paul sets it, gives it to Apple and Google in the review notes); it is never printed.
// Env: DB, STAGING_SUPABASE_URL, STAGING_SERVICE_ROLE_KEY, STAGING_REVIEWER_PASSWORD. Rehearsal only: FX_REHEARSAL=1 with
// a LOCAL database sends the API calls to FX_API_BASE (a local stand-in).
import { execFileSync } from "node:child_process";

const STAGING_REF = "pwznauyioqykdwodwpvx", LIVE_REF = "lgujfbwunokobjxlvpuf";
export const ROLES = ["reviewer", "manager", "reception", "maya", "karim"];
export const ACC = ROLES.map((r, i) => [r, `d0930000-0000-4000-8000-0000000000${String(i + 1).padStart(2, "0")}`, `matchslot.contact+demo-${r}@gmail.com`]);
let changed = false;
const die = (m) => { console.error(`::error::${m} ${changed ? "Some sign-ins were already made: demo_093_setup again finishes them (they are reused)." : "Nothing was changed."}`); process.exit(1); };
const { DB, STAGING_SUPABASE_URL: URL_, STAGING_SERVICE_ROLE_KEY: KEY, STAGING_REVIEWER_PASSWORD: PASSWORD } = process.env;
const [mode] = process.argv.slice(2);
if (mode !== "ensure" && mode !== "ids") die("mode must be ensure or ids.");
if (mode === "ids") { console.log(ACC.map(([r, id]) => `-v ${r}=${id}`).join(" ")); process.exit(0); }
for (const [k, v] of Object.entries({ DB, STAGING_SUPABASE_URL: URL_, STAGING_SERVICE_ROLE_KEY: KEY })) if (!v) die(`${k} is not set.`);
if ((DB + URL_ + KEY).includes(LIVE_REF)) die("a setting mentions the LIVE project.");
if (!PASSWORD || PASSWORD.length < 12) die("STAGING_REVIEWER_PASSWORD must be set, at least 12 characters.");
const local = ["127.0.0.1", "localhost", "[::1]"].includes(new URL(DB.trim()).hostname);
const rehearsal = process.env.FX_REHEARSAL === "1" && local;
const api = new URL(URL_.trim());
if (api.protocol !== "https:" || api.host !== `${STAGING_REF}.supabase.co`) die(`the API address is not https://${STAGING_REF}.supabase.co.`);
const base = rehearsal && process.env.FX_API_BASE ? process.env.FX_API_BASE.replace(/\/$/, "") : api.origin;
const headers = { apikey: KEY.trim(), authorization: `Bearer ${KEY.trim()}`, "content-type": "application/json" };
const sqlf = (q, ...vars) => execFileSync("psql", [DB, "-X", "-v", "ON_ERROR_STOP=1", "-At", "-F", "\t", ...vars.flatMap((v, i) => ["-v", `v${i}=${v}`])], { encoding: "utf8", input: q }).trim();
for (const [, id, email] of ACC) {                     // refuse before changing anything
  const byEmail = sqlf("select id from auth.users where lower(email) = lower(:'v0')", email);
  if (byEmail && byEmail !== id) die(`another account already uses ${email}.`);
  const byId = sqlf("select coalesce(email, '') from auth.users where id = :'v0'::uuid", id);
  if (byId && byId.toLowerCase() !== email) die(`demo id ${id.slice(0, 13)} is another account.`);
}
for (const [, id, email] of ACC) {
  if (sqlf("select 1 from auth.users where id = :'v0'::uuid", id)) { console.log(`account ${email}: exists`); continue; }
  changed = true;
  let r; try { r = await fetch(`${base}/auth/v1/admin/users`, { method: "POST", headers, body: JSON.stringify({ id, email, password: PASSWORD, email_confirm: true }) }); }
  catch { die("the staging API did not answer."); }
  if (!r.ok && sqlf("select lower(email) from auth.users where id = :'v0'::uuid", id) !== email) die(`account ${email}: create failed (HTTP ${r.status}).`);
  console.log(`account ${email}: created`);
}
for (const [, id, email] of ACC) {
  const ok = sqlf("select (lower(email) = lower(:'v1') and email_confirmed_at is not null and coalesce(phone, '') = '')::text from auth.users where id = :'v0'::uuid", id, email);
  if (ok !== "true") die(`account ${email} is not a confirmed email account without a phone.`);
}
console.log("demo-093: 5 sign-ins ready (password from STAGING_REVIEWER_PASSWORD, not printed)");
