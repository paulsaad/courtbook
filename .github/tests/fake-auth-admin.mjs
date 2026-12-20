// LOCAL REHEARSAL ONLY: a stand-in for Supabase Auth's admin users API (/auth/v1/admin/users), backed by the
// rehearsal's scratch database, so .github/scripts/device-fixtures/accounts.mjs can be exercised without staging.
//   node fake-auth-admin.mjs <port> <database url> <expected service key>
// MOCK_MODE (read from the file <port>.mode in the temp folder at each request): '' normal; 'other-project' answers as
// another project (every email differs); 'refuse-key' answers 401. Partial failures (the API is several separate calls):
//   'fail:<METHOD>:<n>'  the calls of METHOD after the first n answer 500 and change nothing (an outage part way)
//   'lost:<METHOD>:<n>'  the calls of METHOD after the first n DO their change, then answer 500 (the answer is lost)
// The count restarts whenever the mode changes.
import http from "node:http";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const [port, DB, KEY] = process.argv.slice(2);
const modeFile = `/tmp/fake-auth-${port}.mode`;
const mode = () => { try { return readFileSync(modeFile, "utf8").trim(); } catch { return ""; } };
let counted = { mode: "", n: 0 };
// 'ok' | 'fail' | 'lost' for this write call
const fate = (method) => {
  const m = mode().match(/^(fail|lost):([A-Z]+):(\d+)$/);
  if (!m || m[2] !== method) return "ok";
  if (counted.mode !== mode()) counted = { mode: mode(), n: 0 };
  counted.n += 1;
  return counted.n > Number(m[3]) ? m[1] : "ok";
};
const sql = (q, ...vars) => execFileSync("psql", [DB, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-At", ...vars.flatMap((v, i) => ["-v", `v${i}=${v}`])],
  { encoding: "utf8", input: q }).trim();
const send = (res, status, body) => { res.writeHead(status, { "content-type": "application/json", "x-total-count": "0" }); res.end(JSON.stringify(body ?? {})); };

http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    try {
      const u0 = new URL(req.url, "http://x");
      if (req.method === "POST" && u0.pathname === "/auth/v1/token" && u0.searchParams.get("grant_type") === "password") {
        // a password sign-in (anon key): refused for a banned account; makes a session; expires_in from 'expires:<n>'
        const body = raw ? JSON.parse(raw) : {};
        const row = sql("select id || ',' || (coalesce(banned_until, now() - interval '1 second') > now())::text from auth.users where lower(email) = lower(:'v0')", String(body.email || ""));
        if (!req.headers.apikey || !row) return send(res, 400, { msg: "invalid login" });
        const [uid, banned] = row.split(",");
        if (banned === "true") return send(res, 400, { msg: "user is banned" });
        sql("insert into auth.sessions (user_id) values (:'v0'::uuid)", uid);
        const m = mode().match(/^expires:(\d+)$/);
        return send(res, 200, { access_token: "rehearsal", token_type: "bearer", expires_in: m ? Number(m[1]) : 3600 });
      }
      if (mode() === "refuse-key" || req.headers.apikey !== KEY || req.headers.authorization !== `Bearer ${KEY}`) return send(res, 401, { msg: "invalid key" });
      const u = new URL(req.url, "http://x");
      const m = u.pathname.match(/^\/auth\/v1\/admin\/users(?:\/([0-9a-f-]{36}))?$/);
      if (!m) return send(res, 404, {});
      const id = m[1]; const body = raw ? JSON.parse(raw) : {};
      if (req.method === "GET" && !id) return send(res, 200, { users: [] });
      if (req.method === "GET") {
        const email = sql("select coalesce(email, '') from auth.users where id = :'v0'::uuid", id);
        if (!email && !sql("select 1 from auth.users where id = :'v0'::uuid", id)) return send(res, 404, {});
        return send(res, 200, { id, email: mode() === "other-project" ? `x${email}` : email });
      }
      const f = ["POST", "PUT", "DELETE"].includes(req.method) ? fate(req.method) : "ok";
      if (f === "fail") return send(res, 500, { msg: "injected outage" });
      const reply = (status, body) => send(res, f === "lost" ? 500 : status, f === "lost" ? { msg: "injected lost answer" } : body);
      if (req.method === "POST" && !id) {
        if (sql("select 1 from auth.users where lower(email) = lower(:'v0')", body.email)) return send(res, 422, { msg: "email exists" });
        // like Supabase (supabase/auth internal/api/admin.go): a user created without a password still gets one, a random
        // 64-character password the API never returns. 20 Dec: this stand-in used to leave the field empty, which is why
        // ct-094's old "no password" check passed here and failed on staging (run #426). The mark records whether WE sent one.
        sql("insert into auth.users (id, email, email_confirmed_at, encrypted_password) values (:'v0'::uuid, :'v1', case when :'v2' = 'true' then now() end, case when :'v3' = 'true' then 'set' else 'server-random' end)",
          body.id, body.email, String(body.email_confirm), String(typeof body.password === "string" && body.password.length > 0));
        return reply(200, { id: body.id, email: body.email });
      }
      if (req.method === "PUT" && id) {
        sql("update auth.users set email = :'v1', email_confirmed_at = coalesce(email_confirmed_at, case when :'v2' = 'true' then now() end), encrypted_password = 'set', banned_until = case when :'v3' = 'none' then null else banned_until end where id = :'v0'::uuid",
          id, body.email, String(body.email_confirm), String(body.ban_duration || ""));
        return reply(200, { id, email: body.email });
      }
      if (req.method === "DELETE" && id) {
        if (!sql("select 1 from auth.users where id = :'v0'::uuid", id)) return send(res, 404, { msg: "User not found" });
        sql("delete from auth.users where id = :'v0'::uuid", id);
        return reply(200, {});
      }
      return send(res, 405, {});
    } catch (e) { return send(res, 500, { msg: String(e.message).slice(0, 200) }); }
  });
}).listen(Number(port), "127.0.0.1");
