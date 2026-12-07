#!/usr/bin/env bash
# SUPERSEDED (8 Dec). This check read with `2>/dev/null`, so a refused or failed read could print as "none" or
# "NOT enabled", and it had no time limits. Use the one read-only check instead (rev 2, PR "Google Cloud read-only
# check rev 2"): tools/gcloud/readonly-check.sh, pasted from docs/photos/GCLOUD-READONLY-CHECK.md. It compares Google
# Cloud with the configuration verified on 7 Dec, never prompts, bounds every call and reports failed reads as
# NOT VERIFIED. deploy.sh keeps its own preconditions (it stops at the first one that does not hold).
echo "ops/gcp/check.sh is superseded: use tools/gcloud/readonly-check.sh (docs/photos/GCLOUD-READONLY-CHECK.md)" >&2
exit 2
