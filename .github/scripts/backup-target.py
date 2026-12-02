#!/usr/bin/env python3
"""Database backup: refuses a connection string that is not exactly the chosen project's Session pooler.

  SOURCE=live|staging URL=<secret> python3 -I .github/scripts/backup-target.py

Accepted only: postgresql://postgres.<ref of SOURCE>:<password>@<pooler host>:5432/postgres[?sslmode=verify-full]
Refused before anything connects: another host (even with the right ref), the direct host, two hosts, any parameter
other than sslmode (libpq and the Supabase CLI honour host=, hostaddr=, port=, sslrootcert= given there), any sslmode
but verify-full (a weaker one in the string overrides the job's PGSSLMODE=verify-full; with a root certificate set,
require and verify-ca skip the host name check), the other project's ref anywhere, another port, user or database, no
or placeholder password, control characters. Same rules as live-target.py (live-db.yml), for both backup sources.
Refusal texts are fixed and never repeat a value from the string. Exit 0 with one line, 1 with one reason.
"""
import os
import sys
from urllib.parse import parse_qsl, unquote, urlsplit

REFS = {"live": "lgujfbwunokobjxlvpuf", "staging": "pwznauyioqykdwodwpvx"}
# Session pooler hosts, each as shown on that project's Supabase → Connect → Session pooler. They differ: live is on
# aws-1 (confirmed 30 Nov 2026; a test keeps it equal to live-target.py's), staging on aws-0 (every staging run).
POOLER_HOSTS = {"live": "aws-1-eu-central-1.pooler.supabase.com", "staging": "aws-0-eu-central-1.pooler.supabase.com"}


class Refused(Exception):
    pass


def validate(source: str, url: str) -> str:
    if source not in REFS:
        raise Refused("SOURCE must be live or staging.")
    ref, host_want = REFS[source], POOLER_HOSTS[source]
    other = REFS["staging" if source == "live" else "live"]
    name = source.upper()
    if not url:
        raise Refused(f"The {name}_DB_URL secret is not set.")
    if any(ord(c) < 32 or ord(c) == 127 for c in url):
        raise Refused("The string contains a control character (such as a line break or tab). Copy it again as one line.")
    if other in url:
        raise Refused(f"The {source} string contains the other project's ref.")
    if "YOUR-PASSWORD" in url:
        raise Refused("The password is still the placeholder [YOUR-PASSWORD] from Supabase's page.")
    try:
        u = urlsplit(url)
        port = u.port
    except ValueError:
        raise Refused("The string is not a valid postgresql:// address.") from None
    if u.scheme not in ("postgresql", "postgres"):
        raise Refused("The string must start with postgresql://.")
    if "," in u.netloc:
        raise Refused("The string names more than one host.")
    host = (u.hostname or "").lower()
    if host.endswith(".supabase.co"):
        raise Refused("This is the Direct connection string. Use the Session pooler string.")
    if host != host_want:
        raise Refused(f"The host is not the {source} project's Session pooler host {host_want}.")
    if port != 5432:
        raise Refused("The port is not the Session pooler port 5432.")
    if unquote(u.username or "") != f"postgres.{ref}":
        raise Refused(f"The user name is not postgres.{ref} (the {source} project's pooler user).")
    if not u.password:
        raise Refused("The string has no password.")
    if any(ord(c) < 32 or ord(c) == 127 for c in unquote(u.password)):
        raise Refused("The password contains a control character (such as an encoded line break). Copy it again.")
    if u.path != "/postgres":
        raise Refused("The database name is not postgres.")
    if u.fragment:
        raise Refused("The string has extra text after the database name.")
    params = parse_qsl(u.query, keep_blank_values=True)
    if [k for k, _ in params if k != "sslmode"]:
        raise Refused("The string has parameters other than sslmode (host, port, sslrootcert or others are refused).")
    modes = [v for k, v in params if k == "sslmode"]
    if len(modes) > 1 or (modes and modes[0] != "verify-full"):
        raise Refused("sslmode, if given, must be verify-full (the certificate and host name are verified).")
    return f"Backing up: {source} (project {ref}, {host_want}:5432, certificate and host name verified)"


def main() -> None:
    try:
        print(validate(os.environ.get("SOURCE", ""), os.environ.get("URL", "")))
    except Refused as e:
        print(f"::error::{e} Nothing done.")
        sys.exit(1)
    except Exception:
        print("::error::The string could not be checked (details withheld). Nothing done.")
        sys.exit(1)


if __name__ == "__main__":
    main()
