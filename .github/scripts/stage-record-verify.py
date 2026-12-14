#!/usr/bin/env python3
"""Is the recorded staging stage (deployed-stages.txt) the database's? Paul, 10 Dec night: workflow history is never
the authority; the authority is a stage attestation, read from staging_meta.applied (stage-attest.sh).

  python3 -I .github/scripts/stage-record-verify.py <deployed-stages.txt> <attestation.json | ->

Give it the attestation of the MOST RECENT staging-db run that reached the database (every such run writes one,
whatever its outcome; finding the most recent is the history reader's job: Aux's stage-record-check.mjs, which answers
"unknown" when the history is incomplete). Exit codes and verdicts:
  0 CONSISTENT  the record's stage (and its applied_md5, when the record has one) is exactly the attested database's
  1 STALE       the record is ahead of the database, behind it, or names another set of applied migrations
  3 UNKNOWN     no attestation, an unreadable one, or a database whose record is not trustworthy as a stage: gaps
                below the stage (a partial batch or an out-of-order undo) or applied names unknown to this branch
"""
import json, re, sys

def main():
    if len(sys.argv) != 3:
        print("usage: stage-record-verify.py <deployed-stages.txt> <attestation.json|->", file=sys.stderr); return 2
    rec = {}
    for line in open(sys.argv[1], encoding="utf-8"):
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1); rec[k.strip()] = v.strip()
    try:
        a = json.load(sys.stdin if sys.argv[2] == "-" else open(sys.argv[2], encoding="utf-8"))
        assert a.get("v") == 1 and "stage" in a and "applied_md5" in a
    except Exception as e:
        print(f"UNKNOWN: no readable stage attestation ({type(e).__name__})"); return 3
    st = rec.get("staging")
    if not st or not re.match(r"^[0-9]{4}$", st):
        print("UNKNOWN: the record has no staging=<4-digit stage>"); return 3
    if not a["contiguous"]:
        print(f"UNKNOWN: the database is not at a clean stage: not applied below {a['stage']}: {' '.join(a['gaps'])}"); return 3
    if a.get("unknown_names"):
        print(f"UNKNOWN: applied migrations this branch does not have: {' '.join(a['unknown_names'])}"); return 3
    db = a["stage"] or "none"
    if "staging_confirmed_run" in rec and str(a.get("run")) != rec["staging_confirmed_run"]:
        note = f" (the record names run {rec['staging_confirmed_run']}; the latest attestation is run {a.get('run')})"
    else:
        note = ""
    if db == "none" or st > db:
        print(f"STALE (ahead): the record says staging={st}, the database is at {db} (read {a['read_at']}, run {a.get('run')}){note}"); return 1
    if st < db:
        print(f"STALE (behind): the record says staging={st}, the database is at {db} (read {a['read_at']}, run {a.get('run')}){note}"); return 1
    if rec.get("staging_applied_md5") and rec["staging_applied_md5"] != a["applied_md5"]:
        print(f"STALE (set): the record's applied set {rec['staging_applied_md5']} is not the database's {a['applied_md5']}{note}"); return 1
    print(f"CONSISTENT: staging={st} is the database's stage (read {a['read_at']}, run {a.get('run')}){note}"); return 0

sys.exit(main())
