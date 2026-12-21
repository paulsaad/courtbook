#!/usr/bin/env bash
# Local word-filter test for DECISIONS-097 F1-F7 (no staging or production database; nothing is loaded anywhere).
# Runs every case in filter-cases-097.tsv twice against the 106 reviewed terms (message-filter-draft.md):
#   now       today's rule, exactly 0074's message_has_blocked_term (whole word or phrase, lower case only)
#   proposed  the same rule after normalisation F3 of both message and term: Arabic tatweel and diacritics removed,
#             أ إ آ -> ا, ى -> ي, ة -> ه, runs of 3 or more of the same letter -> one; digits never mapped
# and prints every case whose result differs from its expected value, per group. Exit 1 if any differs.
#   PSQL="psql" bash docs/moderation/check-filter-097.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
PSQL=${PSQL:-psql}; DB=filter_097_check
work=$(mktemp -d); trap 'rm -rf "$work"; $PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null 2>&1 || true' EXIT
chmod 755 "$work"
awk '/^## The 106 candidate terms/{on=1; next} on && /^## /{on=0}
     on && /^### /{lang=$0; sub(/^### [^(]*\(/,"",lang); sub(/\).*/,"",lang)}
     on && /^```text$/{inblock=1; next} on && /^```$/{inblock=0; next}
     on && inblock && NF {print lang "\t" $0}' "$here/message-filter-draft.md" > "$work/terms.tsv"
grep -v '^#' "$here/filter-cases-097.tsv" | tail -n +2 | grep -v '^$' > "$work/cases.tsv"
# the 30 Nov regression cases (filter-cases.tsv) too: their expected value holds for both rules
grep -v '^#' "$here/filter-cases.tsv" | grep -v '^$' | awk -F'\t' '{print $1 "\t" $1 "\t30nov\t" $2 "\t"}' >> "$work/cases.tsv"
chmod 644 "$work"/*.tsv
[ "$(wc -l < "$work/terms.tsv")" -eq 106 ] || { echo "FAIL: expected 106 terms"; exit 1; }
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB encoding 'UTF8' template template0" >/dev/null
$PSQL -q -v ON_ERROR_STOP=1 -d $DB <<SQL
create table blocked_terms (term text primary key, lang text);
create function pat(t text) returns text language sql immutable as \$\$
  select '(^|[^[:alnum:]])' || regexp_replace(t, '([.*+?^\${}()|\[\]\\\\])', '\\\\\1', 'g') || '(\$|[^[:alnum:]])' \$\$;
-- today's rule (0074)
create function now_blocked(p text) returns boolean language sql stable as \$\$
  select exists (select 1 from blocked_terms t where lower(p) ~ pat(t.term)) \$\$;
-- proposed F3
create function norm(p text) returns text language sql immutable as \$\$
  select regexp_replace(
           translate(regexp_replace(lower(p), '[\u0640\u064B-\u065F\u0670]', '', 'g'), 'أإآىة', 'ااايه'),
           '([^[:digit:][:space:]])\1{2,}', '\1', 'g') \$\$;
create function proposed_blocked(p text) returns boolean language sql stable as \$\$
  select exists (select 1 from blocked_terms t where norm(p) ~ pat(norm(t.term))) \$\$;
\copy blocked_terms(lang, term) from '$work/terms.tsv'
create temp table c(now_expected text, proposed_expected text, grp text, body text, note text);
\copy c from '$work/cases.tsv'
\pset footer off
select grp as "group", count(*) as cases,
       count(*) filter (where (now_expected = 'blocked') = now_blocked(body)) as now_ok,
       count(*) filter (where (proposed_expected = 'blocked') = proposed_blocked(body)) as proposed_ok
  from c group by grp order by grp;
select 'DIFFERS' as result, grp, body, now_expected, now_blocked(body) as now_blocked, proposed_expected, proposed_blocked(body) as proposed_blocked
  from c where (now_expected = 'blocked') <> now_blocked(body) or (proposed_expected = 'blocked') <> proposed_blocked(body);
do \$\$ begin
  if exists (select 1 from c where (now_expected = 'blocked') <> now_blocked(body) or (proposed_expected = 'blocked') <> proposed_blocked(body)) then
    raise exception 'some cases differ from their expected value (listed above)'; end if; end \$\$;
SQL
echo "all $(wc -l < "$work/cases.tsv") cases as expected, today's rule and the proposed normalisation"
