#!/usr/bin/env bash
# The native journeys (run.sh) were written when 0.9.0's database changes were drafts in a separate portal checkout.
# Since the promotion every change is a numbered migration (0136–0153) and supabase/drafts is gone, so
# supabase/tests/club090/build.sh stops at its drafts step (Main's backlog T-8). Until Main updates build.sh, this makes
# a throwaway PORTAL from THIS tree: supabase/ and src/ copied, and in the copy only, build.sh skips the drafts step
# when there are no drafts. Nothing in the repository is changed. LOCAL ONLY.
#   P=$(bash mobile/e2e/club090/portal-s9.sh) && PORTAL=$P PSQL="sudo -u postgres psql" bash mobile/e2e/club090/run.sh
#   JOURNEY=onboarding-s9.mjs PORTAL=$P PSQL="sudo -u postgres psql" bash mobile/e2e/club090/run.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
P=${PORTAL_DIR:-/tmp/matchslot-portal-s9}
rm -rf "$P"; mkdir -p "$P"
cp -r supabase src "$P/"; [ -d shared ] && cp -r shared "$P/"; cp tsconfig.json package.json "$P/" 2>/dev/null || true
[ -e node_modules ] && ln -s "$(readlink -f node_modules)" "$P/node_modules"
python3 - "$P/supabase/tests/club090/build.sh" <<'PY'
import sys
p = sys.argv[1]; s = open(p).read()
o = 'for f in $DRAFT_LIST; do\n  q -d $DB -1 -f "$f"'
assert s.count(o) == 1, "build.sh changed: review this helper"
s = s.replace(o, '[ -d supabase/drafts ] || DRAFT_LIST=""   # portal-s9.sh: every change is a numbered migration\n' + o)
open(p, "w").write(s)
PY
git rev-parse HEAD > "$P/PORTAL_FROM"
echo "$P"
