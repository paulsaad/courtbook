#!/usr/bin/env bash
# The website and the app must enforce ONE payment page rule (Aux, 8 Dec). Compares the code of
# src/lib/payments/paymentPage.ts and mobile/lib/paymentPage.ts from `export const MAX_PAGE_URL` to the end (the
# header comments may differ). Exit 0 identical, 1 different, 2 a copy is missing.
set -u
cd "$(dirname "$0")/.."
a=src/lib/payments/paymentPage.ts; b=mobile/lib/paymentPage.ts
for f in "$a" "$b"; do [ -f "$f" ] || { echo "MISSING $f"; exit 2; }; done
body() { sed -n '/^export const MAX_PAGE_URL/,$p' "$1"; }
if diff <(body "$a") <(body "$b") >/dev/null; then echo "payment page rule: website and app IDENTICAL"; exit 0; fi
echo "payment page rule: website and app DIFFER"; diff <(body "$a") <(body "$b"); exit 1
