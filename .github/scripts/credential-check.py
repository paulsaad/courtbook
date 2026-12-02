#!/usr/bin/env python3
"""Read-only checks of credentials stored in GitHub ENVIRONMENTS (G1/G2). One credential per step:

  python3 -I .github/scripts/credential-check.py expo            EXPO_TOKEN, ENV_NAME=eas|eas-live
  python3 -I .github/scripts/credential-check.py sentry          SENTRY_AUTH_TOKEN, ENV_NAME=eas
  python3 -I .github/scripts/credential-check.py service-key     SERVICE_KEY, ENV_NAME=staging-db
  python3 -I .github/scripts/credential-check.py tester-password TESTER_PASSWORD + DB_URL, ENV_NAME=staging-db

Rules (as in db-url-check.py, reviews R1 and R1-b):
- every message is a fixed text: nothing read from a credential, a response body or an error is printed;
- a value with a control character, or not of the expected form, is refused before any mask command;
- only after that is the value masked, and only then is one read-only request made (no retry);
- printed: PASS/FAIL, the account/organization/project names the check compares, HTTP status codes.
What each check proves, and what it does not, is stated in its PASS line.
"""
import base64, ctypes, ctypes.util, hmac, importlib.util, json, os, pathlib, re, subprocess, sys
import urllib.error, urllib.request

STAGING_REF = "pwznauyioqykdwodwpvx"
LIVE_REF = "lgujfbwunokobjxlvpuf"
EXPO_GRAPHQL = "https://api.expo.dev/graphql"
SUPABASE_BASE = f"https://{STAGING_REF}.supabase.co"
SENTRY_HOST = re.compile(r"^https://(?:[a-z]{2}\.)?sentry\.io$")   # sentry.io, us.sentry.io, de.sentry.io
TESTER_EMAIL = "paul.tester@courtbook.test"
NO_SUCH_USER = "00000000-0000-0000-0000-000000000000"
APP_JSON = pathlib.Path("mobile/app.json")
# Sent with every request: names this tool truthfully instead of the library default (Python-urllib/3.x).
USER_AGENT = "courtbook-credential-check/1.0 (+https://github.com/paulsaad/courtbook)"
MODES = {"expo": {"eas", "eas-live"}, "sentry": {"eas"}, "service-key": {"staging-db"},
         "tester-password": {"staging-db"}}


class Refused(Exception):
    """A refusal or failure. Its message is always a fixed text."""


def has_control(s):
    return any(ord(c) < 32 or ord(c) == 127 for c in s)


def mask(value):
    print(f"::add-mask::{value}")


def b64json(part):
    """Decode a base64 / base64url JSON segment; None if it is not one."""
    try:
        pad = "=" * (-len(part) % 4)
        return json.loads(base64.urlsafe_b64decode(part.replace("+", "-").replace("/", "_") + pad))
    except Exception:
        return None


def http(method, url, headers, body=None, timeout=20):
    """One request, no retry, no redirects. Returns (status, parsed JSON or None, whether the body was JSON).
    Never raises with data."""
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None
    opener = urllib.request.build_opener(NoRedirect)
    req = urllib.request.Request(url, data=body, headers={"user-agent": USER_AGENT, **headers}, method=method)
    try:
        with opener.open(req, timeout=timeout) as r:
            status, raw = r.status, r.read(65536)
    except urllib.error.HTTPError as e:
        status = e.code
        try:
            raw = e.read(65536)
        except Exception:
            raw = b""
    except Exception:
        raise Refused("Could not reach the service (network). One attempt only; nothing was changed.") from None
    try:
        return status, (json.loads(raw.decode("utf-8")) if raw else None), bool(raw)
    except Exception:
        return status, None, False


def forbidden(service):
    """A 403 that carries no error response from the service itself: say only what is known."""
    return Refused(f"{service} answered HTTP 403 (forbidden) without an error response from {service}. This alone "
                   "does not show whether the credential is valid: the refusal may come from the service or from the "
                   "network in front of it.")


def expo_error_code(data):
    """The first GraphQL error code (a fixed enum such as UNAUTHORIZED_ERROR); never the message."""
    errors = data.get("errors") if isinstance(data, dict) else None
    for e in errors if isinstance(errors, list) else []:
        ext = e.get("extensions") if isinstance(e, dict) else None
        code = (ext.get("errorCode") or ext.get("code")) if isinstance(ext, dict) else None
        if isinstance(code, str) and re.fullmatch(r"[A-Z][A-Z0-9_]{1,40}", code):
            return code
    return None


def app_config():
    """What the repository says the credentials must reach (mobile/app.json), read, not assumed."""
    try:
        expo = json.loads(APP_JSON.read_text())["expo"]
        sentry = next(p[1] for p in expo.get("plugins", [])
                      if isinstance(p, list) and p and p[0] == "@sentry/react-native/expo")
        cfg = {"owner": expo["owner"], "slug": expo["slug"], "project_id": expo["extra"]["eas"]["projectId"],
               "sentry_org": sentry["organization"], "sentry_project": sentry["project"]}
    except Exception:
        raise Refused("mobile/app.json does not name the Expo project and the Sentry organization/project.") from None
    for v in cfg.values():
        if not re.fullmatch(r"[A-Za-z0-9._-]{1,64}", str(v)):
            raise Refused("mobile/app.json has an unexpected Expo or Sentry name.")
    return cfg


# ---------------------------------------------------------------- Expo
def check_expo(token, cfg, url=None):
    url = url or EXPO_GRAPHQL
    if not token:
        raise Refused("EXPO_TOKEN is empty in this job (the environment has no such secret).")
    if has_control(token) or not re.fullmatch(r"[A-Za-z0-9_-]{20,200}", token):
        raise Refused("EXPO_TOKEN is not of the expected form (letters, digits, '-' or '_'; no spaces or line breaks).")
    mask(token)
    query = ("query CourtBookCredentialCheck($appId: String!) { meActor { __typename "
             "... on UserActor { username } ... on Robot { firstName } } "
             "app { byId(appId: $appId) { fullName } } }")
    body = json.dumps({"query": query, "variables": {"appId": cfg["project_id"]}}).encode()
    status, data, is_json = http("POST", url, {"authorization": f"Bearer {token}", "content-type": "application/json"}, body)
    code = expo_error_code(data) if is_json else None
    if status == 401:
        raise Refused("Expo refused the token (HTTP 401).")
    if status == 403:
        if code:
            raise Refused(f"Expo answered HTTP 403 with error code {code}.")
        raise forbidden("Expo")
    if status != 200 or not isinstance(data, dict):
        raise Refused(f"Unexpected answer from Expo (HTTP {status}).")
    actor = (data.get("data") or {}).get("meActor")
    if not actor:
        raise Refused(f"Expo did not accept the token (error code {code})." if code else
                      "Expo did not accept the token (no account for it).")
    app = ((data.get("data") or {}).get("app") or {}).get("byId") or {}
    want = f"@{cfg['owner']}/{cfg['slug']}"
    if app.get("fullName") != want:
        raise Refused(f"The token is valid but cannot see the project {want} ({cfg['project_id']}).")
    kind = actor.get("__typename")
    name = actor.get("username") or actor.get("firstName") or "?"
    name = name if re.fullmatch(r"[A-Za-z0-9._ -]{1,64}", str(name)) else "(name not shown)"
    return [f"Expo account: {kind} {name}", f"Project visible to this token: {want}",
            "PASS: the token is valid and can read the project. This does NOT prove build or update rights "
            "(checked separately, by a controlled staging build/update, before any old token is revoked)."]


# ---------------------------------------------------------------- Sentry
def sentry_token_parts(token, host_ok=None):
    host_ok = host_ok or SENTRY_HOST.match
    """An org token is sntrys_<base64 JSON payload>_<secret>; the payload names the org and its region."""
    if not token:
        raise Refused("SENTRY_AUTH_TOKEN is empty in this job (the environment has no such secret).")
    if has_control(token) or not re.fullmatch(r"sntrys_[A-Za-z0-9+/=_-]{20,600}", token):
        raise Refused("SENTRY_AUTH_TOKEN is not an organization token (expected sntrys_…; no spaces or line breaks).")
    body = token[len("sntrys_"):]
    payload_part, sep, secret = body.rpartition("_")
    payload = b64json(payload_part) if sep else None
    if not isinstance(payload, dict) or not secret:
        raise Refused("SENTRY_AUTH_TOKEN's organization part cannot be read (not an organization token).")
    org = payload.get("org")
    region = (payload.get("region_url") or payload.get("url") or "").rstrip("/")
    if not isinstance(org, str) or not re.fullmatch(r"[a-z0-9_-]{1,64}", org):
        raise Refused("SENTRY_AUTH_TOKEN does not name an organization.")
    if not host_ok(region):
        raise Refused("SENTRY_AUTH_TOKEN names a server that is not sentry.io.")
    return org, region


def check_sentry(token, cfg, host_ok=None):
    host_ok = host_ok or SENTRY_HOST.match
    org, region = sentry_token_parts(token, host_ok)
    mask(token)
    if org != cfg["sentry_org"]:
        raise Refused(f"The token belongs to organization '{org}', but mobile/app.json uploads to "
                      f"'{cfg['sentry_org']}'.")
    # "List a Project's Releases" (GET): documented as allowed for org:ci tokens. Read only.
    url = f"{region}/api/0/projects/{org}/{cfg['sentry_project']}/releases/?per_page=1"
    status, _, is_json = http("GET", url, {"authorization": f"Bearer {token}"})
    if status == 200:
        return [f"Sentry organization (from the token, matches mobile/app.json): {org}",
                f"Sentry server: {region}  Project: {cfg['sentry_project']}",
                "PASS: the token is accepted for this organization and project (read-only release list). "
                "Upload itself is proven by the next staging build."]
    if status == 403 and not is_json:
        raise forbidden("Sentry")
    reason = {401: "Sentry refused the token (revoked or wrong).",
              403: "Sentry answered HTTP 403: this token is not allowed to read this project's releases.",
              404: "Sentry does not know this organization/project for this token."}.get(status)
    raise Refused(reason or f"Unexpected answer from Sentry (HTTP {status}).")


# ---------------------------------------------------------------- Supabase server key
def service_key_kind(key):
    if not key:
        raise Refused("STAGING_SERVICE_ROLE_KEY is empty in this job (the environment has no such secret).")
    if has_control(key):
        raise Refused("STAGING_SERVICE_ROLE_KEY contains a control character (such as a line break).")
    if LIVE_REF in key:
        raise Refused("STAGING_SERVICE_ROLE_KEY mentions the LIVE project. Nothing was sent.")
    if re.fullmatch(r"sb_secret_[A-Za-z0-9_-]{10,200}", key):
        return "secret key (sb_secret_)"
    if re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]{10,200}", key):
        raise Refused("STAGING_SERVICE_ROLE_KEY is a publishable (public) key, not the server key.")
    if re.fullmatch(r"eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", key):
        claims = b64json(key.split(".")[1])
        if not isinstance(claims, dict):
            raise Refused("STAGING_SERVICE_ROLE_KEY looks like a legacy key but cannot be read.")
        if claims.get("ref") == LIVE_REF:
            raise Refused("STAGING_SERVICE_ROLE_KEY is the LIVE project's key. Nothing was sent.")
        if claims.get("ref") != STAGING_REF:
            raise Refused(f"STAGING_SERVICE_ROLE_KEY is not for the staging project {STAGING_REF}.")
        if claims.get("role") != "service_role":
            raise Refused("STAGING_SERVICE_ROLE_KEY is not the service_role key (it is the anon or another key).")
        return "legacy service_role key (staging)"
    raise Refused("STAGING_SERVICE_ROLE_KEY is not of a known Supabase key form.")


def check_service_key(key, base=None):
    base = base or SUPABASE_BASE
    kind = service_key_kind(key)
    mask(key)
    headers = {"apikey": key}
    if key.startswith("eyJ"):
        headers["authorization"] = f"Bearer {key}"
    # Asks for a user that cannot exist. Only the server key gets past the admin check to "not found";
    # no user data is returned and nothing changes.
    status, data, is_json = http("GET", f"{base}/auth/v1/admin/users/{NO_SUCH_USER}", headers)
    code = (data or {}).get("error_code") if isinstance(data, dict) else None
    msg = (data or {}).get("msg") if isinstance(data, dict) else None
    # PASS needs Supabase's own "user not found" answer (JSON): an empty or non-JSON 404 is not evidence.
    if status == 404 and is_json and (code == "user_not_found" or (code is None and msg == "User not found")):
        return [f"Key kind: {kind}",
                "PASS: Supabase accepted it as the staging server key (admin request, answer 'not found'; no data returned)."]
    if status == 403:
        if is_json and code == "not_admin":
            raise Refused("Supabase accepted the key but it is not the server key (admin access refused).")
        if not is_json:
            raise forbidden("Supabase")
        raise Refused("Supabase answered HTTP 403 (forbidden) for the admin request.")
    reason = {401: "Supabase refused the key (invalid or not this project's)."}.get(status)
    raise Refused(reason or f"Unexpected answer from Supabase (HTTP {status}).")


# ---------------------------------------------------------------- tester password
def _libcrypt():
    lib = ctypes.CDLL(ctypes.util.find_library("crypt") or "libcrypt.so.1")
    lib.crypt.restype = ctypes.c_char_p
    lib.crypt.argtypes = [ctypes.c_char_p, ctypes.c_char_p]
    return lib


def bcrypt_matches(password, stored):
    """Compares on this machine with the system's crypt library (bcrypt); nothing is sent anywhere."""
    out = _libcrypt().crypt(password.encode("utf-8"), stored.encode("ascii"))
    return bool(out) and not out.startswith(b"*") and hmac.compare_digest(out, stored.encode("ascii"))


def check_tester_password(password, db_url, psql="psql"):
    if not password:
        raise Refused("STAGING_TESTER_PASSWORD is empty in this job (the environment has no such secret).")
    if has_control(password):
        raise Refused("STAGING_TESTER_PASSWORD contains a control character (such as a line break).")
    if len(password) < 12:
        raise Refused("STAGING_TESTER_PASSWORD is shorter than 12 characters (the tester action refuses it).")
    mask(password)
    try:
        parts = load_db_url_check().validate(db_url)    # same rules and fixed texts as db-url-check (R1, R1-b)
    except Refused:
        raise
    except Exception as e:
        if type(e).__name__ == "Refused":               # db-url-check's refusals are fixed texts
            raise Refused(f"STAGING_DB_URL: {e}") from None
        raise Refused("STAGING_DB_URL could not be checked.") from None
    for secret in {parts["password"], parts["raw_password"]}:
        mask(secret)
    env = {k: v for k, v in os.environ.items()
           if k not in ("DB_URL", "STAGING_DB_URL", "TESTER_PASSWORD", "STAGING_TESTER_PASSWORD")}
    env.update(PGHOST=parts["host"], PGPORT=str(parts["port"]), PGUSER=parts["user"], PGPASSWORD=parts["password"],
               PGDATABASE=parts["database"], PGSSLMODE=parts.get("sslmode", "require"), PGCONNECT_TIMEOUT="15",
               PGAPPNAME="courtbook-credential-check",
               PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=10000")
    env.pop("PGPASSFILE", None)
    sql = ("begin transaction read only;\n"
           f"select count(*) || '|' || coalesce(max(encrypted_password), '') from auth.users where email = '{TESTER_EMAIL}';\n"
           "rollback;\n")
    try:
        r = subprocess.run([psql, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-f", "-"],
                           input=sql, env=env, capture_output=True, text=True, timeout=60)
    except Exception:
        raise Refused("The database check could not run. Nothing was changed.") from None
    if r.returncode != 0:
        refused = "password authentication failed" in r.stderr.lower()
        raise Refused("The database refused STAGING_DB_URL's password." if refused else
                      f"The database query failed (exit {r.returncode}); its message is not shown.")
    rows = [l for l in r.stdout.splitlines() if "|" in l]
    count, _, stored = rows[0].partition("|") if rows else ("?", "", "")
    del rows
    if count == "0":
        raise Refused(f"The account {TESTER_EMAIL} does not exist on staging (the tester action creates it).")
    if count != "1" or not re.fullmatch(r"\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}", stored):
        raise Refused("The tester account's stored password is not in the expected form (not compared).")
    ok = bcrypt_matches(password, stored)
    stored = None
    if not ok:
        raise Refused(f"STAGING_TESTER_PASSWORD does not match the current password of {TESTER_EMAIL}. "
                      "(Not an error by itself: the tester action would set the account to this value.)")
    return [f"Account: {TESTER_EMAIL}",
            "PASS: STAGING_TESTER_PASSWORD matches the account's current password (compared on the runner; "
            "the password and the stored hash were not sent or shown)."]


def load_db_url_check():
    path = pathlib.Path(__file__).with_name("db-url-check.py")
    if not path.is_file():
        raise Refused("db-url-check.py is not on this branch: run the staging-db check from staging-step1-checks.")
    spec = importlib.util.spec_from_file_location("db_url_check", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


# ---------------------------------------------------------------- main
def main(argv):
    mode = argv[1] if len(argv) > 1 else ""
    env_name = os.environ.get("ENV_NAME", "")
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    shown_env = env_name if env_name in {"eas", "eas-live", "staging-db"} else "(not an allowed name)"
    titles = {"expo": "Expo token", "sentry": "Sentry token", "service-key": "Supabase server key",
              "tester-password": "Tester password"}
    lines = [f"Environment: {shown_env}  Check: {titles.get(mode, '(unknown)')}"]

    def finish(ok, more):
        lines.extend(more)
        print("\n".join(lines))
        if summary:
            with open(summary, "a") as f:
                f.write(f"### Credential check: {titles.get(mode, '?')} in `{shown_env}` — {'PASS' if ok else 'FAIL'}\n")
                f.write("".join(f"- {l}\n" for l in lines))
        sys.exit(0 if ok else 1)

    if mode not in MODES:
        finish(False, ["FAIL: unknown check."])
    if env_name not in MODES[mode]:
        finish(False, [f"FAIL: this check runs only in environment(s) {sorted(MODES[mode])}."])
    try:
        if mode == "expo":
            out = check_expo(os.environ.get("EXPO_TOKEN", ""), app_config())
        elif mode == "sentry":
            out = check_sentry(os.environ.get("SENTRY_AUTH_TOKEN", ""), app_config())
        elif mode == "service-key":
            out = check_service_key(os.environ.get("SERVICE_KEY", ""))
        else:
            out = check_tester_password(os.environ.get("TESTER_PASSWORD", ""), os.environ.get("DB_URL", ""),
                                        os.environ.get("PSQL", "psql"))
    except Refused as e:
        finish(False, [f"FAIL: {e} Nothing was changed."])
    except Exception:
        finish(False, ["FAIL: unexpected error in the check (details withheld). Nothing was changed."])
    finish(True, out)


if __name__ == "__main__":
    try:
        main(sys.argv)
    except SystemExit:
        raise
    except BaseException:
        print("FAIL: unexpected error in the check (details withheld). Nothing was changed.")
        sys.exit(1)
