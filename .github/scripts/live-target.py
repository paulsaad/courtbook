#!/usr/bin/env python3
"""Refuses any LIVE_DB_URL that is not exactly the live project's Session pooler, over TLS. Connects to nothing.

  DB=<secret> python3 -I .github/scripts/live-target.py

Accepted form only (Supabase → live project → Connect → Session pooler):
    postgresql://postgres.<LIVE_REF>:<password>@<LIVE_POOLER_HOST>:5432/postgres[?sslmode=verify-full]
Refused, before anything else runs: another host (even with the right project ref in the user name), the direct
host, the transaction pooler port, any other port, user or database, any extra parameter (libpq would honour
host=, hostaddr=, port=, sslrootcert= or a weaker sslmode= given there: anything but verify-full), the staging ref
anywhere, a placeholder password, and control characters. The workflow sets PGSSLMODE=verify-full and PGSSLROOTCERT
to the reviewed Supabase CA for the job (live-ca-check.sh), so libpq verifies the certificate chain and the host
name; the connect step also stops unless psql reports an SSL connection.
Refusal texts are fixed: none repeats a value read from the string (in a malformed string any part may hold the
password; GitHub masks only the whole secret). Exit 0 with one confirming line, 1 with one reason.
"""
import os
import sys
from urllib.parse import parse_qsl, unquote, urlsplit

LIVE_REF = "lgujfbwunokobjxlvpuf"
STAGING_REF = "pwznauyioqykdwodwpvx"
# The live project's Session pooler host (eu-central-1). Confirm on Supabase → live → Connect → Session pooler
# before the first run; if it differs, every run is refused (fail closed) until this line is corrected and reviewed.
LIVE_POOLER_HOST = "aws-0-eu-central-1.pooler.supabase.com"
STRONG_SSL = {"verify-full"}   # in the string, anything weaker would override PGSSLMODE=verify-full


class Refused(Exception):
    pass


def validate(url: str) -> str:
    if not url:
        raise Refused("LIVE_DB_URL is not set in the live-db environment (add it for the session, delete it after).")
    if any(ord(c) < 32 or ord(c) == 127 for c in url):
        raise Refused("The string contains a control character (such as a line break or tab). Copy it again as one line.")
    if STAGING_REF in url:
        raise Refused("The string contains the STAGING project ref.")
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
        raise Refused("This is the Direct connection string. Use the live project's Session pooler string.")
    if host != LIVE_POOLER_HOST:
        raise Refused(f"The host is not the live project's Session pooler host {LIVE_POOLER_HOST}.")
    if port == 6543:
        raise Refused("Port 6543 is the Transaction pooler. Use the Session pooler string (port 5432).")
    if port != 5432:
        raise Refused("The port is not the Session pooler port 5432.")
    if unquote(u.username or "") != f"postgres.{LIVE_REF}":
        raise Refused(f"The user name is not postgres.{LIVE_REF} (the live project's pooler user).")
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
        raise Refused("The string has parameters other than sslmode after the database name (host, port or others are refused).")
    modes = [v for k, v in params if k == "sslmode"]
    if len(modes) > 1 or (modes and modes[0] not in STRONG_SSL):
        raise Refused("sslmode, if given, must be verify-full (the certificate and host name are verified).")
    return (f"Target: live project {LIVE_REF}, host {LIVE_POOLER_HOST}, port 5432 (Session pooler), database postgres, "
            "TLS with certificate and host name verification (verify-full).")


def main() -> None:
    try:
        print(validate(os.environ.get("DB", "")))
    except Refused as e:
        print(f"::error::{e} Nothing was done.")
        sys.exit(1)
    except Exception:
        print("::error::The string could not be checked (details withheld). Nothing was done.")
        sys.exit(1)


if __name__ == "__main__":
    main()
