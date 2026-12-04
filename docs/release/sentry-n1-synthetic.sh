#!/usr/bin/env bash
# Synthetic verification of Sentry rule "N1 Sign-in code not sent (staging)". Sends events straight to Sentry's ingest
# endpoint for the courtbook-web project. It never calls the website, Supabase or any email service, so sign-in is not
# touched. Every event is marked tags test=synthetic, code=test, and carries no user, address or name.
#
# The key it needs is the PUBLIC client key (the DSN: Sentry → Settings → Projects → courtbook-web → Client Keys).
# It is public by design (it is in every browser bundle), but keep it out of chat and files anyway: give it to this
# script through the environment only. The script never prints it.
#
#   export SENTRY_DSN='https://<public key>@<ingest host>/<project id>'     (in the same Terminal window)
#   bash docs/release/sentry-n1-synthetic.sh negative    # step 1: two events that must NOT alert
#   bash docs/release/sentry-n1-synthetic.sh positive    # step 2, at least 5 minutes later: one event that MUST alert
set -u
mode="${1:-}"
case "$mode" in negative|positive) ;; *) echo "usage: $0 negative|positive"; exit 2 ;; esac
dsn="${SENTRY_DSN:-}"
[ -n "$dsn" ] || { echo "SENTRY_DSN is not set in this Terminal window (see the header). Nothing sent."; exit 2; }
# https://KEY@HOST/PROJECT
key=$(printf '%s' "$dsn" | sed -nE 's#^https://([0-9a-f]+)@([^/]+)/([0-9]+)$#\1#p')
host=$(printf '%s' "$dsn" | sed -nE 's#^https://([0-9a-f]+)@([^/]+)/([0-9]+)$#\2#p')
project=$(printf '%s' "$dsn" | sed -nE 's#^https://([0-9a-f]+)@([^/]+)/([0-9]+)$#\3#p')
[ -n "$key" ] && [ -n "$host" ] && [ -n "$project" ] || { echo "SENTRY_DSN does not look like https://<key>@<host>/<project id>. Nothing sent."; exit 2; }
case "$host" in *.sentry.io) ;; *) echo "The DSN host is not a sentry.io ingest host. Nothing sent."; exit 2 ;; esac

N1="auth: sign-in code could not be sent"
send() {  # <label> <message> <environment>
  local id now body code
  id=$(uuidgen 2>/dev/null | tr -d '-' | tr 'A-F' 'a-f'); [ -n "$id" ] || id=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
  now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  body=$(printf '%s\n%s\n%s\n' \
    "{\"event_id\":\"$id\",\"sent_at\":\"$now\"}" \
    '{"type":"event"}' \
    "{\"event_id\":\"$id\",\"timestamp\":\"$now\",\"platform\":\"javascript\",\"level\":\"error\",\"logger\":\"synthetic\",\"message\":{\"formatted\":\"$2\"},\"environment\":\"$3\",\"tags\":{\"area\":\"auth\",\"code\":\"test\",\"test\":\"synthetic\"}}")
  code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 20 --proto '=https' -X POST "https://$host/api/$project/envelope/" \
    -H 'Content-Type: application/x-sentry-envelope' \
    -H "X-Sentry-Auth: Sentry sentry_version=7, sentry_key=$key, sentry_client=matchslot-synthetic/1" \
    --data-binary "$body" 2>/dev/null) || code="no answer"
  echo "$(date '+%H:%M:%S')  $1: HTTP $code  (event $id)"
}

if [ "$mode" = negative ]; then
  send "negative 1: another auth message, environment staging" "auth: sign-in code could not be checked" staging
  send "negative 2: the N1 message, environment synthetic-negative (not staging)" "$N1" synthetic-negative
  cat <<'EOF'

Expected: both lines HTTP 200. Then wait 5 minutes:
- NO "N1 Sign-in code not sent (staging)" email arrives;
- Sentry → Issues (all environments) shows the two events, tagged test=synthetic.
If an N1 email arrives, the rule matches too much: stop and tell Claude. Do not run "positive" yet.
EOF
else
  send "positive: the N1 message, environment staging" "$N1" staging
  cat <<'EOF'

Expected: HTTP 200, then ONE email from Sentry for "N1 Sign-in code not sent (staging)" within about 5 minutes,
for an issue tagged test=synthetic. Running "positive" again within 30 minutes must NOT send a second email (throttle).
No email after 10 minutes: Sentry → Alerts → N1 → History, and tell Claude what it shows.
Leave the synthetic issues as they are; they are resolved only with your permission.
EOF
fi
