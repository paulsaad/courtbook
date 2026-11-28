#!/usr/bin/env python3
"""Local cases for .github/scripts/credential-check.py. Never contacts Expo, Sentry, Supabase or staging.

A stand-in HTTP server on 127.0.0.1 answers like Expo's GraphQL API, Sentry's release list and Supabase's
admin API; the tester-password part uses scratch local databases (needs a local PostgreSQL; run as
`sudo -u postgres python3 .github/tests/credential-check-cases.py`). Every case runs the real main()
with a step summary file, and asserts that no fake credential, hash, fragment or response text appears
in what GitHub would show (the output without ::add-mask:: lines, a carriage return counting as a line
break, plus the summary). Exit 0 when every case passes.
"""
import base64, contextlib, ctypes, ctypes.util, http.server, importlib.util, io, json, os, pathlib, re
import subprocess, sys, tempfile, threading

ROOT = pathlib.Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("cc", ROOT / ".github/scripts/credential-check.py")
cc = importlib.util.module_from_spec(spec); spec.loader.exec_module(cc)
REF, LIVE = cc.STAGING_REF, cc.LIVE_REF

def b64u(obj):
    return base64.urlsafe_b64encode(json.dumps(obj).encode()).decode().rstrip("=")

def jwt(claims, sig="FakeSignatureXyz123"):
    return f"{b64u({'alg': 'HS256', 'typ': 'JWT'})}.{b64u(claims)}.{sig}"

# ---- fake credentials (none is real); every one of these must never be shown
EXPO_GOOD, EXPO_OTHER, EXPO_BAD, EXPO_ERR, EXPO_REDIR = ("ExpoGoodToken_ab12cd34ef56gh78", "ExpoOtherProj_ab12cd34ef56gh7",
                                                         "ExpoRevoked_ab12cd34ef56gh78ij", "ExpoGqlErr_ab12cd34ef56gh78ij",
                                                         "ExpoRedirect_ab12cd34ef56gh78i")
def sentry_tok(org, region, secret):
    return "sntrys_" + base64.b64encode(json.dumps({"iat": 1, "url": "https://sentry.io", "region_url": region,
                                                     "org": org}).encode()).decode() + "_" + secret
LOCAL = None  # filled with the stand-in's address
SERVICE_GOOD = jwt({"iss": "supabase", "ref": REF, "role": "service_role"}, "SrvGoodSigAaaaBbbb")
SERVICE_ANON = jwt({"iss": "supabase", "ref": REF, "role": "anon"}, "AnonSigCcccDddd")
SERVICE_LIVE = jwt({"iss": "supabase", "ref": LIVE, "role": "service_role"}, "LiveSigEeeeFfff")
SERVICE_FORGED = jwt({"iss": "supabase", "ref": REF, "role": "service_role"}, "ForgedSigGggg")
SECRET_GOOD, SECRET_ODD = "sb_secret_GoodNewKey1234567890", "sb_secret_OddAnswerKey987654"
# HTTP 403 diagnosis: an edge refusal (plain text), a GraphQL auth error, a JSON 403 with a code, ...
EXPO_EDGE, EXPO_UNAUTH, EXPO_403CODE = ("ExpoEdge403_ab12cd34ef56gh78ij", "ExpoUnauth_ab12cd34ef56gh78ijk",
                                        "Expo403Code_ab12cd34ef56gh78ij")
SECRET_EDGE, SECRET_NOTADMIN, SECRET_OLDGOTRUE, SECRET_404TEXT = (
    "sb_secret_EdgeBlocked12345678", "sb_secret_NotAdmin123456789", "sb_secret_OldGotrue12345678",
    "sb_secret_TextNotFound1234567")
EDGE_TEXT = "error code: 1010"
ua_seen = []
TESTER_PW = "Tester-Pass-2026!#"
LEAK_IN_BODY = "BodyLeakMarker7781"
seen = []

class Stub(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def text(self, code, body):
        raw = body.encode()
        self.send_response(code); self.send_header("content-type", "text/plain")
        self.send_header("content-length", str(len(raw))); self.end_headers(); self.wfile.write(raw)
    def edge(self):
        """Models an edge rule that refuses Python's default User-Agent before the service sees the request."""
        ua = self.headers.get("user-agent", "")
        ua_seen.append(ua)
        if ua.startswith("Python-urllib") or not ua:
            self.text(403, EDGE_TEXT); return True
        return False
    def reply(self, code, obj, headers=()):
        raw = json.dumps(obj).encode()
        self.send_response(code)
        for k, v in headers: self.send_header(k, v)
        self.send_header("content-type", "application/json"); self.send_header("content-length", str(len(raw)))
        self.end_headers(); self.wfile.write(raw)
    def do_POST(self):
        seen.append(self.path)
        n = int(self.headers.get("content-length", 0)); self.rfile.read(n)
        if self.edge(): return
        auth = self.headers.get("authorization", "")
        if self.path != "/graphql": return self.reply(404, {})
        if auth == f"Bearer {EXPO_GOOD}":
            return self.reply(200, {"data": {"meActor": {"__typename": "Robot", "firstName": "github-ci"},
                                             "app": {"byId": {"fullName": "@paulsaad/courtbook"}}}})
        if auth == f"Bearer {EXPO_OTHER}":
            return self.reply(200, {"data": {"meActor": {"__typename": "User", "username": "someone"},
                                             "app": {"byId": None}}, "errors": [{"message": LEAK_IN_BODY}]})
        if auth == f"Bearer {EXPO_ERR}":
            return self.reply(200, {"data": None, "errors": [{"message": f"bad {LEAK_IN_BODY} {EXPO_ERR}"}]})
        if auth == f"Bearer {EXPO_EDGE}":
            return self.text(403, f"Forbidden {LEAK_IN_BODY}")
        if auth == f"Bearer {EXPO_UNAUTH}":
            return self.reply(200, {"data": None, "errors": [{"message": f"{LEAK_IN_BODY} unauthorized",
                                                             "extensions": {"errorCode": "UNAUTHORIZED_ERROR"}}]})
        if auth == f"Bearer {EXPO_403CODE}":
            return self.reply(403, {"errors": [{"message": LEAK_IN_BODY, "extensions": {"errorCode": "FORBIDDEN_ERROR"}}]})
        if auth == f"Bearer {EXPO_REDIR}":
            return self.reply(302, {"m": LEAK_IN_BODY}, [("location", f"{LOCAL}/stolen")])
        return self.reply(401, {"error": f"unauthorized {LEAK_IN_BODY}"})
    def do_GET(self):
        seen.append(self.path)
        if self.edge(): return
        auth, apikey = self.headers.get("authorization", ""), self.headers.get("apikey", "")
        m = re.fullmatch(r"/api/0/projects/([^/]+)/([^/]+)/releases/\?per_page=1", self.path)
        if m:
            tok = auth.removeprefix("Bearer ")
            if m.groups() != ("courtbook", "react-native"): return self.reply(404, {"detail": LEAK_IN_BODY})
            if tok.endswith("_SentryGoodSecret123"): return self.reply(200, [{"version": LEAK_IN_BODY}])
            if tok.endswith("_SentryNoScope4567"): return self.reply(403, {"detail": LEAK_IN_BODY})
            if tok.endswith("_SentryEdge403x99"): return self.text(403, f"Forbidden {LEAK_IN_BODY}")
            return self.reply(401, {"detail": f"Invalid token {LEAK_IN_BODY}"})
        if self.path == f"/auth/v1/admin/users/{cc.NO_SUCH_USER}":
            if apikey in (SERVICE_GOOD, SECRET_GOOD) and (apikey.startswith("sb_") or auth == f"Bearer {apikey}"):
                return self.reply(404, {"code": 404, "error_code": "user_not_found", "msg": "User not found"})
            if apikey == SECRET_ODD: return self.reply(200, {"id": LEAK_IN_BODY, "email": "x@y.z"})
            if apikey == SECRET_EDGE: return self.text(403, f"Forbidden {LEAK_IN_BODY}")
            if apikey == SECRET_NOTADMIN: return self.reply(403, {"code": 403, "error_code": "not_admin", "msg": LEAK_IN_BODY})
            if apikey == SECRET_OLDGOTRUE: return self.reply(404, {"code": 404, "msg": "User not found"})
            if apikey == SECRET_404TEXT: return self.text(404, f"Not Found {LEAK_IN_BODY}")
            if apikey == SERVICE_ANON: return self.reply(403, {"error_code": "not_admin", "msg": LEAK_IN_BODY})
            return self.reply(401, {"msg": f"Invalid JWT {LEAK_IN_BODY}"})
        return self.reply(404, {})

srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Stub)
threading.Thread(target=srv.serve_forever, daemon=True).start()
LOCAL = f"http://127.0.0.1:{srv.server_address[1]}"
cc.EXPO_GRAPHQL = f"{LOCAL}/graphql"
cc.SUPABASE_BASE = LOCAL
cc.SENTRY_HOST = re.compile(r"^(https://(?:[a-z]{2}\.)?sentry\.io|" + re.escape(LOCAL) + ")$")
SENTRY_GOOD = sentry_tok("courtbook", LOCAL, "SentryGoodSecret123")
SENTRY_NOSCOPE = sentry_tok("courtbook", LOCAL, "SentryNoScope4567")
SENTRY_REVOKED = sentry_tok("courtbook", LOCAL, "SentryRevokedSecret89")
SENTRY_OTHERORG = sentry_tok("someoneelse", LOCAL, "SentryOtherOrgSecret1")
SENTRY_EVILHOST = sentry_tok("courtbook", "https://evil.example.com", "SentryEvilHostSecret2")
SENTRY_EDGE = sentry_tok("courtbook", LOCAL, "SentryEdge403x99")

FAKES = [EXPO_GOOD, EXPO_OTHER, EXPO_BAD, EXPO_ERR, EXPO_REDIR, SENTRY_GOOD, SENTRY_NOSCOPE, SENTRY_REVOKED,
         SENTRY_OTHERORG, SENTRY_EVILHOST, "SentryGoodSecret123", "SentryNoScope4567", "SentryRevokedSecret89",
         "SentryOtherOrgSecret1", "SentryEvilHostSecret2", SERVICE_GOOD, SERVICE_ANON, SERVICE_LIVE, SERVICE_FORGED,
         "SrvGoodSigAaaaBbbb", "ForgedSigGggg", SECRET_GOOD, SECRET_ODD, TESTER_PW, LEAK_IN_BODY,
         "NewlineFrag881", "CrFrag992", "TesterWrongPw-1234", "DbPassw0rd-Local77", "S3cretPassw0rd",
         EXPO_EDGE, EXPO_UNAUTH, EXPO_403CODE, SECRET_EDGE, SECRET_NOTADMIN, SECRET_OLDGOTRUE, SECRET_404TEXT,
         SENTRY_EDGE, "SentryEdge403x99", EDGE_TEXT]
passed = failed = 0
os.chdir(ROOT)

def run(mode, envname, env):
    out, summ = io.StringIO(), tempfile.NamedTemporaryFile("r+", delete=False)
    old = dict(os.environ)
    os.environ.clear(); os.environ.update({"PATH": old.get("PATH", ""), "ENV_NAME": envname,
                                           "GITHUB_STEP_SUMMARY": summ.name, **env})
    code = None
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            try: cc.main(["x", mode])
            except SystemExit as e: code = e.code
    finally:
        os.environ.clear(); os.environ.update(old)
    text = out.getvalue(); summary = pathlib.Path(summ.name).read_text(); os.unlink(summ.name)
    return code, text, summary

def case(cid, label, mode, envname, env, want, text, extra_secrets=(), absent=()):
    global passed, failed
    code, out, summary = run(mode, envname, env)
    shown = "\n".join(l for l in out.replace("\r", "\n").split("\n") if not l.startswith("::add-mask::")) + summary
    why = ""
    if (code == 0) != (want == "PASS"): why = f"expected {want}, got exit {code}"
    elif text not in out: why = f"missing text: {text}"
    elif any(a in out for a in absent): why = f"claims something unproven: {[a for a in absent if a in out]}"
    else:
        for s in list(FAKES) + list(extra_secrets):
            if len(s) >= 5 and s in shown: why = f"showed a secret or response text ({s[:4]}…)"; break
    if why: failed += 1; print(f"FAIL {cid} {label} — {why}"); print("     | " + out.replace("\n", "\n     | "))
    else: passed += 1; print(f"ok   {cid} {label}")
    return out

print("— Expo token")
case("E1", "valid token, project visible", "expo", "eas", {"EXPO_TOKEN": EXPO_GOOD}, "PASS", "Project visible to this token: @paulsaad/courtbook")
case("E2", "same in eas-live", "expo", "eas-live", {"EXPO_TOKEN": EXPO_GOOD}, "PASS", "does NOT prove build or update rights")
case("E3", "valid token, project not visible", "expo", "eas", {"EXPO_TOKEN": EXPO_OTHER}, "FAIL", "cannot see the project")
case("E4", "revoked token", "expo", "eas", {"EXPO_TOKEN": EXPO_BAD}, "FAIL", "Expo refused the token (HTTP 401)")
case("E5", "GraphQL error carrying the token", "expo", "eas", {"EXPO_TOKEN": EXPO_ERR}, "FAIL", "did not accept the token")
seen.clear()
case("E6", "redirect is not followed", "expo", "eas", {"EXPO_TOKEN": EXPO_REDIR}, "FAIL", "HTTP 302")
if "/stolen" in seen: failed += 1; print("FAIL E6b the redirect target was requested")
else: passed += 1; print("ok   E6b the token was not sent to the redirect target")
for cid, tok in (("E7", "abc\nNewlineFrag881xxxxxxxxxxxx"), ("E8", "abcdefghij\rCrFrag992xxxxxxxx"), ("E9", "has space 12345678901234567")):
    seen.clear()
    o = case(cid, "malformed token refused before any mask or request", "expo", "eas", {"EXPO_TOKEN": tok}, "FAIL", "not of the expected form")
    if "::add-mask::" in o or seen: failed += 1; print(f"FAIL {cid}b a mask or request happened")
    else: passed += 1; print(f"ok   {cid}b no mask command, no request")
case("E10", "empty", "expo", "eas", {"EXPO_TOKEN": ""}, "FAIL", "is empty")
case("E11", "wrong environment", "expo", "staging-db", {"EXPO_TOKEN": EXPO_GOOD}, "FAIL", "runs only in environment")

print("— Sentry token")
case("S1", "org token for courtbook, release list readable", "sentry", "eas", {"SENTRY_AUTH_TOKEN": SENTRY_GOOD}, "PASS", "matches mobile/app.json): courtbook")
case("S2", "valid but no access to the project", "sentry", "eas", {"SENTRY_AUTH_TOKEN": SENTRY_NOSCOPE}, "FAIL", "not allowed to read")
case("S3", "revoked", "sentry", "eas", {"SENTRY_AUTH_TOKEN": SENTRY_REVOKED}, "FAIL", "Sentry refused the token")
seen.clear()
case("S4", "token of another organization (no request made)", "sentry", "eas", {"SENTRY_AUTH_TOKEN": SENTRY_OTHERORG}, "FAIL", "belongs to organization 'someoneelse'")
if seen: failed += 1; print("FAIL S4b a request was made")
else: passed += 1; print("ok   S4b no request made")
case("S5", "token naming a non-Sentry server", "sentry", "eas", {"SENTRY_AUTH_TOKEN": SENTRY_EVILHOST}, "FAIL", "not sentry.io")
case("S6", "a personal token, not an org token", "sentry", "eas", {"SENTRY_AUTH_TOKEN": "sntryu_abcdef0123456789abcdef0123456789"}, "FAIL", "not an organization token", ["sntryu_abcdef0123456789"])
case("S7", "line break inside", "sentry", "eas", {"SENTRY_AUTH_TOKEN": SENTRY_GOOD[:30] + "\n" + "NewlineFrag881"}, "FAIL", "not an organization token")
case("S8", "only in eas, not eas-live", "sentry", "eas-live", {"SENTRY_AUTH_TOKEN": SENTRY_GOOD}, "FAIL", "runs only in environment")
case("S9", "garbled payload", "sentry", "eas", {"SENTRY_AUTH_TOKEN": "sntrys_NotBase64Json!!!!!!!!!!_S3cretPassw0rd"}, "FAIL", "not an organization token")

print("— Supabase server key")
case("K1", "legacy service_role key", "service-key", "staging-db", {"SERVICE_KEY": SERVICE_GOOD}, "PASS", "accepted it as the staging server key")
case("K2", "new secret key", "service-key", "staging-db", {"SERVICE_KEY": SECRET_GOOD}, "PASS", "secret key (sb_secret_)")
seen.clear()
case("K3", "anon key (refused offline)", "service-key", "staging-db", {"SERVICE_KEY": SERVICE_ANON}, "FAIL", "not the service_role key")
case("K4", "live key (refused offline)", "service-key", "staging-db", {"SERVICE_KEY": SERVICE_LIVE}, "FAIL", "LIVE")
if seen: failed += 1; print("FAIL K4b a request was made for an offline refusal")
else: passed += 1; print("ok   K4b anon and live keys refused without any request")
case("K5", "forged/invalid key (server says 401)", "service-key", "staging-db", {"SERVICE_KEY": SERVICE_FORGED}, "FAIL", "Supabase refused the key")
case("K6", "unexpected 200 with data", "service-key", "staging-db", {"SERVICE_KEY": SECRET_ODD}, "FAIL", "Unexpected answer from Supabase (HTTP 200)")
case("K7", "publishable key", "service-key", "staging-db", {"SERVICE_KEY": "sb_publishable_abcdef1234567890"}, "FAIL", "publishable", ["sb_publishable_abcdef"])
case("K8", "line break inside", "service-key", "staging-db", {"SERVICE_KEY": SERVICE_GOOD + "\nNewlineFrag881"}, "FAIL", "control character")
case("K9", "garbage", "service-key", "staging-db", {"SERVICE_KEY": "S3cretPassw0rd"}, "FAIL", "not of a known Supabase key form")

print("— app.json is read, not assumed")
real = cc.APP_JSON
with tempfile.TemporaryDirectory() as d:
    p = pathlib.Path(d) / "app.json"; p.write_text(json.dumps({"expo": {"owner": "paulsaad", "slug": "courtbook", "extra": {"eas": {"projectId": "x"}}, "plugins": []}}))
    cc.APP_JSON = p
    case("A1", "no Sentry plugin in app.json", "sentry", "eas", {"SENTRY_AUTH_TOKEN": SENTRY_GOOD}, "FAIL", "does not name")
cc.APP_JSON = real

print("— tester password (read-only, compared on this machine)")
if not (ROOT / ".github/scripts/db-url-check.py").is_file():
    case("T0", "branch without db-url-check.py: tester check refuses", "tester-password", "staging-db",
         {"TESTER_PASSWORD": TESTER_PW, "DB_URL": "postgresql://x"}, "FAIL", "not on this branch")
    print("— rest skipped: this branch has no db-url-check.py (the staging-db check runs from staging-step1-checks)")
elif subprocess.run(["psql", "-d", "postgres", "-Atc", "select 1"], capture_output=True).returncode != 0:
    print("— skipped: no local PostgreSQL for this user (run with sudo -u postgres)")
else:
    lib = ctypes.CDLL(ctypes.util.find_library("crypt") or "libcrypt.so.1")
    lib.crypt.restype = ctypes.c_char_p; lib.crypt.argtypes = [ctypes.c_char_p, ctypes.c_char_p]
    lib.crypt_gensalt.restype = ctypes.c_char_p; lib.crypt_gensalt.argtypes = [ctypes.c_char_p, ctypes.c_ulong, ctypes.c_char_p, ctypes.c_int]
    HASH = lib.crypt(TESTER_PW.encode(), lib.crypt_gensalt(b"$2a$", 10, None, 0)).decode()
    FAKES.append(HASH); FAKES.append(HASH[7:29])
    U, DBPW = f"postgres.{REF}", "DbPassw0rd-Local77"
    def sql(db, q): subprocess.run(["psql", "-q", "-d", db, "-v", "ON_ERROR_STOP=1", "-c", q], check=True, capture_output=True)
    for db in ("cc_tester", "cc_nouser", "cc_oddhash"):
        sql("postgres", f"drop database if exists {db}")
    sql("postgres", f'drop role if exists "{U}"'); sql("postgres", f"""create role "{U}" login password '{DBPW}'""")
    for db, rows in (("cc_tester", [(cc.TESTER_EMAIL, HASH), ("other@x.test", HASH)]), ("cc_nouser", []),
                     ("cc_oddhash", [(cc.TESTER_EMAIL, "plain-not-a-hash")])):
        sql("postgres", f"create database {db}")
        sql(db, f'create schema auth; create table auth.users (email text, encrypted_password text); grant usage on schema auth to "{U}"; grant select on auth.users to "{U}"')
        for e, h in rows: sql(db, f"insert into auth.users values ('{e}', '{h}')")
    tmp = tempfile.mkdtemp()
    def wrapper(db):
        w = pathlib.Path(tmp) / f"psql-{db}"
        w.write_text(f'#!/bin/sh\necho "$*" > {tmp}/args; env | grep -cE "^(DB_URL|TESTER_PASSWORD)=" > {tmp}/childenv\n'
                     f'PGHOST=127.0.0.1 PGPORT=5432 PGDATABASE={db} PGSSLMODE=prefer exec psql "$@"\n'); w.chmod(0o755)
        return str(w)
    HOST = "aws-0-eu-central-1.pooler.supabase.com"
    GOODURL = f"postgresql://postgres.{REF}:{DBPW}@{HOST}:5432/postgres"
    T = lambda pw, url, db: {"TESTER_PASSWORD": pw, "DB_URL": url, "PSQL": wrapper(db)}
    case("T1", "password matches the account's current one", "tester-password", "staging-db", T(TESTER_PW, GOODURL, "cc_tester"), "PASS", "matches the account's current password")
    args = pathlib.Path(tmp, "args").read_text(); childenv = pathlib.Path(tmp, "childenv").read_text().strip()
    if TESTER_PW in args or DBPW in args or childenv != "0": failed += 1; print("FAIL T1b secrets reached psql's command line or environment")
    else: passed += 1; print("ok   T1b neither password on psql's command line; DB_URL and TESTER_PASSWORD not passed to psql")
    case("T2", "password differs", "tester-password", "staging-db", T("TesterWrongPw-1234", GOODURL, "cc_tester"), "FAIL", "does not match")
    case("T3", "account missing", "tester-password", "staging-db", T(TESTER_PW, GOODURL, "cc_nouser"), "FAIL", "does not exist on staging")
    case("T4", "stored value not a bcrypt hash", "tester-password", "staging-db", T(TESTER_PW, GOODURL, "cc_oddhash"), "FAIL", "not in the expected form", ["plain-not-a-hash"])
    case("T5", "database password wrong", "tester-password", "staging-db", T(TESTER_PW, GOODURL.replace(DBPW, "WrongDbPw-99999"), "cc_tester"), "FAIL", "refused STAGING_DB_URL's password", ["WrongDbPw-99999"])
    case("T6", "malformed DB_URL (':' missing)", "tester-password", "staging-db", T(TESTER_PW, f"postgresql://postgres.{REF}@S3cretPassw0rd@{HOST}:5432/postgres", "cc_tester"), "FAIL", "STAGING_DB_URL: The user name is not")
    case("T7", "line break in the tester password", "tester-password", "staging-db", T("abcdefghijkl\nNewlineFrag881", GOODURL, "cc_tester"), "FAIL", "control character")
    case("T8", "too short", "tester-password", "staging-db", T("short", GOODURL, "cc_tester"), "FAIL", "shorter than 12")
    noisy = pathlib.Path(tmp) / "psql-noisy"
    noisy.write_text('#!/bin/sh\necho "ERROR: odd failure with $PGPASSWORD and S3cretPassw0rd" >&2\nexit 3\n'); noisy.chmod(0o755)
    case("T10", "an unknown psql error is withheld", "tester-password", "staging-db", {"TESTER_PASSWORD": TESTER_PW, "DB_URL": GOODURL, "PSQL": str(noisy)}, "FAIL", "its message is not shown")
    real_file = cc.__file__
    cc.__file__ = str(pathlib.Path(tmp) / "credential-check.py")     # a branch without db-url-check.py
    case("T11", "db-url-check.py missing on the branch", "tester-password", "staging-db", T(TESTER_PW, GOODURL, "cc_tester"), "FAIL", "not on this branch")
    cc.__file__ = real_file
    n = subprocess.run(["psql", "-At", "-d", "cc_tester", "-c", "select count(*) from auth.users"], capture_output=True, text=True).stdout.strip()
    if n == "2": passed += 1; print("ok   T9 scratch data unchanged after all runs")
    else: failed += 1; print(f"FAIL T9 rows changed: {n}")
    for db in ("cc_tester", "cc_nouser", "cc_oddhash"): sql("postgres", f"drop database {db}")
    sql("postgres", f'drop role "{U}"')

print("— HTTP 403 diagnosis and User-Agent")
UNPROVEN = ("refused the token", "Cloudflare", "invalid", "not the server key", "is not allowed")
ua_seen.clear()
case("U1", "every request names CourtBook's check", "expo", "eas", {"EXPO_TOKEN": EXPO_GOOD}, "PASS", "Project visible")
case("U1s", "(Sentry request)", "sentry", "eas", {"SENTRY_AUTH_TOKEN": SENTRY_GOOD}, "PASS", "PASS")
case("U1k", "(Supabase request)", "service-key", "staging-db", {"SERVICE_KEY": SECRET_GOOD}, "PASS", "PASS")
if ua_seen and all(u == cc.USER_AGENT for u in ua_seen) and len(ua_seen) == 3:
    passed += 1; print(f"ok   U1b all three requests sent User-Agent {cc.USER_AGENT}")
else: failed += 1; print(f"FAIL U1b User-Agents seen: {ua_seen}")
saved = cc.USER_AGENT; cc.USER_AGENT = "Python-urllib/3.12"
code, out, _ = run("expo", "eas", {"EXPO_TOKEN": EXPO_GOOD})
cc.USER_AGENT = saved
if code == 1 and "without an error response from Expo" in out: passed += 1; print("ok   U2 the stand-in refuses Python's default User-Agent (models the edge rule)")
else: failed += 1; print("FAIL U2 stand-in edge model"); print(out)
case("U3", "Expo: 403 without Expo's own answer", "expo", "eas", {"EXPO_TOKEN": EXPO_EDGE}, "FAIL", "does not show whether the credential is valid", absent=UNPROVEN)
case("U4", "Expo: GraphQL UNAUTHORIZED_ERROR", "expo", "eas", {"EXPO_TOKEN": EXPO_UNAUTH}, "FAIL", "Expo did not accept the token (error code UNAUTHORIZED_ERROR)")
case("U5", "Expo: 403 with Expo's own error code", "expo", "eas", {"EXPO_TOKEN": EXPO_403CODE}, "FAIL", "HTTP 403 with error code FORBIDDEN_ERROR", absent=("Cloudflare",))
case("U6", "Sentry: 403 without Sentry's own answer", "sentry", "eas", {"SENTRY_AUTH_TOKEN": SENTRY_EDGE}, "FAIL", "without an error response from Sentry", absent=UNPROVEN)
case("U7", "Supabase: 403 without Supabase's own answer", "service-key", "staging-db", {"SERVICE_KEY": SECRET_EDGE}, "FAIL", "without an error response from Supabase", absent=UNPROVEN)
case("U8", "Supabase: 403 not_admin (its own answer)", "service-key", "staging-db", {"SERVICE_KEY": SECRET_NOTADMIN}, "FAIL", "not the server key")
case("U9", "Supabase: older 'User not found' answer", "service-key", "staging-db", {"SERVICE_KEY": SECRET_OLDGOTRUE}, "PASS", "accepted it as the staging server key")
case("U10", "Supabase: a non-JSON 404 is not a PASS", "service-key", "staging-db", {"SERVICE_KEY": SECRET_404TEXT}, "FAIL", "Unexpected answer from Supabase (HTTP 404)")

print("— modes")
case("M1", "unknown check", "nope", "eas", {}, "FAIL", "unknown check")
srv.shutdown()
print(f"{passed} passed, {failed} failed")
sys.exit(0 if failed == 0 else 1)
