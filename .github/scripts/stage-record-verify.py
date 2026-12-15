#!/usr/bin/env python3
"""Is the recorded staging stage (.github/tests/website-stage-compat/deployed-stages.txt) the staging database's?
The authority is a stage attestation (format v2, stage-attest.sh): staging_meta.applied read in one read-only
transaction. Never a workflow's title or success. (#412 brought forward, 15 Dec; contract: docs/release/090-final/rc2/
STAGE-ATTESTATION-CONTRACT-090.md.)

  python3 -I .github/scripts/stage-record-verify.py <deployed-stages.txt> --latest <attestation.json>
          --anchor <attestation.json> [--max-age-hours 72] [--now <ISO time>]

--anchor  the attestation of the run the record names (staging_attested_run_id): proves the record was written from a
          real read of the database
--latest  the attestation of the MOST RECENT staging-db run that passed both connection gates. Choosing it is the
          history reader's job (Aux's stage-record-check.mjs): it answers UNKNOWN itself when a run is still in
          progress, or when a run that passed the gates has no attestation artifact (missing evidence)

The record's staging lines (the stage, the run that attested it, and that attestation's applied set):
  staging=0149
  staging_attested_run_id=<GitHub run ID: the number in the run's address …/actions/runs/<id>; NOT the run number #N>
  staging_applied_sha256=<64 hex: applied_sha256 of that attestation>

Exit codes and verdicts (one line on stdout):
  0 CONSISTENT  the record's stage and applied set are exactly the latest attested database's, the record comes from
                its named run's attestation, and the latest attestation is recent enough
  1 STALE       the record is ahead of or behind the database, names another applied set, or does not match the
                attestation of the run it names
  3 UNKNOWN     anything that cannot be settled: a record without the three lines, a missing, unreadable, failed or
                non-read-only attestation, another project, gaps below the stage, applied names this commit does not
                have, an anchor that is not the named run, a latest attestation older than the anchor, or one older
                than --max-age-hours (stale evidence: run the read-only action stage_attest)
"""
import datetime
import json
import re
import sys

STAGING_REF = "pwznauyioqykdwodwpvx"


def out(code, msg):
    print(msg)
    return code


def load(path):
    try:
        a = json.load(open(path, encoding="utf-8"))
        return a if isinstance(a, dict) else None
    except Exception:
        return None


def check_attestation(a, label):
    if a is None:
        return f"no readable {label} attestation (missing or expired artifact)"
    if a.get("v") != 2:
        return f"the {label} attestation is not format v2"
    if a.get("ok") is not True:
        return f"the {label} attestation could not read the database ({str(a.get('reason', ''))[:160]})"
    if a.get("read_only") != "on" or a.get("isolation") != "repeatable read":
        return f"the {label} attestation was not read in a read-only repeatable-read transaction"
    if a.get("project_ref") != STAGING_REF:
        return f"the {label} attestation is of project {a.get('project_ref') or '?'}, not staging ({STAGING_REF})"
    if not re.fullmatch(r"\d+", str(a.get("run_id", ""))):
        return f"the {label} attestation names no run ID"
    if not re.fullmatch(r"[0-9a-f]{64}", str(a.get("applied_sha256", ""))) or not re.fullmatch(r"\d{4}", str(a.get("stage") or "")):
        return f"the {label} attestation has no stage or applied set"
    if a.get("contiguous") is not True or a.get("gaps"):
        return f"the database was not at a clean stage at the {label} attestation: not applied below {a.get('stage')}: {' '.join(a.get('gaps') or [])}"
    if a.get("unknown_names"):
        return f"the {label} attestation shows applied migrations this commit does not have: {' '.join(a['unknown_names'])}"
    try:
        a["_t"] = datetime.datetime.strptime(a["read_at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=datetime.timezone.utc)
    except Exception:
        return f"the {label} attestation has no readable database time"
    return None


def main(argv):
    if len(argv) < 1:
        print(__doc__, file=sys.stderr)
        return 2
    opts = {"--latest": None, "--anchor": None, "--max-age-hours": "72", "--now": None}
    rest = argv[1:]
    while rest:
        k = rest.pop(0)
        if k not in opts or not rest:
            print(f"unknown or incomplete option {k}", file=sys.stderr)
            return 2
        opts[k] = rest.pop(0)
    rec = {}
    for line in open(argv[0], encoding="utf-8"):
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            rec[k.strip()] = v.strip()
    st, rid, dig = rec.get("staging", ""), rec.get("staging_attested_run_id", ""), rec.get("staging_applied_sha256", "")
    if not re.fullmatch(r"\d{4}", st) or not re.fullmatch(r"\d+", rid) or not re.fullmatch(r"[0-9a-f]{64}", dig):
        return out(3, "UNKNOWN: the record does not carry staging=<NNNN>, staging_attested_run_id=<run ID> and "
                      "staging_applied_sha256=<64 hex> (a record without its attestation cannot be checked)")
    anchor, latest = load(opts["--anchor"]) if opts["--anchor"] else None, load(opts["--latest"]) if opts["--latest"] else None
    for a, label in ((anchor, "anchor"), (latest, "latest")):
        why = check_attestation(a, label)
        if why:
            return out(3, f"UNKNOWN: {why}")
    if str(anchor["run_id"]) != rid:
        return out(3, f"UNKNOWN: the anchor attestation is of run ID {anchor['run_id']}, the record names run ID {rid}")
    if latest["_t"] < anchor["_t"]:
        return out(3, f"UNKNOWN: the 'latest' attestation ({latest['read_at']}) is older than the record's ({anchor['read_at']})")
    if anchor["stage"] != st or anchor["applied_sha256"] != dig:
        return out(1, f"STALE: the record (staging={st}, set {dig[:12]}) is not what its run ID {rid} attested "
                      f"(staging={anchor['stage']}, set {anchor['applied_sha256'][:12]})")
    where = f"(read {latest['read_at']}, run ID {latest['run_id']}, run #{latest.get('run_number', '?')})"
    if st > latest["stage"]:
        return out(1, f"STALE (ahead): the record says staging={st}, the database is at {latest['stage']} {where}")
    if st < latest["stage"]:
        return out(1, f"STALE (behind): the record says staging={st}, the database is at {latest['stage']} {where}")
    if latest["applied_sha256"] != dig:
        return out(1, f"STALE (set): same stage, but the applied set is {latest['applied_sha256'][:12]}, not the record's {dig[:12]} {where}")
    now = (datetime.datetime.fromisoformat(opts["--now"].replace("Z", "+00:00")) if opts["--now"]
           else datetime.datetime.now(datetime.timezone.utc))
    age_h = (now - latest["_t"]).total_seconds() / 3600
    if age_h > float(opts["--max-age-hours"]) or age_h < -0.25:
        return out(3, f"UNKNOWN: the latest attestation is {age_h:.1f} h old (at most {float(opts['--max-age-hours']):g} h): "
                      f"run the read-only action stage_attest, then check again {where}")
    return out(0, f"CONSISTENT: staging={st} is the database's stage and applied set {dig[:12]} {where}")


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
