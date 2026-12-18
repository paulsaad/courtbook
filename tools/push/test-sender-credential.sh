#!/usr/bin/env bash
# Offline test of sender-credential.py (no network, no Supabase): a local stub verifies the HS256 signature as PostgREST
# would and answers like the staging API for push_sender (push_health 200; table and player function refused).
#   bash tools/push/test-sender-credential.sh
set -u
cd "$(dirname "$0")/../.."
d=$(mktemp -d); status=0
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; [ -n "${2:-}" ] && echo "     $2"; status=1; }
SECRET="test-secret-0123456789abcdef0123456789abcdef"; export SECRET
cat > "$d/stub.py" <<'PY'
import base64, hashlib, hmac, http.server, json, os, sys
S = os.environ["SECRET"].encode()
def role(h):
    t = (h.get("Authorization") or "").removeprefix("Bearer ")
    try:
        a, b, c = t.split(".")
        good = base64.urlsafe_b64encode(hmac.new(S, f"{a}.{b}".encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
        if not hmac.compare_digest(good, c): return None
        return json.loads(base64.urlsafe_b64decode(b + "=" * (-len(b) % 4))).get("role")
    except Exception: return None
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def answer(self):
        r = role(self.headers)
        if r is None: code = 401
        elif self.path.startswith("/rest/v1/rpc/push_health"): code = 200 if r in ("push_sender", "service_role") else 403
        elif self.path.startswith("/rest/v1/profiles"): code = 200 if r == "service_role" else 403
        elif self.path.startswith("/rest/v1/rpc/my_lessons"): code = 200 if r == "authenticated" else 403
        else: code = 404
        n = int(self.headers.get("Content-Length") or 0); self.rfile.read(n)
        self.send_response(code); self.end_headers(); self.wfile.write(b"{}")
    do_GET = answer; do_POST = answer
s = http.server.HTTPServer(("127.0.0.1", 0), H); print(s.server_port, flush=True); s.serve_forever()
PY
python3 "$d/stub.py" > "$d/port" & STUB=$!; trap 'kill $STUB 2>/dev/null; rm -rf "$d"' EXIT
for i in 1 2 3 4 5 6 7 8 9 10; do [ -s "$d/port" ] && break; sleep 0.2; done; PORT=$(cat "$d/port")
T="tools/push/sender-credential.py"
mk() { python3 - "$1" "$2" <<'PY'
import importlib.util, sys
spec = importlib.util.spec_from_file_location("sc", "tools/push/sender-credential.py"); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
print(m.make_token(sys.argv[1], "pwznauyioqykdwodwpvx", 1766000000, int(sys.argv[2])))
PY
}
tok=$(mk "$SECRET" 365)
want=$(python3 -c "
import base64,hmac,hashlib,json
b=lambda x: base64.urlsafe_b64encode(x).rstrip(b'=').decode()
h=b(json.dumps({'alg':'HS256','typ':'JWT'},separators=(',',':')).encode()); c=b(json.dumps({'iss':'supabase','ref':'pwznauyioqykdwodwpvx','role':'push_sender','iat':1766000000,'exp':1766000000+365*86400},separators=(',',':')).encode())
print(h+'.'+c+'.'+b(hmac.new(b'$SECRET',(h+'.'+c).encode(),hashlib.sha256).digest()))")
[ "$tok" = "$want" ] && ok "T1 the token is HS256 over {iss supabase, ref, role push_sender, iat, exp}, like the project's anon key" || bad "T1" "$tok"
python3 - <<'PY' 2>/dev/null && bad "T2 a short secret was accepted" || ok "T2 a secret shorter than 32 characters is refused"
import importlib.util
spec = importlib.util.spec_from_file_location("sc", "tools/push/sender-credential.py"); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
m.make_token("short", "x", 0, 1)
PY
run_check() { printf '%s\n%s\n' "$1" "anon-key" | python3 -c "
import getpass, sys, importlib.util
lines = iter(sys.stdin.read().split('\n')); getpass.getpass = lambda prompt='': next(lines)
spec = importlib.util.spec_from_file_location('sc', 'tools/push/sender-credential.py'); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
sys.exit(m.main(['check', '--base', 'http://127.0.0.1:$PORT']))"; }
out=$(run_check "$tok"); rc=$?
[ $rc = 0 ] && echo "$out" | grep -q "SENDER CREDENTIAL: PASS" && ok "T3 check: push_health 200, table read and player function refused → PASS" || bad "T3" "$out"
echo "$out$(mk "$SECRET" 1)" | grep -q "$SECRET" && bad "T4 the secret was printed" || ok "T4 the secret is never printed"
echo "$out" | grep -qF "$tok" && bad "T5 the token was printed by check" || ok "T5 check never prints the token"
wrong=$(mk "another-secret-0123456789abcdef0123456789ab" 365); out=$(run_check "$wrong"); rc=$?
[ $rc = 1 ] && echo "$out" | grep -q "FAIL C1 push_health with the token: HTTP 401" && ok "T6 control: a token the project does not trust fails C1 (401)" || bad "T6" "$out"
svc=$(python3 -c "
import base64,hmac,hashlib,json
b=lambda x: base64.urlsafe_b64encode(x).rstrip(b'=').decode()
h=b(b'{\"alg\":\"HS256\",\"typ\":\"JWT\"}'); c=b(json.dumps({'role':'service_role'}).encode())
print(h+'.'+c+'.'+b(hmac.new(b'$SECRET',(h+'.'+c).encode(),hashlib.sha256).digest()))")
out=$(run_check "$svc"); rc=$?
[ $rc = 1 ] && echo "$out" | grep -q "not 'push_sender'" && ok "T7 control: a service-role token is refused before any call" || bad "T7" "$out"
echo; [ $status = 0 ] && echo "SENDER CREDENTIAL TOOL: PASS" || echo "SENDER CREDENTIAL TOOL: FAIL"
exit $status
