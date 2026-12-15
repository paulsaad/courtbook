#!/usr/bin/env python3
"""Stage record 4, the one change allowed after the freeze (Aux, 15 Dec; docs/release/090/STAGE-RECORD-090.md).

  stage-record.py expected <frozen record file> <migrations dir or '-'> <run id>   prints the exact expected record
  stage-record.py runid <record file>                                              prints the run id, or nothing
  stage-record.py digest <migrations dir or '-'>                                    prints sha256 of the names

The frozen record's line "staging=0135" is replaced by exactly three lines, everything else byte for byte:
  staging=<highest migration number>
  staging_applied_sha256=<sha256 of the migration file names, sorted bytewise, each followed by "\\n">
  staging_confirmed_run=<the GitHub run id of the staging-db run that applied the highest migration>
The digest and the stage are recomputed from the migration files, never read from the record; the run id is the only
free value and must be a well-formed run id (the build gate proves the run and its attestation separately).
With '-' the migration file names are read from stdin, one per line (for a git tree: git ls-tree --name-only).
"""
import hashlib, os, re, sys

NAME = re.compile(r"[0-9]{4}_.+\.sql")
RUN = re.compile(r"[1-9][0-9]{5,}")

def names(src):
    raw = sys.stdin.read().split() if src == "-" else os.listdir(src)
    return sorted({n.rsplit("/", 1)[-1] for n in raw if NAME.fullmatch(n.rsplit("/", 1)[-1])}, key=lambda s: s.encode())

def digest(ns):
    return hashlib.sha256("".join(f"{n}\n" for n in ns).encode()).hexdigest()

def main(a):
    if a[:1] == ["digest"] and len(a) == 2:
        print(digest(names(a[1]))); return 0
    if a[:1] == ["runid"] and len(a) == 2:
        hits = [l for l in open(a[1], encoding="utf-8").read().split("\n") if l.startswith("staging_confirmed_run=")]
        v = hits[0].split("=", 1)[1] if len(hits) == 1 else ""
        print(v if RUN.fullmatch(v) else ""); return 0
    if a[:1] == ["expected"] and len(a) == 4:
        text = open(a[1], encoding="utf-8").read()
        if not RUN.fullmatch(a[3]): print("stage-record: not a run id", file=sys.stderr); return 2
        if text.split("\n").count("staging=0135") != 1: print("stage-record: the frozen record has no single staging=0135 line", file=sys.stderr); return 2
        ns = names(a[2])
        new = f"staging={ns[-1][:4]}\nstaging_applied_sha256={digest(ns)}\nstaging_confirmed_run={a[3]}"
        sys.stdout.write("\n".join(new if l == "staging=0135" else l for l in text.split("\n"))); return 0
    print(__doc__, file=sys.stderr); return 2

sys.exit(main(sys.argv[1:]))
