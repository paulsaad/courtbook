#!/usr/bin/env bash
# The M1 restrict preflight's website half (.github/scripts/m1-served-website.mjs) against a local stand-in server.
# Every refusal path must refuse, and only a switched build that contains the switch commit may pass. No network.
set -u
cd "$(dirname "$0")/../../.."
SCRIPT=$PWD/.github/scripts/m1-served-website.mjs
# a throwaway repository with three commits: BEFORE -> SWITCH -> AFTER (CI's checkout is shallow; this needs none of it)
REPO=$(mktemp -d); trap 'rm -rf "$REPO"' EXIT
( cd "$REPO" && git init -q && for c in before switch after; do git -c user.email=t@t -c user.name=t commit -q --allow-empty -m "$c"; done )
BEFORE=$(git -C "$REPO" rev-parse HEAD~2); SWITCH=$(git -C "$REPO" rev-parse HEAD~1); AFTER=$(git -C "$REPO" rev-parse HEAD)
status=0
run() {  # <label> <expect pass|fail> <server mode> <answer commit>
  local port=$((20000 + RANDOM % 20000))
  MODE=$3 COMMIT=$4 PORT=$port node -e '
    const http = require("http"); let n = 0;
    http.createServer((q, r) => {
      n++;
      if (!q.url.startsWith("/api/health/m1")) { r.writeHead(404); return r.end(); }
      if (process.env.MODE === "missing") { r.writeHead(404); return r.end("not found"); }
      if (process.env.MODE === "old") { r.writeHead(200, {"content-type": "application/json"}); return r.end(JSON.stringify({ m1: "expanded", commit: process.env.COMMIT })); }
      if (process.env.MODE === "flap" && n === 2) { r.writeHead(200); return r.end(JSON.stringify({ m1: "switched", commit: "f".repeat(40) })); }
      if (process.env.MODE === "nocommit") { r.writeHead(200); return r.end(JSON.stringify({ m1: "switched", commit: null })); }
      r.writeHead(200, {"content-type": "application/json"}); r.end(JSON.stringify({ m1: "switched", commit: process.env.COMMIT }));
    }).listen(+process.env.PORT, "127.0.0.1");' & local srv=$!
  sleep 0.5
  if (cd "$REPO" && M1_SERVED_LOCAL_TEST=1 WEB=http://127.0.0.1:$port SWITCH_SHA=$SWITCH GAP_MS=50 node "$SCRIPT") >/tmp/m1served.log 2>&1; then got=pass; else got=fail; fi
  kill $srv 2>/dev/null; wait $srv 2>/dev/null
  if [ "$got" = "$2" ]; then echo "ok   $1"; else echo "FAIL $1 (expected $2, got $got)"; sed 's/^/     /' /tmp/m1served.log; status=1; fi
}
run "W1 a switched build that contains the switch commit passes"          pass ok       "$AFTER"
run "W1b … the switch commit itself passes"                               pass ok       "$SWITCH"
run "W2 a website from before the switch (no route, 404) is refused"      fail missing  "$AFTER"
run "W3 a build reporting another stage is refused"                       fail old      "$AFTER"
run "W4 a served commit OLDER than the switch is refused"                 fail ok       "$BEFORE"
run "W5 an answer whose commit changes between rounds is refused"         fail flap     "$AFTER"
run "W6 a build that reports no commit is refused"                        fail nocommit "$AFTER"
(cd "$REPO" && M1_SERVED_LOCAL_TEST=1 WEB=http://example.com SWITCH_SHA=$SWITCH node "$SCRIPT") >/dev/null 2>&1 \
  && { echo "FAIL W7 a non-https origin outside the test harness was accepted"; status=1; } || echo "ok   W7 a non-https origin outside the test harness is refused"
exit $status
