#!/usr/bin/env python3
"""The push sender's database credential (SUPABASE_PUSH_SENDER_JWT): make it, and check it, without ever showing a secret.

The website's push sender talks to the database as the role push_sender (0124), never as the service role
(src/lib/push/client.ts). PostgREST switches to that role when the request carries a JWT whose "role" claim is
push_sender, signed with a key the project trusts. This tool makes such a token with the project's JWT secret (HS256),
shaped like the project's own legacy anon key (iss "supabase", ref, role, iat, exp), and checks it.

  python3 sender-credential.py make  [--days 365]
      asks (hidden) for the staging project's JWT secret: Supabase → staging project → Project Settings → JWT Keys
      → "Legacy JWT Secret" → Reveal → copy. Prints ONLY the token, for Vercel (SUPABASE_PUSH_SENDER_JWT, Sensitive).
  python3 sender-credential.py check
      asks (hidden) for the token and for the project's anon (or publishable) key, then calls the staging API:
        C1 push_health() answers                 → the token is valid and runs the sender's functions
        C2 a table read (profiles) is refused     → it is not the service role
        C3 a player function (my_lessons) refused → it is not a signed-in player either
      Prints OK/FAIL per check and the HTTP status only; never a token, key or payload.

Nothing is stored on disk. The project ref is fixed to staging (pwznauyioqykdwodwpvx); --ref changes it only on purpose.
Standard library only (Cloud Shell, any Mac or Linux with Python 3). Tests: tools/push/test-sender-credential.sh.
"""
import argparse, base64, getpass, hashlib, hmac, json, sys, time, urllib.error, urllib.request

STAGING_REF = "pwznauyioqykdwodwpvx"


def b64url(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def make_token(secret: str, ref: str, now: int, days: int) -> str:
    if len(secret) < 32:
        raise ValueError("that does not look like the project's JWT secret (too short)")
    header = {"alg": "HS256", "typ": "JWT"}
    claims = {"iss": "supabase", "ref": ref, "role": "push_sender", "iat": now, "exp": now + days * 86400}
    signing_input = b64url(json.dumps(header, separators=(",", ":")).encode()) + "." + b64url(json.dumps(claims, separators=(",", ":")).encode())
    sig = hmac.new(secret.encode(), signing_input.encode(), hashlib.sha256).digest()
    return signing_input + "." + b64url(sig)


def claims_of(token: str) -> dict:
    part = token.split(".")[1]
    return json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))


def call(base: str, path: str, token: str, apikey: str, body: bytes | None) -> int:
    req = urllib.request.Request(base + path, data=body, method="POST" if body is not None else "GET",
                                 headers={"apikey": apikey, "Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            r.read()
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception:
        return 0


def check(base: str, token: str, apikey: str) -> int:
    try:
        c = claims_of(token)
    except Exception:
        print("FAIL C0 that is not a token (three dot-separated parts)"); return 1
    ok = True
    if c.get("role") != "push_sender":
        print(f"FAIL C0 the token's role is {c.get('role')!r}, not 'push_sender' — never use another key here"); return 1
    left = int(c.get("exp", 0)) - int(time.time())
    print(f"OK   C0 role push_sender; expires in {left // 86400} days")
    s1 = call(base, "/rest/v1/rpc/push_health", token, apikey, b"{}")
    print(("OK  " if s1 == 200 else "FAIL") + f" C1 push_health with the token: HTTP {s1}" + ("" if s1 == 200 else " (401: the project does not trust this signature: see the register §5.4)"))
    ok &= s1 == 200
    s2 = call(base, "/rest/v1/profiles?select=id&limit=1", token, apikey, None)
    print(("OK  " if s2 in (401, 403) else "FAIL") + f" C2 a table read is refused: HTTP {s2}")
    ok &= s2 in (401, 403)
    s3 = call(base, "/rest/v1/rpc/my_lessons", token, apikey, b"{}")
    print(("OK  " if s3 in (401, 403) else "FAIL") + f" C3 a player function is refused: HTTP {s3}")
    ok &= s3 in (401, 403)
    print("SENDER CREDENTIAL: " + ("PASS" if ok else "FAIL"))
    return 0 if ok else 1


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("what", choices=["make", "check"])
    ap.add_argument("--days", type=int, default=365)
    ap.add_argument("--ref", default=STAGING_REF)
    ap.add_argument("--base", help=argparse.SUPPRESS)   # tests only
    a = ap.parse_args(argv)
    if a.what == "make":
        secret = getpass.getpass("Staging JWT secret (hidden): ").strip()
        try:
            print(make_token(secret, a.ref, int(time.time()), a.days))
        except ValueError as e:
            print(f"refused: {e}", file=sys.stderr); return 2
        print("Paste this into Vercel as SUPABASE_PUSH_SENDER_JWT (Sensitive), then clear this window.", file=sys.stderr)
        return 0
    token = getpass.getpass("SUPABASE_PUSH_SENDER_JWT (hidden): ").strip()
    apikey = getpass.getpass("The project's anon or publishable key (hidden): ").strip()
    return check(a.base or f"https://{a.ref}.supabase.co", token, apikey)


if __name__ == "__main__":
    sys.exit(main())
