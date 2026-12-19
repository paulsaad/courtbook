#!/usr/bin/env bash
# WS9 (16 Dec night): the legal-pages-only website (NEXT_PUBLIC_SITE_SURFACE=legal), built and served exactly as the
# separate Vercel project would: from a clean copy of HEAD, with NO other environment variable (no database keys), then
# checked with curl and Chrome. LOCAL ONLY: nothing is deployed and no DNS is touched.
#   PW_MODULE=/tmp/pwdeps/node_modules bash supabase/tests/legal_site/run.sh
set -u
cd "$(dirname "$0")/../../.."
ROOT=$PWD; W=$(dirname $ROOT)/legal-site-wt; PORT=${LEGAL_PORT:-3200}
export PW_MODULE=${PW_MODULE:-/tmp/pwdeps/node_modules} CHROME=${CHROME:-/usr/bin/google-chrome}
rm -rf $W && git worktree prune && git worktree add -q --detach $W HEAD || exit 2
cp -al $ROOT/node_modules $W/node_modules || exit 2   # hard links: the build tool does not follow a link outside its root
KEEP=${KEEP:-}; cleanup() { [ -n "$KEEP" ] && return; [ -n "${SPID:-}" ] && { pkill -P $SPID 2>/dev/null; kill $SPID 2>/dev/null; }; cd $ROOT; git worktree remove --force $W >/dev/null 2>&1; }
trap cleanup EXIT
cd $W
echo "building the legal-only site from $(git rev-parse --short HEAD) with no environment beyond the switch"
# 19 Dec: the project's two variables (LEGAL-SITE-PLAN L2): the switch and SITE_URL; Vercel itself sets VERCEL_ENV
LENV="NEXT_PUBLIC_SITE_SURFACE=legal SITE_URL=https://matchslot.app VERCEL_ENV=production"
env -i PATH="$PATH" HOME="$HOME" NEXT_TELEMETRY_DISABLED=1 $LENV npx next build > /tmp/legal-build.log 2>&1 || { tail -30 /tmp/legal-build.log; echo "LEGAL SITE: build FAILED"; exit 1; }
env -i PATH="$PATH" HOME="$HOME" NEXT_TELEMETRY_DISABLED=1 $LENV npx next start -p $PORT -H 127.0.0.1 > /tmp/legal-start.log 2>&1 & SPID=$!
for i in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:$PORT/support" && break; sleep 0.5; done
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
code() { curl -s -o /dev/null -w '%{http_code} %{redirect_url}' "http://127.0.0.1:$PORT$1"; }
bad=""; for p in /privacy /terms /delete-account /support /robots.txt; do c=$(code $p); [ "${c%% *}" = 200 ] || bad="$bad $p=$c"; done
ok "W1 the four legal pages (and robots.txt) answer 200" "$( [ -z "$bad" ] && echo yes)" "$bad"
bad=""; for p in / /login /signup /auth/callback /api/account/close /api/account/apple-delete /api/club-applications/notify /api/internal/deletions/retry \
                 /admin /admin/reports /profile /for-clubs /for-clubs/apply /club/batroun /games /bookings /desk /Privacy /privacy/x /terms.php /.env /wp-admin; do
  c=$(code $p); case "$c" in "307 http://127.0.0.1:$PORT/support") ;; *) bad="$bad $p=$c";; esac; done
ok "W2 every other address (app pages, sign-in, every API route, admin, look-alikes) answers 307 -> /support" "$( [ -z "$bad" ] && echo yes)" "$bad"
c=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' -X POST "http://127.0.0.1:$PORT/api/account/close")
ok "W3 a POST to an API route is redirected too (no handler runs)" "$(echo "$c" | grep -q "^307 .*/support$" && echo yes)" "$c"
# values, not names: the shared app code still mentions NEXT_PUBLIC_SUPABASE_URL by name (unreachable here: no value
# exists). What browsers receive (.next/static) holds no database address and no key; the server bundle holds no key
# (it does hold one public host name, src/lib/monitoringTest.ts's staging guard, never served)
LEAK=$( { grep -rlE "eyJhbGciOi|[a-z]{20}\.supabase\.co|pwznauyioqykdwodwpvx|lgujfbwunokobjxlvpuf|sb_(publishable|secret)_[A-Za-z0-9_-]{10,}" .next/static
          grep -rlE "eyJhbGciOi[A-Za-z0-9_-]{20,}|sb_(publishable|secret)_[A-Za-z0-9_-]{10,}|lgujfbwunokobjxlvpuf" .next/server; } 2>/dev/null | head -5)
ok "W4 no database address, project id or key, and no server secret, anywhere in the built site" "$( [ -z "$LEAK" ] && echo yes)" "$LEAK"
H=$(curl -s "http://127.0.0.1:$PORT/terms"); H2=$(curl -s "http://127.0.0.1:$PORT/privacy")
PEND=$(echo "$H$H2" | sed 's/<!-- -->//g' | grep -oE '\[(operator|address|postal|governing|law|jurisdiction)[^]]{0,90}\]' | sort -u)
ok "W5 operator Paul Saad (D1); the postal address stays visibly marked until D2; no governing-law placeholder (interim D3-a: no clause until counsel names one)" \
   "$(echo "$H$H2" | grep -q 'MatchSlot is run by Paul Saad personally' && echo "$PEND" | grep -qiE "address" && ! echo "$H$H2" | sed 's/<!-- -->//g' | grep -qiE 'to be confirmed with counsel|governed by the law of \[' && echo yes)" "$PEND"
D=$(curl -s "http://127.0.0.1:$PORT/delete-account")
ok "W6 /delete-account explains deletion without a sign-in or profile link (the app path, or e-mail matchslot.contact@gmail.com, D6)" \
   "$(echo "$D" | grep -q 'legal-only-delete' && ! echo "$D" | grep -q 'href="/profile' && echo "$D" | grep -q 'matchslot.contact@gmail.com' && echo yes)" "$(echo "$D" | grep -o 'href="/[a-z-]*' | sort -u | tr '\n' ' ')"
S=$(curl -s "http://127.0.0.1:$PORT/support")
ok "W7 /support names matchslot.contact@gmail.com (D6)" "$(echo "$S" | grep -q 'matchslot.contact@gmail.com' && ! echo "$S" | grep -q 'support@matchslot.app' && echo yes)" "$(echo "$S" | grep -o 'mailto:[^"]*' | head -2)"
R=$(curl -s "http://127.0.0.1:$PORT/robots.txt")
ok "W9 indexable with the project's SITE_URL: robots.txt allows the site, /support carries no noindex (the legal pages do only while draft)" \
   "$(echo "$R" | grep -qi '^Allow: /$' && ! echo "$S" | grep -qi 'name="robots" content="noindex' && echo yes)" "$(echo "$R" | head -3 | tr '\n' ' ')"
node $ROOT/supabase/tests/legal_site/browser.mjs "http://127.0.0.1:$PORT" > /tmp/legal-browser.log 2>&1; bc=$?
cat /tmp/legal-browser.log
ok "W8 in Chrome at 320, 390, 768 and 1280 px: no sideways scrolling, one h1, lang, title, named links, readable text, no app tab bar" "$( [ $bc = 0 ] && echo yes)" "see above"
echo "summary: $pass PASS, $fail FAIL"
[ $fail = 0 ] && echo "LEGAL SITE: PASS" || { echo "LEGAL SITE: FAIL"; exit 1; }
