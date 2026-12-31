#!/usr/bin/env python3
"""staging-backup-proof.py over HTTP, offline: a fake GitHub API and a fake signed-storage host on 127.0.0.1.

Regression for preflight #324 (R8): GitHub answers a job-log request with a redirect to a signed storage address on
another host. urllib copied the GitHub token onto the redirected request; the storage host rejected it with HTTP 401
(as Azure storage does), so a valid backup could not be proved, and the token left GitHub. The fake storage host here
behaves the same way: it answers 401 to any request carrying an Authorization header.

Checks: the redirected download works and never carries the token; the old urllib behaviour reproduces the 401;
authentication failures (API 401/403, storage 403) end in one clear line, without a traceback, the token or the
signature; unsafe redirects (plain http to a non-loopback host, credentials in the address, too many hops) are refused;
a redirect back to the API host gets no token; the backup decision (sha256, Kept line) is still enforced on this path.
Run: python3 .github/tests/staging-backup-proof-http.py   (no network, no secret)
"""
import datetime
import http.server
import importlib.util
import json
import os
import subprocess
import sys
import threading
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SCRIPT = os.path.join(ROOT, ".github", "scripts", "staging-backup-proof.py")
TOKEN = "ghs_FAKEtokenNeverPrinted0123456789abcdef"
SIG = "sv=2025&sig=SIGNATURENeverPrinted%2Fabc&se=2026-12-09T12%3A00Z"
SHA = "8a1b9b7e4967ca423e9540c2d41b1e8fea039cc21d296056edc668f845e3950b"
NAME = "courtbook-staging-20261209-0945"
AZURE_401 = "Server failed to authenticate the request. Please refer to the information in the www-authenticate header."

state = {"mode": "ok", "api_seen": [], "storage_seen": []}
HEAD = "7" * 40
sys.dont_write_bytecode = True  # no __pycache__ beside the script
_spec = importlib.util.spec_from_file_location("proof", SCRIPT); PROOF = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(PROOF)
BLOBS = {f: subprocess.check_output(["git", "-C", ROOT, "hash-object", f], text=True).strip() for f in PROOF.IMPLEMENTATION_FILES}
C090_LINES = ["Backing up: staging (project pwznauyioqykdwodwpvx, aws-0-eu-central-1.pooler.supabase.com:5432, certificate and host name verified)",
              "source TLS (verify-full): SSL connection (protocol: TLSv1.3",
              "source stage: 135 applied, last 0135_push_token_possession.sql",
              "RESTORE VERIFIED: every row count, data hash (public tables, accounts, storage records), security setting and schema fingerprint matches",
              "encrypted file opens with the passphrase and holds: backup/ backup/counts.txt backup/data.sql backup/roles.sql backup/schema.sql backup/security.sql "]


def now_iso(hours_ago: float) -> str:
    t = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=hours_ago)
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


class Quiet(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body=b"", ctype="application/json", headers=()):
        self.send_response(code)
        for k, v in headers:
            self.send_header(k, v)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class Api(Quiet):
    def do_GET(self):
        auth = self.headers.get("Authorization")
        state["api_seen"].append((self.path, auth))
        mode = state["mode"]
        if mode == "api403":
            return self.send(403, b'{"message":"Resource not accessible by integration"}')
        if auth != f"Bearer {TOKEN}":
            return self.send(401, b'{"message":"Bad credentials"}')
        p = self.path
        if p == "/repos/o/r/actions/runs/25":
            if mode == "notjson":
                return self.send(200, b"<html>maintenance</html>", "text/html")
            return self.send(200, json.dumps({"id": 25, "path": ".github/workflows/db-backup.yml", "event": "workflow_dispatch",
                                              "head_branch": "ops/080-staging-preflight", "status": "completed",
                                              "conclusion": "success", "created_at": now_iso(1), "head_sha": HEAD}).encode())
        if p == f"/repos/o/r/git/trees/{HEAD}?recursive=1":   # the run's commit (c090: the reviewed implementation)
            blobs = dict(BLOBS)
            if mode == "c090changed":
                blobs[".github/workflows/db-backup.yml"] = "e" * 40
            return self.send(200, json.dumps({"sha": HEAD, "truncated": mode == "c090trunc",
                                              "tree": [{"path": k, "type": "blob", "sha": v} for k, v in blobs.items()]}).encode())
        if p == "/repos/o/r/actions/runs/25/jobs?per_page=100":
            return self.send(200, json.dumps({"jobs": [{"id": 7}, {"id": 8}]}).encode())
        if p == "/repos/o/r/actions/runs/25/artifacts?per_page=100":
            return self.send(200, json.dumps({"artifacts": [{"name": NAME, "expired": False,
                                                             "expires_at": "2026-12-16T09:50:00Z"}]}).encode())
        if p.startswith("/repos/o/r/actions/jobs/") and p.endswith("/logs"):
            job = p.split("/")[-2]
            if mode == "plainhttp":
                target = f"http://storage.example.invalid/logs/{job}?{SIG}"
            elif mode == "userinfo":
                target = f"https://user:pw@storage.example.invalid/logs/{job}?{SIG}"
            else:
                target = f"http://127.0.0.1:{state['sport']}/logs/{job}?{SIG}"
            return self.send(302, b"", "text/plain", [("Location", target)])
        if p.startswith("/back-to-api"):
            return self.send(200, b"should never be reached without a token", "text/plain")
        return self.send(404, b'{"message":"Not Found"}')


class Storage(Quiet):
    def do_GET(self):
        auth = self.headers.get("Authorization")
        state["storage_seen"].append((self.path, auth, dict(self.headers)))
        mode = state["mode"]
        if auth is not None:  # Azure storage: a bearer header on a signed address is an authentication failure
            return self.send(401, AZURE_401.encode(), "application/xml",
                             [("WWW-Authenticate", 'Bearer authorization_uri=https://login.example/, resource_id=https://storage.example')])
        if mode == "expired":
            return self.send(403, b"<Error><Code>AuthenticationFailed</Code><Message>Signed expiry time has passed</Message></Error>",
                             "application/xml")
        if mode == "loop":
            return self.send(302, b"", "text/plain", [("Location", self.path)])
        if mode == "backtoapi":
            return self.send(302, b"", "text/plain", [("Location", f"http://127.0.0.1:{state['aport']}/back-to-api")])
        if not self.path.endswith(SIG):
            return self.send(403, b"<Error>signature mismatch</Error>", "application/xml")
        job = self.path.split("?")[0].split("/")[-1]
        if job == "7":
            kept = "" if mode == "nokept" else f"2026-12-09T09:58:01.1234567Z Kept: {NAME}.tar.gpg  sha256 {SHA}\n"
            c090 = "".join(f"2026-12-09T09:5{i}:00.0000000Z {line}\n" for i, line in enumerate(C090_LINES)) if mode.startswith("c090") else ""
            body = f"2026-12-09T09:50:00.0000000Z 173 checks, 0 different\n{c090}{kept}"
        else:
            body = "2026-12-09T09:59:00.0000000Z post job cleanup\n"
        return self.send(200, body.encode(), "text/plain")


def serve(handler):
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


api, storage = serve(Api), serve(Storage)
state["aport"], state["sport"] = api.server_address[1], storage.server_address[1]
BASE_ENV = {k: v for k, v in os.environ.items() if k.lower() not in ("http_proxy", "https_proxy", "all_proxy", "no_proxy")}
BASE_ENV.update({"NO_PROXY": "127.0.0.1,localhost", "no_proxy": "127.0.0.1,localhost",
                 "GITHUB_API_URL": f"http://127.0.0.1:{state['aport']}", "REPO": "o/r", "BACKUP_RUN_ID": "25"})

passed, failed = 0, 0


def check(name, cond, detail=""):
    global passed, failed
    if cond:
        passed += 1
        print(f"ok    {name}")
    else:
        failed += 1
        print(f"FAIL  {name}  {detail}")


def run(mode, token=TOKEN, sha=SHA, api_url=None):
    state.update(mode=mode, api_seen=[], storage_seen=[])
    env = dict(BASE_ENV, GH_TOKEN=token, BACKUP_SHA256=sha)
    if mode.startswith("c090"):
        env["BACKUP_PURPOSE"] = "c090"
    if api_url:
        env["GITHUB_API_URL"] = api_url
    r = subprocess.run([sys.executable, "-I", SCRIPT], env=env, capture_output=True, text=True, timeout=60)
    out = r.stdout + r.stderr
    return r.returncode, out


def r8_line(out):  # what staging-db.yml hands to row R8
    lines = [l for l in out.splitlines() if not l.startswith("BACKUP_CREATED=")]
    return lines[0].replace("::error::", "") if lines else ""


def clean(name, out):
    check(f"{name}: no traceback", "Traceback" not in out, out[-300:])
    check(f"{name}: the token is not printed", TOKEN not in out and "FAKEtoken" not in out)
    check(f"{name}: the signature is not printed", "SIGNATURENeverPrinted" not in out and "sig=" not in out)


# 1. The real shape: redirected log downloads. Passes, and the token never reaches the storage host.
code, out = run("ok")
check("redirected download: backup verified (exit 0)", code == 0 and "verified staging backup: run 25" in out, out[-400:])
check("redirected download: BACKUP_CREATED printed", "\nBACKUP_CREATED=" in "\n" + out)
check("redirected download: both job logs fetched from storage", len(state["storage_seen"]) == 2, state["storage_seen"])
check("redirected download: storage never received an Authorization header",
      all(a is None for _, a, _ in state["storage_seen"]))
check("redirected download: storage received no GitHub-specific header",
      all(not any(k.lower().startswith("x-github") for k in h) for _, _, h in state["storage_seen"]))
check("redirected download: every API request carried the token",
      state["api_seen"] and all(a == f"Bearer {TOKEN}" for _, a in state["api_seen"]))
clean("redirected download", out)

# 2. The defect, reproduced: urllib's own redirect handling (the old get()) forwards the token and gets the 401.
state.update(mode="ok", storage_seen=[])
old = urllib.request.Request(f"http://127.0.0.1:{state['aport']}/repos/o/r/actions/jobs/7/logs",
                             headers={"Authorization": f"Bearer {TOKEN}", "User-Agent": "old"})
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
try:
    opener.open(old, timeout=10)
    old_code = 200
except urllib.error.HTTPError as e:
    old_code = e.code
check("old behaviour reproduced: urllib redirect gets HTTP 401 from storage", old_code == 401, old_code)
check("old behaviour reproduced: urllib forwarded the GitHub token to the storage host",
      [a for _, a, _ in state["storage_seen"]] == [f"Bearer {TOKEN}"], state["storage_seen"])

# 3. Authentication failures at the API: one clear line for R8.
code, out = run("ok", token="ghs_wrong")
check("API 401 (wrong token): exit 1", code == 1)
check("API 401: one clear line for R8", "refused the workflow token" in r8_line(out) and "HTTP 401" in r8_line(out), r8_line(out))
check("API 401: storage never contacted", state["storage_seen"] == [])
clean("API 401", out.replace("ghs_wrong", ""))
check("API 401: the wrong token is not printed either", "ghs_wrong" not in out)
code, out = run("api403")
check("API 403 (no actions: read): exit 1 with a clear line", code == 1 and "HTTP 403" in r8_line(out)
      and "actions: read" in r8_line(out), r8_line(out))
clean("API 403", out)

# 4. Authentication failure at the storage host (signature expired): clear, and says the token was not sent.
code, out = run("expired")
check("storage 403: exit 1", code == 1)
check("storage 403: names the signed download and the status", "signed download address on 127.0.0.1 answered HTTP 403"
      in r8_line(out) and "GitHub token was not sent" in r8_line(out), r8_line(out))
check("storage 403: no Authorization header reached storage", all(a is None for _, a, _ in state["storage_seen"]))
clean("storage 403", out)

# 5. Unsafe redirects are refused before any request is made to them.
code, out = run("plainhttp")
check("redirect to plain http on another host: refused", code == 1 and "refused a redirect" in r8_line(out)
      and "not https" in r8_line(out), r8_line(out))
clean("plain-http redirect", out)
code, out = run("userinfo")
check("redirect with credentials in the address: refused", code == 1 and "refused a redirect" in r8_line(out), r8_line(out))
check("redirect with credentials: the address's credentials are not printed", "user:pw" not in out)
clean("userinfo redirect", out)
code, out = run("loop")
check("redirect loop: stops after 3 hops", code == 1 and "more than 3 redirects" in r8_line(out)
      and len(state["storage_seen"]) == 3, (r8_line(out), len(state["storage_seen"])))
clean("redirect loop", out)
code, out = run("backtoapi")
back = [a for p, a in state["api_seen"] if p.startswith("/back-to-api")]
check("redirect back to the API host: the token is not re-sent", back == [None], back)
check("redirect back to the API host: fails clearly", code == 1 and "answered HTTP 401" in r8_line(out), r8_line(out))
clean("back to API", out)

# 6. The backup decision is unchanged on this path: wrong sha256 and a missing Kept line still refuse.
code, out = run("ok", sha="0" * 64)
check("wrong sha256 over HTTP: refused", code == 1 and "is not the one run 25 kept" in r8_line(out), r8_line(out))
code, out = run("nokept")
check("no Kept line over HTTP: refused", code == 1 and "has 0 'Kept: courtbook-staging-" in r8_line(out), r8_line(out))

# 7. Other failures stay one line.
code, out = run("notjson")
check("API answers HTML: one clear line", code == 1 and "did not answer with JSON" in r8_line(out), r8_line(out))
clean("not JSON", out)
dead = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Quiet)
dead_port = dead.server_address[1]
dead.server_close()
code, out = run("ok", api_url=f"http://127.0.0.1:{dead_port}")
check("API unreachable: one clear line", code == 1 and "could not reach 127.0.0.1" in r8_line(out), r8_line(out))
clean("unreachable", out)

# 8. The redirect policy itself.
sys.dont_write_bytecode = True  # no __pycache__ beside the script
spec = importlib.util.spec_from_file_location("bp", SCRIPT)
bp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bp)
ok = bp._redirect_ok
check("policy: https → https allowed", ok("https://api.github.com/x", "https://results.example.net/y?sig=1"))
check("policy: https → http refused", not ok("https://api.github.com/x", "http://results.example.net/y"))
check("policy: http loopback → http internet refused", not ok("http://127.0.0.1:1/x", "http://example.com/y"))
check("policy: http internet → http loopback refused", not ok("http://example.com/x", "http://127.0.0.1:1/y"))
check("policy: credentials in the address refused", not ok("https://api.github.com/x", "https://a:b@results.example.net/y"))
check("policy: other schemes refused", not ok("https://api.github.com/x", "file:///etc/passwd")
      and not ok("https://api.github.com/x", "ftp://example.com/y"))
check("policy: the default API is https://api.github.com",
      subprocess.run([sys.executable, "-I", "-c", f"import runpy; m = runpy.run_path({SCRIPT!r}); print(m['API'])"],
                     env={k: v for k, v in BASE_ENV.items() if k != "GITHUB_API_URL"}, capture_output=True, text=True)
      .stdout.strip() == "https://api.github.com")
check("where(): never prints a query", bp._where(f"https://h.example/p?{SIG}") == "https://h.example/p")

# 15 Dec (review of #491, finding 1): the 0136 use reads the run's commit tree with the token and binds the implementation.
code, out = run("c090")
tree_path = f"/repos/o/r/git/trees/{HEAD}?recursive=1"
check("c090: the reviewed implementation at the run's commit: accepted", code == 0
      and f"BACKUP_IMPLEMENTATION={HEAD} {PROOF.IMPLEMENTATION_DIGEST}" in out and "BACKUP_STAGE=135|" in out, out[-400:])
check("c090: the commit tree was read from the API with the token, once",
      [a for pth, a in state["api_seen"] if pth == tree_path] == [f"Bearer {TOKEN}"], state["api_seen"])
clean("c090", out)
code, out = run("c090changed")
check("c090: the backup workflow differs at the run's commit: refused", code == 1 and "not the reviewed one" in out, out[-300:])
code, out = run("c090trunc")
check("c090: a truncated commit tree: refused", code == 1 and "could not be read whole" in out, out[-300:])
code, out = run("ok")
check("rel080 (no purpose): the commit tree is not read", code == 0 and all(pth != tree_path for pth, _ in state["api_seen"]))

api.shutdown()
storage.shutdown()
print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
