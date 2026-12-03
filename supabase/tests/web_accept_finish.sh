#!/usr/bin/env bash
# finishRun of the staging website acceptance (clean-up always attempted), without a database.
set -eu
cd "$(dirname "$0")/../.."
node supabase/tests/web_accept_finish.test.mjs
