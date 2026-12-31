#!/usr/bin/env bash
# Local check of the message-filter draft (no staging or production database): the candidate list in
# message-filter-draft.md has exactly 106 valid terms, and every case in filter-cases.tsv gives the expected result
# with the exact matching rule of migration 0074. Needs a local Postgres (psql as a superuser, or PSQL="sudo -u postgres psql").
#   bash docs/moderation/check-filter-draft.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
PSQL=${PSQL:-psql}
work=$(mktemp -d); trap 'rm -rf "$work"; $PSQL -q -d postgres -c "drop database if exists filter_draft_check" >/dev/null 2>&1 || true' EXIT
chmod 755 "$work"
# terms: the lines of the fenced blocks under "The 106 candidate terms", with their language from the heading
awk '/^## The 106 candidate terms/{on=1; next} on && /^## /{on=0}
     on && /^### /{lang=$0; sub(/^### [^(]*\(/,"",lang); sub(/\).*/,"",lang)}
     on && /^```text$/{inblock=1; next} on && /^```$/{inblock=0; next}
     on && inblock && NF {print lang "\t" $0}' "$here/message-filter-draft.md" > "$work/terms.tsv"
grep -v '^#' "$here/filter-cases.tsv" | grep -v '^$' > "$work/cases.tsv"
chmod 644 "$work"/*.tsv
n=$(wc -l < "$work/terms.tsv"); u=$(cut -f2 "$work/terms.tsv" | sort -u | wc -l)
echo "terms: $n (unique $u)"
[ "$n" -eq 106 ] && [ "$u" -eq 106 ] || { echo "FAIL: expected exactly 106 unique terms"; exit 1; }
$PSQL -q -d postgres -c "drop database if exists filter_draft_check" -c "create database filter_draft_check" >/dev/null
$PSQL -q -v ON_ERROR_STOP=1 -d filter_draft_check <<SQL
create table blocked_terms (term text primary key check (term = lower(term) and char_length(term) between 2 and 60), lang text);
create function message_has_blocked_term(p_body text) returns boolean language sql stable as \$\$
  select exists (select 1 from blocked_terms t
    where lower(p_body) ~ ('(^|[^[:alnum:]])' || regexp_replace(t.term, '([.*+?^\${}()|\[\]\\\\])', '\\\\\1', 'g') || '(\$|[^[:alnum:]])'));
\$\$;
\copy blocked_terms(lang, term) from '$work/terms.tsv'
create temp table c(expected text, body text);
\copy c(expected, body) from '$work/cases.tsv'
\pset footer off
select 'FAIL' as result, expected, body from c where (expected = 'blocked') <> message_has_blocked_term(body);
select count(*) filter (where (expected = 'blocked') = message_has_blocked_term(body)) || '/' || count(*) as correct from c;
do \$\$ begin
  if exists (select 1 from c where (expected = 'blocked') <> message_has_blocked_term(body)) then
    raise exception 'some cases gave the wrong result (listed above)';
  end if;
end \$\$;
SQL
echo "all cases correct"
