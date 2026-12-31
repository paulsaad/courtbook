# WS12 (16 Dec night): the 0.9.0 drafts (supabase/drafts, removed when they were numbered 0136-0149 on 14-15 Dec) are
# read through their numbered files. docs/club/090/backend-manifest-090.json is the reviewed map (draft -> migration,
# with the sha256 of each numbered file). Source this; then:
#   draft_file supabase/drafts/0141_club_money.sql   -> prints supabase/migrations/0137_club_money.sql
# It stops the calling suite (exit 3) when a draft is not in the map, the numbered file is missing, or its bytes differ
# from the manifest: a suite never reads an empty or different file and passes vacuously (the defect this removes:
# audit.sh's A1-A3 read the missing drafts and checked an empty function list).
draft_file() {
  python3 - "$1" <<'PYEND' || exit 3
import json, hashlib, os, sys
want = sys.argv[1]
m = json.load(open("docs/club/090/backend-manifest-090.json"))
row = next((f for f in m["files"] if f["draft"] == want or os.path.basename(f["draft"]) == os.path.basename(want)), None)
if row is None: sys.exit(f"draft_map: {want} is not in backend-manifest-090.json")
p = row["migration"]
if not os.path.isfile(p): sys.exit(f"draft_map: {p} is missing")
if hashlib.sha256(open(p, "rb").read()).hexdigest() != row["sha256"]: sys.exit(f"draft_map: {p} differs from the manifest")
print(p)
PYEND
}
