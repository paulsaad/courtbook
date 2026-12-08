// LOCAL REHEARSAL ONLY: a stand-in for Supabase Auth's admin users API (/auth/v1/admin/users), backed by the
// rehearsal's scratch database, so .github/scripts/device-fixtures/accounts.mjs can be exercised without staging.
//   node fake-auth-admin.mjs <port> <database url> <expected service key>
// MOCK_MODE (read from the file <port>.mode in the temp folder at each request): '' normal; 'other-project' answers as
// another project (every email differs); 'refuse-key' answers 401.
import http from "node:http";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const [port, DB, KEY] = process.argv.slice(2);
const modeFile = `/tmp/fake-auth-${port}.mode`;
const mode = () => { try { return readFileSync(modeFile, "utf8").trim(); } catch { return ""; } };
const sql = (q, ...vars) => execFileSync("psql", [DB, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-At", ...vars.flatMap((v, i) => ["-v", `v${i}=${v}`])],
  { encoding: "utf8", input: q }).trim();
const send = (res, status, body) => { res.writeHead(status, { "content-type": "application/json", "x-total-count": "0" }); res.end(JSON.stringify(body ?? {})); };

http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    try {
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
      if (req.method === "POST" && !id) {
        if (sql("select 1 from auth.users where lower(email) = lower(:'v0')", body.email)) return send(res, 422, { msg: "email exists" });
        sql("insert into auth.users (id, email, email_confirmed_at, encrypted_password) values (:'v0'::uuid, :'v1', case when :'v2' = 'true' then now() end, 'set')",
          body.id, body.email, String(body.email_confirm));
        return send(res, 200, { id: body.id, email: body.email });
      }
      if (req.method === "PUT" && id) {
        sql("update auth.users set email = :'v1', email_confirmed_at = coalesce(email_confirmed_at, case when :'v2' = 'true' then now() end), encrypted_password = 'set' where id = :'v0'::uuid",
          id, body.email, String(body.email_confirm));
        return send(res, 200, { id, email: body.email });
      }
      if (req.method === "DELETE" && id) {
        sql("delete from auth.users where id = :'v0'::uuid", id);
        return send(res, 200, {});
      }
      return send(res, 405, {});
    } catch (e) { return send(res, 500, { msg: String(e.message).slice(0, 200) }); }
  });
}).listen(Number(port), "127.0.0.1");
