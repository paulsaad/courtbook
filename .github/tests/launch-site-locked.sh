#!/usr/bin/env bash
# launch-site-check.mjs LOCKED=1: only Vercel's own refusal counts as locked.
set -u; cd "$(dirname "$0")/../.."; W=$(mktemp -d); bad=0; trap 'rm -rf "$W"' EXIT
cat > "$W/s.mjs" <<'J'
import http from "node:http"; const m = process.argv[2];
http.createServer((q, r) => { const a = (s, h, t) => { r.writeHead(s, h); r.end(t); };
  if (m === "locked") return a(401, {}, "Authentication Required"); if (m === "sso") return a(302, { location: "https://vercel.com/sso-api?url=x" }, "");
  if (m === "leak") return q.url === "/api/health" ? a(200, {}, '{"ok":true}') : a(401, {}, "x"); if (m === "own") return a(302, { location: "/login" }, "");
  a(200, {}, "app _next/static"); }).listen(8099, "127.0.0.1");
J
for c in "locked:0" "sso:0" "leak:1" "own:1" "open:1"; do node "$W/s.mjs" "${c%:*}" & p=$!; for i in $(seq 1 50); do (exec 3<>/dev/tcp/127.0.0.1/8099) 2>/dev/null && break; sleep 0.2; done; LAUNCH_CHECK_LOCAL=1 WEB=http://127.0.0.1:8099 LOCKED=1 node .github/scripts/launch-site-check.mjs >/dev/null; r=$?; kill $p; wait $p 2>/dev/null
  [ $r = "${c#*:}" ] && echo "ok   ${c%:*}" || { echo "FAIL ${c%:*}: exit $r"; bad=1; }; done; exit $bad
