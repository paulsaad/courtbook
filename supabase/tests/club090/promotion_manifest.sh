#!/usr/bin/env bash
# The 0.9.0 promotion manifest (proposal, WS5): each draft in the REVIEWED order (final stage of stage_plan.txt), the
# migration file name it would get (0136 onwards, in that order), its stage and its sha256. Prints a Markdown table.
# Changes nothing. `bash supabase/tests/club090/promotion_manifest.sh`
# WS12 (16 Dec night): the promotion is done; each draft is read as its numbered file (draft_map.sh), which also checks
# the file is byte for byte the reviewed one. Before, sha256sum of a removed draft failed silently inside printf.
set -euo pipefail
cd "$(dirname "$0")/../../.."
plan=supabase/tests/club090/stage_plan.txt
final=$(grep -v '^#' $plan | tail -1 | cut -d' ' -f2-)
stage_of() { grep -v '^#' $plan | while read -r s files; do case " $files " in *" $1 "*) echo "$s"; break;; esac; done; }
echo "| # | Draft (supabase/drafts) | Proposed migration file | Stage | sha256 |"
echo "|---|---|---|---|---|"
. supabase/tests/club090/draft_map.sh
i=136
for f in $final; do
  b=$(basename "$f" .sql); name=${b#*_}; num=$(draft_file "$f") || exit 3
  [ "$(basename "$num")" = "$(printf '%04d_%s.sql' $i "$name")" ] || { echo "order differs at $i: $num"; exit 1; }
  printf '| %d | `%s` | `%s` | %s | `%s` |\n' $((i - 135)) "$b.sql" "$(basename "$num")" "$(stage_of "$f")" "$(sha256sum "$num" | cut -d' ' -f1)"
  i=$((i + 1))
done
