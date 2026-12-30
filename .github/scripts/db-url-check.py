#!/usr/bin/env python3
"""Read-only check of a staging database connection string held in a GitHub environment.

  DB_URL=<secret> ENV_NAME=staging-db|staging-backup python3 -I .github/scripts/db-url-check.py

What it proves, without printing the password or the string:
  1. the string has the form every staging workflow expects: Session pooler,
     postgresql://postgres.<staging ref>:<password>@aws-…pooler.supabase.com:5432/postgres
     (a live ref anywhere, the direct host, or the transaction pooler port is refused before connecting);
  2. the database accepts the password (one attempt, no retry: the pooler briefly blocks repeated failures);
  3. the session is read-only (every statement runs in a READ ONLY transaction that is rolled back);
  4. it is the staging database: the staging marker staging_meta.applied exists and its newest
     migration is reported.
Prints only: environment, project ref, host, port, database, user, read-only state, marker, newest
migration, and PASS / FAIL with a plain reason. Exit 0 on PASS, 1 on FAIL.
"""
import os, re, subprocess, sys
from urllib.parse import urlsplit, unquote, parse_qsl

STAGING_REF = "pwznauyioqykdwodwpvx"
LIVE_REF = "lgujfbwunokobjxlvpuf"
ENVIRONMENTS = {"staging-db", "staging-backup"}
POOLER_HOST = re.compile(r"^aws-[0-9]+-[a-z]{2}-[a-z]+-[0-9]+\.pooler\.supabase\.com$")
SQL = r"""
begin transaction read only;
select 'read_only|' || current_setting('transaction_read_only');
select 'user|' || current_user;
select 'database|' || current_database();
select (to_regclass('staging_meta.applied') is not null) as has_marker \gset
select 'marker|' || :'has_marker';
\if :has_marker
select 'newest|' || coalesce(max(left(name, 4)), '-') from staging_meta.applied;
\endif
rollback;
"""


EXPECTED = (f"Expected form: postgresql://postgres.{STAGING_REF}:<password>@aws-<n>-<region>.pooler.supabase.com"
            ":5432/postgres (Supabase → Connect → Session pooler).")


class Refused(Exception):
    """A refusal. Its message is a fixed text: it never repeats any part of the string (R1)."""


def validate(url):
    """Return the connection parts, or raise Refused. Refusal texts are fixed: they say what is expected and
    never echo a value read from the string, because in a malformed string any part (user, host, port,
    database) may contain the password, and GitHub masks only the whole secret."""
    if not url:
        raise Refused("STAGING_DB_URL is empty in this job (the environment has no such secret).")
    # R1-b: Python's URL parser silently drops a literal tab or line break, which would mask and send a
    # different password; any literal control character is refused before parsing.
    if any(ord(c) < 32 or ord(c) == 127 for c in url):
        raise Refused("The string contains a control character (such as a line break or tab). "
                      "Copy it again as one line.")
    if LIVE_REF in url:
        raise Refused(f"The string contains the LIVE project ref {LIVE_REF}. Nothing was tried.")
    if "YOUR-PASSWORD" in url:
        raise Refused("The password is still the placeholder [YOUR-PASSWORD] from Supabase's page.")
    try:
        u = urlsplit(url)
        port = u.port
    except ValueError:
        raise Refused("The string is not a valid postgresql:// address (check for stray spaces or characters).") from None
    if u.scheme not in ("postgresql", "postgres"):
        raise Refused("The string must start with postgresql://.")
    host = (u.hostname or "").lower()
    if host == f"db.{STAGING_REF}.supabase.co" or host.endswith(".supabase.co"):
        raise Refused("This is the Direct connection string. Use the Session pooler string "
                      "(GitHub's runners cannot reach the direct host).")
    if not POOLER_HOST.match(host):
        raise Refused("The host is not a Supabase Session pooler host (aws-<n>-<region>.pooler.supabase.com).")
    if port == 6543:
        raise Refused("Port 6543 is the Transaction pooler. Use the Session pooler string (port 5432).")
    if port != 5432:
        raise Refused("The port is not the Session pooler port 5432.")
    user = unquote(u.username or "")
    if user != f"postgres.{STAGING_REF}":
        raise Refused(f"The user name is not postgres.{STAGING_REF} (the staging project's pooler user), or the "
                      "':' between user name and password is missing.")
    if not u.password:
        raise Refused("The string has no password (expected postgres.<ref>:<password>@…).")
    # R1-b: a control character (for example an encoded line break, %0A or %0D) would split the
    # ::add-mask:: command, leaving the rest of the password unmasked. Refused before any mask or connection.
    if any(ord(c) < 32 or ord(c) == 127 for c in unquote(u.password)):
        raise Refused("The password contains a control character (such as an encoded line break %0A or %0D). "
                      "Copy the password again without line breaks.")
    if u.path != "/postgres":
        raise Refused("The database name is not postgres.")
    extra = [k for k, _ in parse_qsl(u.query, keep_blank_values=True) if k != "sslmode"]
    if extra or u.fragment:
        raise Refused("The string has extra parameters after the database name; use Supabase's string as shown.")
    return {"host": host, "port": port, "user": user, "password": unquote(u.password),
            "raw_password": u.password, "database": "postgres"}


def classify(stderr):
    s = stderr.lower()
    if "password authentication failed" in s:
        return "The database refused the password: the password in this environment's STAGING_DB_URL is wrong."
    if "tenant or user not found" in s:
        return "The pooler does not know this user/project (check the project ref in the string)."
    if "circuit" in s or "too many" in s or "max client" in s:
        return "The pooler is temporarily refusing connections (too many attempts). Wait 30 minutes before trying again."
    if "timeout" in s or "could not translate host" in s or "connection refused" in s or "network" in s:
        return "Could not reach the pooler host (network or host name)."
    if "ssl" in s:
        return "The encrypted connection could not be set up."
    return None


def connect(parts, psql="psql"):
    """One read-only session. The password travels in the child's environment only, never on a command line."""
    env = {k: v for k, v in os.environ.items() if k not in ("DB_URL", "STAGING_DB_URL")}
    env.update(PGHOST=parts["host"], PGPORT=str(parts["port"]), PGUSER=parts["user"],
               PGPASSWORD=parts["password"], PGDATABASE=parts["database"],
               PGSSLMODE=parts.get("sslmode", "require"), PGCONNECT_TIMEOUT="15",
               PGAPPNAME="courtbook-db-url-check",
               PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=10000")
    env.pop("PGPASSFILE", None)
    r = subprocess.run([psql, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-f", "-"],
                       input=SQL, env=env, capture_output=True, text=True, timeout=60)
    return r.returncode, r.stdout, r.stderr


def main():
    env_name = os.environ.get("ENV_NAME", "")
    url = os.environ.get("DB_URL", "")
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    lines = [f"Environment: {env_name if env_name in ENVIRONMENTS else '(not one of the allowed names)'}"]

    def finish(ok, reason):
        lines.append(("PASS: " if ok else "FAIL: ") + reason)
        print("\n".join(lines))
        if summary:
            with open(summary, "a") as f:
                shown = env_name if env_name in ENVIRONMENTS else "?"
                f.write(f"### Database secret check: `{shown}` — {'PASS' if ok else 'FAIL'}\n")
                f.write("".join(f"- {l}\n" for l in lines))
        sys.exit(0 if ok else 1)

    if env_name not in ENVIRONMENTS:
        finish(False, f"environment must be one of {sorted(ENVIRONMENTS)}.")
    try:
        parts = validate(url)
    except Refused as e:
        finish(False, f"{e} {EXPECTED} Nothing was sent to any database.")
    # Hide the password in GitHub's log even if some tool echoes it (GitHub already hides the whole string).
    for secret in {parts["password"], parts["raw_password"]}:
        print(f"::add-mask::{secret}")
    lines += [f"Project ref: {STAGING_REF} (staging; live {LIVE_REF} refused)",
              f"Host: {parts['host']}  Port: {parts['port']} (Session pooler)  Database: postgres",
              f"User: {parts['user']}  Password: present (not shown)"]
    rc, out, err = connect(parts, os.environ.get("PSQL", "psql"))
    if rc != 0:
        # Only known, fixed explanations are shown; any other psql message is withheld, since it could
        # contain part of the connection settings.
        reason = classify(err) or f"psql failed (exit {rc}); its message is not shown in case it contains part of the connection settings."
        finish(False, reason + " One attempt only; nothing was changed.")
    got = dict(l.split("|", 1) for l in out.splitlines() if "|" in l)
    lines += [f"Connected as {got.get('user', '?')} to {got.get('database', '?')}",
              f"Read-only session: {got.get('read_only', '?')}",
              f"Staging marker (staging_meta.applied): {'present' if got.get('marker') == 't' else 'MISSING'}",
              f"Newest migration recorded: {got.get('newest', '-')}"]
    if got.get("read_only") != "on":
        finish(False, "the session was not read-only. Nothing was changed (every statement was rolled back).")
    if got.get("marker") != "t":
        finish(False, "connected, but this database has no staging marker: it is not the staging database.")
    if got.get("newest", "-") < "0093":
        finish(False, f"staging marker present but newest migration is {got.get('newest')}, expected 0093 or later.")
    finish(True, "this environment's STAGING_DB_URL opens the staging database, read-only.")


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except BaseException:
        # Never a traceback: an exception message could carry part of the string. Fixed text only.
        print("FAIL: unexpected error in the check (details withheld so no part of the connection settings "
              "can appear). Nothing was changed.")
        sys.exit(1)
