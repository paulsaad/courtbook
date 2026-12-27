#!/usr/bin/env bash
# DRAFT push language (Paul's M18, 27 Dec): Arabic lock-screen text for phones whose app shows Arabic.
#   P1 the six fixed sentences: English unchanged; Arabic for 'ar'; anything else falls back to English
#   P2 set_push_language: the device's own account only (another account changes nothing and learns nothing); 'en'/'ar'
#      only; signed out refused; default 'en' (older apps)
#   P3 claim_push_work hands the device's language to push_text for alerts and chat; still no names or content
#   P4 grants: push_text(…, lang) internal; set_push_language for signed-in users only
# Scratch copy of S17-state template (SRC, default s17stg) + the draft. LOCAL / CI.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=push125; SRC=${SRC:-s17stg}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f supabase/drafts/125-push-language/push_language.sql >/dev/null || { echo "draft did not apply"; exit 2; }
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false), set_config('request.jwt.claims', json_build_object('sub', '$1')::text, false)" -c "$2" 2>&1 | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(CONTEXT|PL/pgSQL)' | tail -1; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
mk() { db "insert into auth.users (id, email) values (gen_random_uuid(), '$1@p125.test') returning id"; }

EN=$(db "select string_agg(coalesce(push_text(k, g, 'en'), '-'), '|' order by k, g) from (values ('chat', false), ('chat', true), ('booking_confirmed', false), ('join_request', false), ('lesson_update', false), ('lesson_message', false), ('coach_application', false)) v(k, g)")
OLD=$(db "select string_agg(coalesce(push_text(k, g), '-'), '|' order by k, g) from (values ('chat', false), ('chat', true), ('booking_confirmed', false), ('join_request', false), ('lesson_update', false), ('lesson_message', false), ('coach_application', false)) v(k, g)")
AR=$(db "select string_agg(coalesce(push_text(k, g, 'ar'), '-'), '|' order by k, g) from (values ('chat', false), ('chat', true), ('booking_confirmed', false), ('join_request', false), ('lesson_update', false), ('lesson_message', false), ('coach_application', false)) v(k, g)")
XX=$(db "select push_text('booking_confirmed', false, 'fr')")
ok "P1 English unchanged; Arabic for every category; another value falls back to English" \
  "$( [ "$EN" = "$OLD" ] && ! echo "$AR" | grep -q '[A-Za-z-]' && [ "$XX" = "You have a booking update." ] && [ "$(db "select push_text('not_pushed', false, 'ar') is null")" = t ] && echo yes)" "$AR | $XX"

A=$(mk a); B=$(mk b)
I=$(db "insert into push_devices (installation, profile_id, secret_hash, binding_id, token, platform) values (gen_random_uuid(), '$A', '\\x00', gen_random_uuid(), 'ExponentPushToken[p125abcdef]', 'android') returning installation")
D0=$(db "select lang from push_devices where installation = '$I'")
R1=$(as "$B" "select set_push_language('$I', 'ar')"); L1=$(db "select lang from push_devices where installation = '$I'")
R2=$(as "$A" "select set_push_language('$I', 'ar')"); L2=$(db "select lang from push_devices where installation = '$I'")
R3=$(as "$A" "select set_push_language('$I', 'fr')")
R4=$($PSQL -X -At -q -d $T -c "set role anon" -c "select set_push_language('$I', 'en')" 2>&1 | tail -1)
ok "P2 default en; another account: false, unchanged; own account: ar; 'fr' refused; anon refused" \
  "$( [ "$D0" = en ] && [ "$R1" = f ] && [ "$L1" = en ] && [ "$R2" = t ] && [ "$L2" = ar ] && echo "$R3" | grep -q invalid_language && echo "$R4" | grep -qi 'permission denied' && echo yes)" "$D0 | $R1/$L1 | $R2/$L2 | $R3 | $R4"

SRCF=$(db "select prosrc from pg_proc where oid = 'claim_push_work(integer)'::regprocedure")
ok "P3 claim_push_work passes the device's language for alerts and chat (and nothing new in the payload)" \
  "$(echo "$SRCF" | grep -q "push_text(n.kind, false, d.lang)" && echo "$SRCF" | grep -q "push_text('chat', coalesce(u.n, 1) > 1, d.lang)" && [ "$(echo "$SRCF" | grep -c "jsonb_build_object")" = "$(db "select 1" >/dev/null; $PSQL -X -At -q -d $SRC -c "select prosrc from pg_proc where oid = 'claim_push_work(integer)'::regprocedure" | grep -c "jsonb_build_object")" ] && echo yes)" "-"

# P5 end to end, local only (the switch is set here in a scratch copy; never on staging): two phones of the SAME account,
# one in Arabic, one in English; one notice → each phone's text is in its own language; another account's phone gets
# nothing; the payload carries no names or content
db "insert into app_settings (key, value) values ('push_delivery', 'on') on conflict (key) do update set value = 'on'" >/dev/null
OTHER=$(mk other); IA=$(db "insert into push_devices (installation, profile_id, secret_hash, binding_id, token, platform, owner_since, token_proven, lang) values (gen_random_uuid(), '$A', '\x00', gen_random_uuid(), 'ExponentPushToken[arphoneabcdef]', 'android', now() - interval '1 hour', true, 'ar') returning installation")
IE=$(db "insert into push_devices (installation, profile_id, secret_hash, binding_id, token, platform, owner_since, token_proven, lang) values (gen_random_uuid(), '$A', '\x00', gen_random_uuid(), 'ExponentPushToken[enphoneabcdef]', 'ios', now() - interval '1 hour', true, 'en') returning installation")
IO=$(db "insert into push_devices (installation, profile_id, secret_hash, binding_id, token, platform, owner_since, token_proven) values (gen_random_uuid(), '$OTHER', '\x00', gen_random_uuid(), 'ExponentPushToken[otherphoneab]', 'android', now() - interval '1 hour', true) returning installation")
db "insert into notifications (profile_id, kind, actor_id, body) values ('$A', 'lesson_update', '$B', 'Your lesson with player19 moved')" >/dev/null
db "select push_prepare(100)" >/dev/null
OUT=$(db "select token || '=' || body || '|' || title || '|' || coalesce(data::text, '') from claim_push_work(50) order by token")
ok "P5 one notice, two phones of one account: Arabic on the Arabic phone, English on the other; nothing to another account; no names" \
  "$(echo "$OUT" | grep -q 'arphoneabcdef\]=لديك تحديث بشأن درسك\.' && echo "$OUT" | grep -q 'enphoneabcdef\]=You have a lesson update\.' && ! echo "$OUT" | grep -q otherphone && ! echo "$OUT" | grep -qi 'player19\|moved' && echo yes)" "$OUT"

G=$(db "select has_function_privilege('authenticated', 'push_text(text,boolean,text)', 'execute')::text || has_function_privilege('anon', 'set_push_language(uuid,text)', 'execute')::text || has_function_privilege('authenticated', 'set_push_language(uuid,text)', 'execute')::text")
ok "P4 grants: push_text internal; set_push_language signed-in only" "$( [ "$G" = falsefalsetrue ] && echo yes)" "$G"
echo "push language (draft): $pass passed, $fail failed"
[ $fail = 0 ]
