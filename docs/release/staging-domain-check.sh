#!/usr/bin/env bash
# READ-ONLY connectivity check of the staging custom domain (docs/release/native-api-access.md §4).
# Sends only anonymous GET requests: no sign-in, no cookie, no token, no body, no secret. Changes nothing anywhere.
# Works with the bash and curl that come with macOS. Run it from Terminal:
#   bash docs/release/staging-domain-check.sh
# Optional: a different generated address as the first argument (the default is the one Aux's build check used).
set -u
DOMAIN="staging.matchslot.app"
GENERATED="${1:-courtbook-staging-git-staging-web-paul-bc50.vercel.app}"
ZERO="00000000-0000-4000-8000-000000000000"      # a photo id that does not exist: an open site answers 404
UA="matchslot-domain-check/1"

echo "MatchSlot staging domain check (read only), $(date -u '+%Y-%m-%d %H:%M UTC')"
echo

echo "1. DNS for $DOMAIN"
if command -v dig >/dev/null 2>&1; then dns=$(dig +short "$DOMAIN" 2>/dev/null | tr '\n' ' ')
else dns=$(nslookup "$DOMAIN" 2>/dev/null | awk '/^Address: /{print $2} /canonical name/{print $NF}' | tr '\n' ' '); fi
echo "   answers: ${dns:-NONE}"
echo

# one anonymous GET; prints: status, where a redirect goes (host and path only), Vercel's error code if any
probe() {  # <host> <path>
  local h
  h=$(curl -sS -o /dev/null -D - --max-time 20 --proto '=https' --tlsv1.2 --no-netrc -A "$UA" \
        -H 'Cache-Control: no-cache' "https://$1$2" 2>/tmp/matchslot-domain-check.err) || {
    echo "   GET $2 -> NO ANSWER: $(head -1 /tmp/matchslot-domain-check.err)"; return; }
  local code loc err srv
  code=$(printf '%s' "$h" | awk 'toupper($1) ~ /^HTTP\// {c=$2} END {print c}')
  loc=$(printf '%s' "$h" | tr -d '\r' | awk 'tolower($1)=="location:" {print $2}' | tail -1 | sed -E 's#^(https?://[^/?]*)([^?]*).*#\1\2#')
  err=$(printf '%s' "$h" | tr -d '\r' | awk 'tolower($1)=="x-vercel-error:" {print $2}' | tail -1)
  srv=$(printf '%s' "$h" | tr -d '\r' | awk 'tolower($1)=="server:" {print $2}' | tail -1)
  echo "   GET $2 -> $code${loc:+  (to $loc)}${err:+  [x-vercel-error $err]}${srv:+  server=$srv}"
}

n=2
for host in "$DOMAIN" "$GENERATED"; do
  echo "$n. https://$host  (certificate checked by curl; a certificate problem shows as NO ANSWER)"; n=$((n+1))
  probe "$host" "/"
  probe "$host" "/api/health"
  probe "$host" "/api/player-photo/$ZERO"
  echo
done
rm -f /tmp/matchslot-domain-check.err

cat <<'EOF'
How to read it (paste the whole output to Claude; it contains nothing private):
- staging.matchslot.app answers 302 to vercel.com/sso-api (or 401) on /api/health
    -> the login wall covers the custom domain. This confirms the cause in native-api-access.md §1.
- staging.matchslot.app answers 200 on /api/health and 404 on the photo id
    -> the custom domain is already public; the wall the app met is on the generated address only.
       Then the fix is to switch the app's staging origin, not the production-branch change.
- NO ANSWER, no DNS answers, or x-vercel-error DEPLOYMENT_NOT_FOUND / 404 on "/"
    -> the domain is not attached or not serving. Stop; nothing else to try.
- 503 on /api/health -> the site runs but cannot reach its database. Report it.
The generated *.vercel.app address is expected to answer 302 or 401 in every case (it stays protected).
EOF
