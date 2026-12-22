#!/usr/bin/env bash
# Draft 0169 language (22 Dec) on a copy of club090 (s9) with s10-s14 (0154-0165) and the draft applied. Local only.
#   L1 a signed-in person sets and clears their own language; only 'en' and 'ar' are accepted
#   L2 nobody else's language can be set through set_my_language; anonymous is refused
#   L3 push_languages and notice_languages answer the service role only (signed-in and anonymous: permission denied)
#   L4 they answer only for people who chose a language; a device or notice of someone who never chose is absent
#   L5 the draft changes no existing function: claim_push_work and claim_notifications_to_email are byte for byte as before
#   PSQL="sudo -u postgres psql" bash supabase/tests/language/language097.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=lang097; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(CONTEXT|PL/pgSQL)' | tail -1; }
anon() { $PSQL -X -At -q -d $T -c "set role anon" -c "$1" 2>&1 | sed 's/^ERROR: *//' | tail -1; }
svc() { $PSQL -X -At -q -d $T -c "set role service_role" -c "$1" 2>&1 | tail -3; }
db "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-5]_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/lang097.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/lang097.err; exit 2; }
done
BEFORE=$(db "select md5(string_agg(pg_get_functiondef(oid)::text, '' order by proname)) from pg_proc where proname in ('claim_push_work', 'claim_notifications_to_email')")
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f supabase/drafts/097-language/0169_language.sql >/dev/null 2>/tmp/lang097.err || { echo "0169 did not apply"; grep -m3 ERROR /tmp/lang097.err; exit 2; }
AFTER=$(db "select md5(string_agg(pg_get_functiondef(oid)::text, '' order by proname)) from pg_proc where proname in ('claim_push_work', 'claim_notifications_to_email')")
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
A=$(db "insert into auth.users (id, email) values (gen_random_uuid(), 'lang-a@example.test') returning id")
B=$(db "insert into auth.users (id, email) values (gen_random_uuid(), 'lang-b@example.test') returning id")

as "$A" "select set_my_language('ar')" >/dev/null; L1a=$(db "select language from profiles where id = '$A'")
BAD=$(as "$A" "select set_my_language('fr')")
as "$A" "select set_my_language(null)" >/dev/null; L1b=$(db "select coalesce(language, 'none') from profiles where id = '$A'")
as "$A" "select set_my_language('ar')" >/dev/null
ok "L1 own language set (ar), cleared (none), 'fr' refused" "$( [ "$L1a" = ar ] && [ "$L1b" = none ] && echo "$BAD" | grep -q language_invalid && echo yes)" "$L1a | $L1b | $BAD"

L2=$(db "select coalesce(language, 'none') from profiles where id = '$B'"); AN=$(anon "select set_my_language('ar')")
ok "L2 the call changes only the caller's row; anonymous refused" "$( [ "$L2" = none ] && echo "$AN" | grep -q "permission denied" && echo yes)" "$L2 | $AN"

P1=$(as "$A" "select * from push_languages(array['ExponentPushToken[x]'])"); P2=$(anon "select * from notice_languages(array[gen_random_uuid()])")
P3=$(as "$A" "select * from notice_languages(array[gen_random_uuid()])")
ok "L3 the lookups refuse signed-in and anonymous callers" "$(echo "$P1" | grep -q 'permission denied' && echo "$P2" | grep -q 'permission denied' && echo "$P3" | grep -q 'permission denied' && echo yes)" "$P1 | $P2 | $P3"

NA=$(db "insert into notifications (profile_id, kind, body) values ('$A', 'booking_confirmed', 'x') returning id" 2>&1 | head -1)
NB=$(db "insert into notifications (profile_id, kind, body) values ('$B', 'booking_confirmed', 'x') returning id" 2>&1 | head -1)
L4=$(svc "select string_agg(n.id::text || '=' || n.language, ',') from notice_languages(array['$NA', '$NB']::uuid[]) n")
ok "L4 only people who chose a language are answered (A ar; B absent)" "$( [ "$L4" = "$NA=ar" ] && echo yes)" "$L4 | $NA | $NB"

ok "L5 claim_push_work and claim_notifications_to_email unchanged" "$( [ -n "$BEFORE" ] && [ "$BEFORE" = "$AFTER" ] && echo yes)" "$BEFORE $AFTER"
echo "language 0169 (draft): $pass passed, $fail failed"
[ $fail = 0 ]
