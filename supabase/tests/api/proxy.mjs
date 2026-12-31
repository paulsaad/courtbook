// /rest/v1/* → PostgREST, as Supabase serves it (headers and body passed through unchanged).
// Fault injection for the acceptance tests (POST /__fault with JSON { match, mode, count, ms }):
//   lose_response  the request reaches the database and commits, then the connection drops before the answer
//                  (what a phone sees when mobile data cuts out mid-request);
//   no_connection  the connection drops before the request is sent (nothing reaches the database);
//   delay          the request waits `ms` before it is sent.
// `match` is a substring of the path (e.g. "rpc/book_at_desk"); `count` how many requests it applies to.
// /auth/v1/user and /auth/v1/logout: a minimal stand-in for Supabase Auth, for the browser tests (supabase/tests/web_e2e).
//   The website's server checks each request's session with Auth (auth.getUser / getClaims call /auth/v1/user). Here a
//   token is accepted only if it is a JWT signed with this run's secret (API_JWT_SECRET, the one PostgREST checks), not
//   expired, for role authenticated; the answer is the user Supabase Auth would return for its sub. Nothing else of
//   Auth is served (no sign-in, no refresh): tests sign their own tokens, as the API tests do.
import http from "node:http";
import { createHmac, timingSafeEqual } from "node:crypto";
const UP = { host: "127.0.0.1", port: 3011 };
const SECRET = process.env.API_JWT_SECRET ?? "";
let faults = [];
function verified(auth) {
  const m = /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(auth ?? "");
  if (!m || !SECRET) return null;
  const want = createHmac("sha256", SECRET).update(`${m[1]}.${m[2]}`).digest();
  const got = Buffer.from(m[3], "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  const c = JSON.parse(Buffer.from(m[2], "base64url").toString());
  return c.role === "authenticated" && c.sub && c.exp > Date.now() / 1000 ? c : null;
}
// Supabase Auth answers browsers from other origins (CORS), as PostgREST does: the website's own pages call it from the
// browser (e.g. auth.getUser() before a booking).
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version" };
function authStub(req, res) {
  const json = (code, body) => { res.writeHead(code, { "content-type": "application/json", ...CORS }); res.end(JSON.stringify(body)); };
  const path = req.url.split("?")[0];
  if (req.method === "OPTIONS") { res.writeHead(204, CORS); res.end(); return; }
  if (path === "/auth/v1/logout") { res.writeHead(204, CORS); res.end(); return; }
  if (path !== "/auth/v1/user" || req.method !== "GET") return json(404, { code: 404, error_code: "not_found", msg: "not served by the local stand-in" });
  const c = verified(req.headers.authorization);
  if (!c) return json(401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
  json(200, { id: c.sub, aud: "authenticated", role: "authenticated", email: c.email ?? "", phone: c.phone ?? "",
    app_metadata: { provider: "email", providers: ["email"] }, user_metadata: {}, identities: [],
    created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", is_anonymous: false });
}
http.createServer((req, res) => {
  if (req.url.startsWith("/auth/v1/")) { authStub(req, res); return; }
  if (req.url === "/__fault") {
    let body = ""; req.on("data", (c) => (body += c));
    req.on("end", () => { const f = JSON.parse(body || "{}"); if (f.clear) faults = []; else faults.push({ count: 1, ...f }); res.end("ok"); });
    return;
  }
  if (!req.url.startsWith("/rest/v1")) { res.writeHead(404); res.end("not found"); return; }
  const path = req.url.slice("/rest/v1".length) || "/";
  const f = faults.find((x) => x.count > 0 && path.includes(x.match));
  if (f) f.count--;
  const send = () => {
    if (f?.mode === "no_connection") { req.socket.destroy(); return; }
    const up = http.request({ ...UP, path, method: req.method, headers: { ...req.headers, host: `${UP.host}:${UP.port}` } }, (r) => {
      if (f?.mode === "lose_response") { r.resume(); r.on("end", () => req.socket.destroy()); return; }
      res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res);
    });
    up.on("error", (e) => { res.writeHead(502); res.end(String(e)); });
    req.pipe(up);
  };
  if (f?.mode === "delay") setTimeout(send, f.ms ?? 1000); else send();
}).listen(54329, "127.0.0.1");
