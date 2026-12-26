#!/usr/bin/env bash
# Rendered-text Arabic audit: the full jest suite with the recorder (setup.ts), then the report.
set -euo pipefail
cd "$(dirname "$0")/../.."
out="$(mktemp -t arabic-audit.XXXXXX)"
AUDIT_AR="$out" npx jest --silent --config scripts/arabic-audit/jest.config.js "$@" >/dev/null 2>&1 || true
node scripts/arabic-audit/report.mjs "$out"
