#!/usr/bin/env python3
"""Stage record 4, the one change allowed after the freeze (shared contract docs/release/STAGE-ATTESTATION-090.md §2).

  stage-record.py expected <frozen record file> <migrations dir or '-'> <run id> <applied sha256>
                                       prints the exact expected record
  stage-record.py values <record file> prints "<run id> <applied sha256>" when both are present once and well formed,
                                       or nothing

The frozen record's line "staging=0135" is replaced, in place, by exactly three lines, everything else byte for byte:
  staging=<highest migration number of the build's files>
  staging_attested_run_id=<GitHub run ID whose latest attempt's attestation shows that stage>
  staging_applied_sha256=<that attestation's applied_sha256: 64 lower-case hex>
The stage is recomputed from the migration files; the run ID and the digest are the two typed free values, copied
from the attestation (the build gate proves they are true, from GitHub). With '-' the migration file names are read
from stdin, one per line (for a git tree: git ls-tree --name-only).
"""
import os, re, sys

NAME = re.compile(r"[0-9]{4}_.+\.sql")
RUN = re.compile(r"[1-9][0-9]{5,}")
HEX = re.compile(r"[0-9a-f]{64}")

def names(src):
    raw = sys.stdin.read().split() if src == "-" else os.listdir(src)
    return sorted({n.rsplit("/", 1)[-1] for n in raw if NAME.fullmatch(n.rsplit("/", 1)[-1])}, key=lambda s: s.encode())

def main(a):
    if a[:1] == ["values"] and len(a) == 2:
        lines = open(a[1], encoding="utf-8").read().split("\n")
        rid = [l.split("=", 1)[1] for l in lines if l.startswith("staging_attested_run_id=")]
        dig = [l.split("=", 1)[1] for l in lines if l.startswith("staging_applied_sha256=")]
        if len(rid) == 1 and len(dig) == 1 and RUN.fullmatch(rid[0]) and HEX.fullmatch(dig[0]):
            print(rid[0], dig[0])
        return 0
    if a[:1] == ["expected"] and len(a) == 5:
        text = open(a[1], encoding="utf-8").read()
        if not RUN.fullmatch(a[3]): print("stage-record: not a run ID", file=sys.stderr); return 2
        if not HEX.fullmatch(a[4]): print("stage-record: not 64 lower-case hex", file=sys.stderr); return 2
        if text.split("\n").count("staging=0135") != 1: print("stage-record: the frozen record has no single staging=0135 line", file=sys.stderr); return 2
        ns = names(a[2])
        if not ns: print("stage-record: no migration files", file=sys.stderr); return 2
        new = f"staging={ns[-1][:4]}\nstaging_attested_run_id={a[3]}\nstaging_applied_sha256={a[4]}"
        sys.stdout.write("\n".join(new if l == "staging=0135" else l for l in text.split("\n"))); return 0
    print(__doc__, file=sys.stderr); return 2

sys.exit(main(sys.argv[1:]))
