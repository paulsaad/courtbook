#!/usr/bin/env bash
# The CA certificate the live-database job trusts for sslmode=verify-full (live-db.yml sets PGSSLROOTCERT to it).
# Refuses unless the committed file is exactly the reviewed Supabase CA: one certificate, a CA (basicConstraints
# CA:TRUE, so never an individual server certificate), not expired, and its SHA-256 fingerprint equals the value
# pinned below. Reads one local file; connects to nothing.
#
# The file and the fingerprint come from Supabase → live project → Database Settings → SSL Configuration →
# Download certificate (prod-ca-2021.crt), added in one reviewed commit: the reviewer checks the fingerprint
# against that download. Until both are present, every live-db run is refused here (fail closed).
#
#   bash .github/scripts/live-ca-check.sh            (the workflow: committed file, pinned fingerprint)
#   CA_FILE=… EXPECTED_SHA256=… bash …/live-ca-check.sh   (tests only; the workflow passes neither)
set -euo pipefail
PINNED_SHA256="807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa"   # 64 hex characters, lower case, no colons — set in the reviewed commit that adds the file
file="${CA_FILE:-.github/certs/supabase-ca.crt}"
want="${EXPECTED_SHA256-$PINNED_SHA256}"
fail() { echo "::error::Supabase CA certificate: $* Nothing was done."; exit 1; }
[ -n "$want" ] || fail "no reviewed CA fingerprint is pinned yet (.github/scripts/live-ca-check.sh). Add the CA from Supabase → Database Settings → SSL Configuration in a reviewed commit."
[[ "$want" =~ ^[0-9a-f]{64}$ ]] || fail "the pinned fingerprint is not 64 lower-case hex characters."
[ -f "$file" ] || fail "$file is missing."
n=$(grep -c -- "-----BEGIN CERTIFICATE-----" "$file" || true)
[ "$n" = 1 ] || fail "$file must hold exactly one certificate (found $n)."
openssl x509 -in "$file" -noout >/dev/null 2>&1 || fail "$file is not a readable PEM certificate."
openssl x509 -in "$file" -noout -ext basicConstraints 2>/dev/null | grep -q "CA:TRUE" \
  || fail "$file is not a CA certificate (basicConstraints CA:TRUE). An individual server certificate is not accepted."
openssl x509 -in "$file" -noout -checkend 0 >/dev/null || fail "$file has expired."
got=$(openssl x509 -in "$file" -noout -fingerprint -sha256 | sed 's/.*=//; s/://g' | tr 'A-F' 'a-f')
[ "$got" = "$want" ] || fail "$file is not the reviewed CA (SHA-256 ${got:0:12}…, pinned ${want:0:12}…)."
echo "CA certificate: $(openssl x509 -in "$file" -noout -subject | sed 's/^subject=//'); SHA-256 $got; valid until $(openssl x509 -in "$file" -noout -enddate | sed 's/^notAfter=//')"
