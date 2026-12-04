#!/usr/bin/env bash
# 0104 (MatchSlot player texts) on scratch databases. LOCAL ONLY / CI.
#   PSQL="sudo -u postgres psql" bash supabase/tests/rebrand/matchslot_texts.sh
# T1  0104 changes exactly three functions' source (push_text, resolve_court, blocks_direct_insert_refused) and nothing
#     else in the schema fingerprint (functions, policies, columns, grants, constraints, triggers).
# T2  after 0104 no function source says CourtBook outside comments, and the three say MatchSlot.
# T3  grants and SECURITY DEFINER / search_path of the three are unchanged.
# T4  behaviour: the notification fallback text, and the outdated-staff-page refusal, now name MatchSlot.
# T5  the undo (supabase/rollback/0104_down.sql) restores 0102 exactly (fingerprint identical), and 0104 applies again.
# CONTROL=1: 0104 is replaced by a copy that also changes an advisory-lock key: T1 must fail.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
UP=supabase/migrations/0104_matchslot_player_texts.sql; DOWN=supabase/rollback/0104_down.sql
A=courtbook_rb_before; B=courtbook_rb_after
if [[ -n "${CONTROL:-}" ]]; then
  cp "$UP" /tmp/0104_control.sql
  printf '\n%s\n' "create or replace function public.rebrand_control_extra() returns int language sql as \$\$ select 1 \$\$;" >> /tmp/0104_control.sql
  UP=/tmp/0104_control.sql
fi
build() {
  $PSQL -q -d postgres -c "drop database if exists $1" -c "create database $1" >/dev/null || exit 2
  $PSQL -q -d $1 -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
  for f in $(ls supabase/migrations/*.sql | sort | awk -F/ '$NF < "0104"'); do
    $PSQL -q -d $1 -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>&1 || { echo "BUILD FAILED: $f"; exit 2; }
  done
  $PSQL -q -d $1 -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null || exit 2
}
apply() { $PSQL -q -d $1 -v ON_ERROR_STOP=1 -1 -f "$2" 2>&1 | grep -E "ERROR" | sed 's/^.*ERROR:  //'; }
fp() { $PSQL -d $1 -X -At -v ON_ERROR_STOP=1 -f supabase/tests/schema_fingerprint.sql 2>&1 | sort; }
build $A; build $B
trap '$PSQL -q -d postgres -c "drop database if exists $A" -c "drop database if exists $B" >/dev/null' EXIT
status=0; ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; [ -n "${2:-}" ] && echo "$2" | head -20 | sed 's/^/     /'; status=1; }
q() { $PSQL -d $1 -X -At -v ON_ERROR_STOP=1 -c "$2" 2>&1; }
THREE="'push_text','resolve_court','blocks_direct_insert_refused'"
before=$(fp $A); acl_before=$(q $A "select proname || ' ' || array_to_string(proacl, ',') || ' ' || prosecdef || ' ' || coalesce(array_to_string(proconfig, ','), '') from pg_proc where pronamespace = 'public'::regnamespace and proname in ($THREE) order by 1")
r=$(apply $B $UP); [ -z "$r" ] || bad "0104 applies" "$r"
after=$(fp $B)
changed=$(diff <(echo "$before") <(echo "$after") | grep '^[<>]' | sed 's/^[<>] //; s/ [0-9a-f]*$//' | sort -u)
expected=$(echo "$before" | grep -E '^FP function (blocks_direct_insert_refused|push_text|resolve_court)\(' | sed 's/ [0-9a-f]*$//' | sort -u)
[ "$changed" = "$expected" ] && ok "T1 0104 changes exactly the three functions' source, nothing else in the fingerprint ($(echo "$after" | wc -l) items compared)" || bad "T1 unexpected fingerprint changes" "$changed"
left=$(q $B "select proname from pg_proc where pronamespace = 'public'::regnamespace and regexp_replace(prosrc, '--[^\n]*', '', 'g') like '%CourtBook%' order by 1")
three=$(q $B "select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ($THREE) and prosrc like '%MatchSlot%'")
[ -z "$left" ] && [ "$three" = 3 ] && ok "T2 no function source names CourtBook outside comments; the three name MatchSlot" || bad "T2" "left: $left / with MatchSlot: $three"
acl_after=$(q $B "select proname || ' ' || array_to_string(proacl, ',') || ' ' || prosecdef || ' ' || coalesce(array_to_string(proconfig, ','), '') from pg_proc where pronamespace = 'public'::regnamespace and proname in ($THREE) order by 1")
[ "$acl_before" = "$acl_after" ] && ok "T3 grants, SECURITY DEFINER and search_path of the three unchanged" || bad "T3" "$(diff <(echo "$acl_before") <(echo "$acl_after"))"
U=a0000000-0000-0000-0000-0000000000b1
r=$(printf '%s\n' "begin;" "insert into auth.users (id, phone) values ('$U', '+96199');" \
  "insert into notifications (profile_id, kind, body) values ('$U', 'join_request', 'x') returning null;" \
  "select title || ' | ' || body from push_text((select id from notifications where profile_id = '$U'));" "rollback;" | $PSQL -d $B -X -q -At 2>&1 | grep -v '^$' | tail -1)
[ "$r" = "MatchSlot | Open MatchSlot for details." ] && ok "T4a a notification without a game gets the push text: $r" || bad "T4a" "$r"
r=$(printf '%s\n' "\\set VERBOSITY terse" "begin;" "set local role authenticated;" "insert into blocks (club_id, court_id, start_at, end_at) select c.club_id, c.id, now() + interval '1 day', now() + interval '1 day 1 hour' from courts c limit 1;" "rollback;" | $PSQL -d $B -X -q -At 2>&1)
# with 0103 (#170) the direct insert is refused before the trigger runs (permission denied); without it the trigger
# refuses it naming MatchSlot. Either way nothing is written; the trigger's own text is checked in T4c.
{ echo "$r" | grep -q "MatchSlot has been updated. Reload the page, then block the time again." || echo "$r" | grep -q "permission denied for table blocks"; } \
  && ok "T4b an outdated staff page inserting a block directly is refused (by the MatchSlot trigger, or by 0103's rights)" || bad "T4b" "$r"
r=$($PSQL -d $B -X -q -At -c "select position('MatchSlot has been updated. Reload the page, then block the time again.' in prosrc) > 0 from pg_proc where proname = 'blocks_direct_insert_refused'")
[ "$r" = t ] && ok "T4c the trigger's refusal names MatchSlot" || bad "T4c" "$r"
r=$(apply $B $DOWN); [ -z "$r" ] || bad "T5 the undo applies" "$r"
[ "$(fp $B)" = "$before" ] && ok "T5a the undo restores the 0102 schema exactly" || bad "T5a" "$(diff <(echo "$before") <(fp $B) | head)"
r=$(apply $B $UP); [ -z "$r" ] && [ "$(fp $B)" = "$after" ] && ok "T5b 0104 applies again after the undo, with the same result" || bad "T5b" "$r"
exit $status
