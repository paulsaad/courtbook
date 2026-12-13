#!/usr/bin/env python3
"""Campaign IV (WS24): a machine-verifiable manifest of the 0.9.0 database changes, in the shape Aux's numbered-backend
guard reads (mobile/release/requirements.json, backend.stage.reviewed.files: draft, migration, sha256).

  python3 supabase/tools/attest/attest.py generate [--schema <md5>]   write docs/club/090/backend-manifest-090.json
  python3 supabase/tools/attest/attest.py verify                       recompute from the repository; exit 1 on any difference
  python3 supabase/tools/attest/attest.py compare <requirements.json>  list where an app's reviewed list differs from this one
  python3 supabase/tools/attest/attest.py schema <db>                  the read-only schema fingerprint of a LOCAL database

Rules checked by verify (each a refusal):
  - the files are exactly the final stage of supabase/tests/club090/stage_plan.txt, in its order, 0144 last;
  - their proposed names are 0136, 0137, … in that order (promotion_manifest.sh's rule), base 0135 = the last numbered
    migration in supabase/migrations;
  - every sha256 equals the file's bytes; no file contains BEGIN/COMMIT of its own (WS23);
  - the final file is the internal-helper grants hardening.
The schema fingerprint (supabase/tools/attest/schema_fingerprint.sql) is recorded for the local build of exactly these
files (0001–0135 + the 14, no fixture); comparing it with a staging database needs the calibration the SQL file describes.
"""
import hashlib, json, os, re, subprocess, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
OUT = os.path.join(ROOT, "docs/club/090/backend-manifest-090.json")
PLAN = os.path.join(ROOT, "supabase/tests/club090/stage_plan.txt")


def stage_files():
    lines = [l for l in open(PLAN).read().splitlines() if l.strip() and not l.startswith("#")]
    name, *files = lines[-1].split()
    drafts = [f for f in files if "0144_" not in f] + ["supabase/drafts/0144_internal_helper_grants.sql"]
    return name, drafts


def base():
    nums = sorted(int(f[:4]) for f in os.listdir(os.path.join(ROOT, "supabase/migrations")) if re.match(r"^\d{4}_.*\.sql$", f))
    return nums[-1]


def build():
    stage, drafts = stage_files()
    b = base()
    files = []
    for i, d in enumerate(drafts):
        data = open(os.path.join(ROOT, d), "rb").read()
        files.append({"draft": d, "migration": f"supabase/migrations/{b + 1 + i:04d}_{os.path.basename(d)[5:]}",
                      "sha256": hashlib.sha256(data).hexdigest()})
    return {"version": "0.9.0", "base": f"{b:04d}", "stage": stage, "finalHardening": "internal_helper_grants", "files": files}


def problems(m):
    p = []
    stage, drafts = stage_files()
    if [f["draft"] for f in m["files"]] != drafts: p.append("files are not the final stage of stage_plan.txt in its order")
    b = base()
    if m["base"] != f"{b:04d}": p.append(f"base {m['base']} is not the last numbered migration {b:04d}")
    for i, f in enumerate(m["files"]):
        want = f"supabase/migrations/{b + 1 + i:04d}_{os.path.basename(f['draft'])[5:]}"
        if f["migration"] != want: p.append(f"{f['draft']}: proposed {f['migration']}, expected {want}")
        path = os.path.join(ROOT, f["draft"])
        if not os.path.exists(path): p.append(f"{f['draft']}: missing"); continue
        data = open(path, "rb").read()
        if hashlib.sha256(data).hexdigest() != f["sha256"]: p.append(f"{f['draft']}: sha256 differs from the manifest")
        if re.search(rb"(?im)^\s*(begin|commit|start transaction)\s*;", data): p.append(f"{f['draft']}: has a BEGIN/COMMIT of its own")
    if not m["files"] or "internal_helper_grants" not in m["files"][-1]["draft"]: p.append("the last file is not the internal-helper grants hardening")
    return p


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else "verify"
    if cmd == "generate":
        m = build()
        if "--schema" in sys.argv: m["schema"] = {"method": "supabase/tools/attest/schema_fingerprint.sql", "local_build": sys.argv[sys.argv.index("--schema") + 1],
                                                 "note": "local PostgreSQL 16 build of 0001-0135 + these files, no fixture; calibrate before comparing with a hosted database"}
        p = problems(m)
        if p: print("\n".join(p)); return 1
        open(OUT, "w").write(json.dumps(m, indent=1) + "\n"); print(f"wrote {os.path.relpath(OUT, ROOT)}: {len(m['files'])} files, base {m['base']}"); return 0
    if cmd == "verify":
        m = json.load(open(OUT)); p = problems(m)
        if m["files"] != build()["files"]: p.append("the manifest's files differ from the repository's")
        print("\n".join(p) if p else f"BACKEND MANIFEST: PASS ({len(m['files'])} files, base {m['base']}, stage {m['stage']})"); return 1 if p else 0
    if cmd == "compare":
        m = json.load(open(OUT)); req = json.load(open(sys.argv[2]))
        theirs = {f["draft"]: f for f in req["backend"]["stage"].get("reviewed", {}).get("files", [])}
        diff = [f"{f['draft']}: app {theirs.get(f['draft'], {}).get('sha256', 'absent')[:12]} vs manifest {f['sha256'][:12]}"
                for f in m["files"] if theirs.get(f["draft"], {}).get("sha256") != f["sha256"] or theirs.get(f["draft"], {}).get("migration") != f["migration"]]
        print("\n".join(diff) if diff else "the app's reviewed list equals this manifest"); return 1 if diff else 0
    if cmd == "schema":
        out = subprocess.run(["sudo", "-u", "postgres", "psql", "-X", "-At", "-d", sys.argv[2], "-f", os.path.join(ROOT, "supabase/tools/attest/schema_fingerprint.sql")],
                             capture_output=True, text=True).stdout
        print(next(l.split()[1] for l in out.splitlines() if l.startswith("schema "))); return 0
    print(__doc__); return 2


sys.exit(main())
