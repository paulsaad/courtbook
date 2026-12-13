#!/usr/bin/env bash
# The 0.9.0 promotion manifest (proposal, WS5): each draft in the REVIEWED order (final stage of stage_plan.txt), the
# migration file name it would get (0136 onwards, in that order), its stage and its sha256. Prints a Markdown table.
# Changes nothing. `bash supabase/tests/club090/promotion_manifest.sh`
set -euo pipefail
cd "$(dirname "$0")/../../.."
plan=supabase/tests/club090/stage_plan.txt
final=$(grep -v '^#' $plan | tail -1 | cut -d' ' -f2-)
stage_of() { grep -v '^#' $plan | while read -r s files; do case " $files " in *" $1 "*) echo "$s"; break;; esac; done; }
echo "| # | Draft (supabase/drafts) | Proposed migration file | Stage | sha256 |"
echo "|---|---|---|---|---|"
i=136
for f in $final; do
  b=$(basename "$f" .sql); name=${b#*_}
  printf '| %d | `%s` | `%04d_%s.sql` | %s | `%s` |\n' $((i - 135)) "$b.sql" $i "$name" "$(stage_of "$f")" "$(sha256sum "$f" | cut -d' ' -f1)"
  i=$((i + 1))
done
