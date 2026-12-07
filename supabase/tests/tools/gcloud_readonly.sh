#!/usr/bin/env bash
# WS10: the Google Cloud read-only check, tested offline with a fake gcloud (no network, no account).
exec bash "$(dirname "$0")/../../../tools/gcloud/test-readonly-check.sh"
