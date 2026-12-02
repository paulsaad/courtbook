#!/usr/bin/env bash
# Deliberate-failure controls for resolve.py: each plants ONE database call the reviewed mapping does not cover into a
# copy of a website's src/ (or changes one reviewed call in place) and requires resolve.py to fail, naming it. Then the
# unchanged copy must pass.
#   resolve-controls.sh <src dir> <catalog.json>     (run by run.sh once per run; needs node and npm ci)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=${REPO_ROOT:-$(cd "$here/../../.." && pwd)}
src=$1; cat=$2; tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
# a real database function this website never names: a planted call to it is unaccounted by construction
unused=$(python3 - "$cat" "$src" <<'PY'
import json, os, re, sys
fns = sorted((json.load(open(sys.argv[1])).get("functions") or {}).keys())
text = "".join(open(os.path.join(r, f), encoding="utf-8").read() for r, _, fs in os.walk(sys.argv[2]) for f in fs if re.search(r"\.(ts|tsx)$", f))
print(next(f for f in fns if re.match(r"^[a-z][a-z0-9_]*_[a-z0-9_]+$", f) and f'"{f}"' not in text))
PY
)
plant() {   # name, file (relative to src), code appended
  rm -rf "$tmp/src"; cp -r "$src" "$tmp/src"; mkdir -p "$(dirname "$tmp/src/$2")"; printf '\n%s\n' "$3" >>"$tmp/src/$2"
  REPO_ROOT=$root node "$here/extract.mjs" "$tmp/src" >"$tmp/raw.json"
  if python3 -B "$here/resolve.py" "$tmp/raw.json" "$here/manual.json" "$cat" "$tmp/src" "$tmp/out.json" >"$tmp/log" 2>&1; then
    echo "RESOLVE CONTROL NOT CAUGHT ($1):"; cat "$tmp/log"; exit 1; fi
  grep -q "$4" "$tmp/log" || { echo "RESOLVE CONTROL failed for the wrong reason ($1):"; cat "$tmp/log"; exit 1; }
  echo "  resolve control caught: $1"
}
plant "a new dynamic rpc(fn, args) in a new file" lib/__control_dynamic.ts \
  'import { createClient } from "@/lib/supabase/client"; export async function x(fn: string, args: Record<string, unknown>) { return createClient().rpc(fn, args); }' \
  "UNMAPPED call (rpc <name not a literal>)"
plant "a table update whose row is not a literal" lib/__control_row.ts \
  'import { createClient } from "@/lib/supabase/client"; export async function y(row: Record<string, unknown>) { return createClient().from("profiles").update(row).eq("id", "x"); }' \
  "UNMAPPED call (from profiles)"
plant "a database function named only through a helper (\"$unused\")" lib/__control_literal.ts \
  "export async function z(rpc: (fn: string, a: object) => Promise<unknown>) { return rpc(\"$unused\", {}); }" \
  "UNACCOUNTED function name \"$unused\""
if [ -f "$src/app/matches/[id]/MatchActions.tsx" ]; then
  plant "an unreviewed call through a mapped wrapper (run)" "app/matches/[id]/MatchActions.tsx" \
    "export const __control = (run: (fn: string, a: object) => unknown) => run(\"leave_match\", { p_match: 1, p_extra: 2 });" \
    'UNMAPPED wrapper call run("leave_match"'
  plant "one more dynamic site in a mapped file than reviewed" "app/matches/[id]/MatchActions.tsx" \
    'export const __control2 = (fn: string, args: Record<string, unknown>) => createClient().rpc(fn, args);' \
    "MORE unresolved sites than reviewed"
fi
# Edits: an EXISTING reviewed call changes, with no new call site and the same count. Each must fail as "CHANGED since
# review" (the fingerprint). The edit must apply exactly once, or the control itself fails (it would prove nothing).
edit() {   # name, file (relative to src), old text, new text, expected message
  [ -f "$src/$2" ] || { echo "  resolve control skipped (no $2 in this website): $1"; return 0; }
  rm -rf "$tmp/src"; cp -r "$src" "$tmp/src"
  python3 -B - "$tmp/src/$2" "$3" "$4" <<'PY2' || { echo "RESOLVE CONTROL could not apply its edit ($1)"; exit 1; }
import sys
p, old, new = sys.argv[1:4]; s = open(p, encoding="utf-8").read()
if s.count(old) != 1: sys.exit(f"expected exactly one {old!r} in {p}, found {s.count(old)}")
open(p, "w", encoding="utf-8").write(s.replace(old, new))
PY2
  REPO_ROOT=$root node "$here/extract.mjs" "$tmp/src" >"$tmp/raw.json"
  if python3 -B "$here/resolve.py" "$tmp/raw.json" "$here/manual.json" "$cat" "$tmp/src" "$tmp/out.json" >"$tmp/log" 2>&1; then
    echo "RESOLVE CONTROL NOT CAUGHT ($1):"; cat "$tmp/log"; exit 1; fi
  grep -qF "$5" "$tmp/log" || { echo "RESOLVE CONTROL failed for the wrong reason ($1):"; cat "$tmp/log"; exit 1; }
  echo "  resolve control caught: $1"
}
edit "a reviewed rpc call gains an argument in place (Discover club_discovery)" components/Discover.tsx \
  'supabase.rpc("club_discovery", { ...area, p_sport: prefs.sport, p_query: q })' \
  'supabase.rpc("club_discovery", { ...area, p_sport: prefs.sport, p_query: q, p_limit: 5 })' \
  "CHANGED since review: components/Discover.tsx"
edit "the row a reviewed update sends changes, the call text does not (CoachDashboard row)" app/coach/CoachDashboard.tsx \
  'const row = { sports: f.sports,' 'const row = { sports: f.sports, owner_note: "x",' \
  "CHANGED since review: app/coach/CoachDashboard.tsx"
edit "the imported helper building a reviewed update changes (detailsPatch)" lib/playerDetails.ts \
  'if (ask.includes("name")) out.name = (v.name ?? "").trim();' \
  'if (ask.includes("name")) out.name = (v.name ?? "").trim(); Object.assign(out, { role: "admin" });' \
  "CHANGED since review: app/details/DetailsForm.tsx"
edit "a reviewed dynamic wrapper changes the arguments it sends (MatchActions run)" "app/matches/[id]/MatchActions.tsx" \
  'createClient().rpc(fn, args)' 'createClient().rpc(fn, { ...args, p_extra: 1 })' \
  "CHANGED since review: app/matches/[id]/MatchActions.tsx"
edit "the F1 move call changes its arguments (moveBooking)" "app/staff/[slug]/moveBooking.ts" \
  'db.rpc("move_booking_priced", { ...args, ...seen })' 'db.rpc("move_booking_priced", { ...args, ...seen, p_force: true })' \
  "CHANGED since review: app/staff/[slug]/moveBooking.ts"
# and the website as it is passes
REPO_ROOT=$root node "$here/extract.mjs" "$src" >"$tmp/raw.json"
python3 -B "$here/resolve.py" "$tmp/raw.json" "$here/manual.json" "$cat" "$src" "$tmp/out.json" >"$tmp/log" 2>&1 \
  || { echo "RESOLVE CONTROL: the unplanted website failed:"; cat "$tmp/log"; exit 1; }
echo "resolve controls: every planted unaccounted call was refused; the unplanted website passes"
