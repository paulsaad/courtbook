#!/usr/bin/env bash
# Photo lifecycle with real synthetic image files (needs python3 + Pillow). Local only; nothing is uploaded anywhere.
set -eu
cd "$(dirname "$0")/../.."
python3 e2e/photos/make_fixtures.py "${PHOTO_FIXTURES:-/tmp/matchslot-photo-fixtures}" >/dev/null
npx jest --forceExit --testPathIgnorePatterns '/node_modules/' --roots="$PWD/e2e/photos" --testRegex "photoLifecycle\\.test\\.ts$" "$@"
