#!/usr/bin/env bash
# Stage s11 (0156–0158, Main, 18 Dec): the push release's server side, on a copy of club090 at s9 with 0154–0158.
#   E1 submission: every administrator gets ONE notice (club_application_submitted, application_id); never the applicant
#      (an administrator who applies); a replayed submit adds none; a resubmission after "changes requested" adds one more
#   E2 a non-administrator never gets a submission notice, and nobody reads another account's notices
#   E3 decision emails are immutable: changes requested with reason R1, then the applicant renames the club and
#      resubmits, then MatchSlot approves; each queued email says what ITS decision said (club name, reason, revision)
#   E4 a pre-0157 queued decision email whose application moved on is closed, never sent with a later revision's details
#   E5 push: club application, submission and photo review notices are in category 'account'; the lock-screen text is
#      one of the five generic texts, for EVERY pushable kind; never a club name or reason
#   E6 push payload: a decision alert carries the application's id ('a') and, approved, the club's ('c'); a submission
#      alert carries 'a'; the body is the generic text
#   E7 section saves: set_club_location changes only the location, set_club_hours only the hours; a stale page's save
#      of one section cannot overwrite the other; a non-member is refused; the client-callable set is 288
#   E8 the schedule tick does nothing while push_delivery is off, and nothing without pg_net/Vault (here)
# CONTROL=nosnapshot  claim_decision_emails reads the application as it is now (as 0154) -> E3 must FAIL
# CONTROL=noadmins    no administrators' notice on submission (as 0156)                     -> E1 must FAIL
# CONTROL=sharedsave  set_club_location writes the hours the page last saw (stale)          -> E7 must FAIL
# CONTROL=leaky       the account text names the club                                       -> E5 must FAIL
# CONTROL=oldtick     0157's tick, the secret in the queued header (before 0158's fix)      -> E9b must FAIL
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/s11_push_events.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=s11_q; SRC=${SRC:-club090}
[ "$($PSQL -X -At -d $SRC -c "select shobj_description(oid, 'pg_database') from pg_database where datname = '$SRC'" 2>/dev/null)" = "club090 stage: s9 (0153 last)" ] \
  || { echo "needs $SRC at stage s9 (S9=1 bash supabase/tests/club090/build.sh)"; exit 2; }
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
for f in supabase/migrations/0154_*.sql supabase/migrations/0155_*.sql supabase/migrations/0156_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/s11.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/s11.err; exit 2; }
done
# E4's setup: a decision queued BEFORE 0157 (no snapshot), whose application then moves on
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
. supabase/tests/lib/mutate.sh
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]*\^' | tail -1; }
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
has() { echo "$1" | grep -q -- "$2"; }
jget() { echo "$1" | sed -n "s/.*\"$2\": *\"\{0,1\}\([^\",}]*\).*/\1/p"; }
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@s11.test', now()) returning id")
       db "update profiles set name = '$1', age_confirmed_at = now(), age_confirmed_via = 'web' where id = '$id'" >/dev/null; echo "$id"; }
TOWN=$(db "select id from towns where district_code = 'bsharri' order by name_en limit 1")
rev() { db "select revision from club_applications where id = '$1'"; }
save() { local d="$4"; if [ "$2" != null ]; then d="{\"revision\":$(rev "$2"),${d#\{}"; as "$1" "select club_application_save('$2', $3, '$d'::jsonb)"; else as "$1" "select club_application_save(null, $3, '$d'::jsonb)"; fi; }
newapp() { local who=$1 name=$2 r id
  r=$(save "$who" null 1 "{\"kind\":\"new_club\",\"country\":\"LB\",\"club_name\":\"$name\",\"sports\":[\"padel\"]}"); id=$(jget "$r" id)
  save "$who" "$id" 2 "{\"town_id\":\"$TOWN\",\"phone\":\"+961 6 555 111\"}" >/dev/null
  save "$who" "$id" 3 '{"applicant_name":"Rami K","applicant_phone":"+961 3 999 000","relationship":"owner","declaration":true}' >/dev/null; echo "$id"; }
submit() { as "$1" "select club_application_submit('$2', $(rev "$2"))"; }

ADM=$(mk admin1); ADM2=$(mk admin2); db "update profiles set roles = '{player,admin}' where id in ('$ADM', '$ADM2')" >/dev/null

# ---- E4 setup, at s10: a decision queued, then the application moves on (pre-0157 row, no snapshot)
P4=$(mk applicant4); A4=$(newapp "$P4" "Old Name Club"); submit "$P4" "$A4" >/dev/null
as "$ADM" "select admin_decide_club_application('$A4', 'request_changes', 'Add the club phone', $(rev "$A4"), null, null)" >/dev/null
save "$P4" "$A4" 1 '{"kind":"new_club","country":"LB","club_name":"New Name Club","sports":["padel"]}' >/dev/null
save "$P4" "$A4" 3 '{"applicant_name":"Rami K","applicant_phone":"+961 3 999 000","relationship":"owner","declaration":true}' >/dev/null; submit "$P4" "$A4" >/dev/null
# E4b setup: a decision queued before 0157 whose application has NOT moved on (still current: it may wait)
P5=$(mk applicant5); A5=$(newapp "$P5" "Current Club"); submit "$P5" "$A5" >/dev/null
as "$ADM" "select admin_decide_club_application('$A5', 'request_changes', 'Add the club phone', $(rev "$A5"), null, null)" >/dev/null
for f in supabase/migrations/0157_*.sql supabase/migrations/0158_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/s11.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/s11.err; exit 2; }
done
# CONTROL=oldtick: 0157's tick (the secret in the queued header) instead of 0158's -> E9b must FAIL
[ "${CONTROL:-}" = oldtick ] && { awk '/^create or replace function push_send_tick\(\)/,/^end \$\$;/' supabase/migrations/0157_*.sql \
  | $PSQL -X -q -d $T -v ON_ERROR_STOP=1 >/dev/null || { echo "control oldtick not applied"; exit 2; }
  [ "$(db "select prosrc like '%http_get%' and prosrc not like '%matchslot-push-send.%' from pg_proc where proname = 'push_send_tick'")" = t ] \
    && mut_ok "push_send_tick is 0157's (the secret in the header)"; }
# the 0157 postcheck's decision-email row, as staging will run it (that row alone: staging_meta is not here)
PC=$(grep "^union all select 'decision emails" supabase/live/c090_0157_postcheck.sql | sed 's/^union all //' \
     | $PSQL -X -At -d $T -F '|' -c "set default_transaction_read_only = on" -f - 2>&1)
[ "${CONTROL:-}" = nosnapshot ] && mutate_fn $T 'claim_decision_emails(integer)' "coalesce(u.snapshot->>'club_name', a.club_name," "coalesce(a.club_name, u.snapshot->>'club_name',"
[ "${CONTROL:-}" = noadmins ] && { db "drop trigger admin_notifications_notify_admins on admin_notifications" >/dev/null
  [ -z "$(db "select 1 from pg_trigger where tgname = 'admin_notifications_notify_admins'")" ] && mut_ok "trigger admin_notifications_notify_admins dropped (absent from pg_trigger)"; }
[ "${CONTROL:-}" = sharedsave ] && { db "create table stale_page as select * from clubs where false" >/dev/null
  mutate_fn $T 'set_club_location(uuid,text,uuid,numeric,numeric)' "  select * into c from clubs where id = p_club for update;" "  select * into c from stale_page where id = p_club; if not found then select * into c from clubs where id = p_club; end if;"; }
[ "${CONTROL:-}" = leaky ] && mutate_fn $T 'push_text(text,boolean)' "then 'You have an account update.'" "then 'Your club application changed.'"
mutation_required

# ---- E4
E4=$(db "select status || '|' || coalesce(last_error, '') from admin_notifications where application_id = '$A4' and kind = 'club_application_decision'")
ok "E4 a pre-0157 decision email whose application moved on (renamed, resubmitted) is closed, not sent with the new details" \
   "$( [ "$E4" = "dead|superseded_before_0157" ] && echo yes)" "$E4"
E5=$(db "select status from admin_notifications where application_id = '$A5' and kind = 'club_application_decision'")
ok "E4b a pre-0157 decision email still current stays pending (sent from the unchanged application); the 0157 postcheck row is OK with it" \
   "$( [ "$E5" = pending ] && echo "$PC" | grep -q '|stale 0, still current 1|OK$' && echo yes)" "$E5 | $PC"

# ---- E1, E2
P1=$(mk applicant1); A1=$(newapp "$P1" "Alpha Padel")
cnt() { db "select count(*) from notifications where kind = 'club_application_submitted' and application_id = '$1' and profile_id = '$2'"; }
submit "$P1" "$A1" >/dev/null; submit "$P1" "$A1" >/dev/null   # the second is a replay (same revision is stale: refused or replayed)
N1="$(cnt "$A1" "$ADM")/$(cnt "$A1" "$ADM2")/$(cnt "$A1" "$P1")"
as "$ADM" "select admin_decide_club_application('$A1', 'request_changes', 'Add a photo', $(rev "$A1"), null, null)" >/dev/null
submit "$P1" "$A1" >/dev/null
N2="$(cnt "$A1" "$ADM")/$(cnt "$A1" "$ADM2")"
AA=$(newapp "$ADM2" "Admin Own Club"); submit "$ADM2" "$AA" >/dev/null
N3="$(cnt "$AA" "$ADM2")/$(cnt "$AA" "$ADM")"
ok "E1 one notice per administrator per submission (1/1, none to the applicant), one more after a resubmission (2/2), none to an administrator for their own application" \
   "$( [ "$N1" = "1/1/0" ] && [ "$N2" = "2/2" ] && [ "$N3" = "0/1" ] && echo yes)" "$N1 then $N2, own $N3"
OTHER=$(mk player9)
E2a=$(db "select count(*) from notifications where kind = 'club_application_submitted' and profile_id in ('$P1', '$OTHER')")
E2b=$(as "$OTHER" "select count(*) from notifications where kind = 'club_application_submitted'")
E2c=$(as "$ADM" "select count(*) from notifications where kind = 'club_application_submitted' and profile_id <> '$ADM'")
ok "E2 no non-administrator gets a submission notice, and no one reads another account's notices" \
   "$( [ "$E2a/$E2b/$E2c" = "0/0/0" ] && echo yes)" "$E2a/$E2b/$E2c"

# ---- E3: each queued email says what its own decision said
P3=$(mk applicant3); A3=$(newapp "$P3" "Bravo Tennis"); submit "$P3" "$A3" >/dev/null
R3a=$(rev "$A3")
as "$ADM" "select admin_decide_club_application('$A3', 'request_changes', 'Show the opening hours', $R3a, null, null)" >/dev/null
save "$P3" "$A3" 1 '{"kind":"new_club","country":"LB","club_name":"Bravo Padel and Tennis","sports":["padel"]}' >/dev/null
save "$P3" "$A3" 3 '{"applicant_name":"Rami K","applicant_phone":"+961 3 999 000","relationship":"owner","declaration":true}' >/dev/null   # a renamed club re-declares
submit "$P3" "$A3" >/dev/null
as "$ADM" "select admin_decide_club_application('$A3', 'approve', '', $(rev "$A3"), 'club_phone_callback', null)" >/dev/null
db "update admin_notifications set next_attempt_at = now() - interval '1 minute' where application_id = '$A3'" >/dev/null
CL=$(db "select decision || '|' || revision || '|' || club_name || '|' || coalesce(reason, '-') || '|' || coalesce(club_slug, '-') from claim_decision_emails(50) where application_id = '$A3' order by revision")
FIRST=$(echo "$CL" | head -1); SECOND=$(echo "$CL" | tail -1)
ok "E3 the changes-requested email says the club name and reason of ITS revision; the approval email says the new name, with the club's link" \
   "$( [ "$FIRST" = "changes_requested|$R3a|Bravo Tennis|Show the opening hours|-" ] && echo "$SECOND" | grep -qE '^approved\|[0-9]+\|Bravo Padel and Tennis\|-\|[a-z0-9-]+$' && echo yes)" "$CL"

# ---- E5
TXT=$(db "select string_agg(distinct coalesce(push_text(k), 'NULL'), ' / ' order by coalesce(push_text(k), 'NULL')) from unnest(array['booking_confirmed','booking_changed','booking_cancelled','booking_cancelled_platform','join_request','join_accepted','join_declined','player_removed','player_left','player_joined','match_cancelled','match_full_waiting','booking_moved','booking_unlinked','court_resolved','court_lost','club_application','club_application_submitted','photo_approved','photo_declined']) k")
CAT=$(db "select string_agg(push_category(k), ',') from unnest(array['club_application','club_application_submitted','photo_approved','photo_declined']) k")
ok "E5 account kinds are pushable in category 'account'; every pushable kind's lock-screen text is one of the generic texts" \
   "$( [ "$CAT" = "account,account,account,account" ] && [ "$TXT" = "You have a booking update. / You have a game update. / You have an account update." ] && echo yes)" "$CAT; $TXT"

# ---- E6: payloads, through the real claim (a proven device per account, delivery on in this copy)
db "update app_settings set value = 'on' where key = 'push_delivery'" >/dev/null
regdev() { local s=$(db "select gen_random_uuid()") i=$(db "select gen_random_uuid()")
  $PSQL -X -At -q -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1'; set request.jwt.claims = '{\"sub\":\"$1\",\"role\":\"authenticated\",\"session_id\":\"$s\"}'" \
    -c "select register_push_device('$i', 'ExponentPushToken[s11-$(db "select left(md5(random()::text), 16)")]', 'android', '0.9.0 (4)', false, null)" >/dev/null; echo "$i"; }
D3=$(regdev "$P3"); DA=$(regdev "$ADM")
db "update push_devices set owner_since = now() - interval '1 hour', token_proven = true where installation in ('$D3', '$DA')" >/dev/null
db "select push_prepare(200)" >/dev/null
PAY=$(db "set role push_sender; select string_agg(body || '|' || (data->>'k') || '|' || coalesce(data->>'a', '-') || '|' || coalesce(data->>'c', '-'), E'\n' order by data->>'k', data->>'c' nulls first) from claim_push_work(100)")
APP_CLUB=$(db "select club_id from club_applications where id = '$A3'")
ok "E6 a decision alert carries the application ('a') and, approved, the club ('c'); a submission alert carries 'a'; the text is generic" \
   "$(echo "$PAY" | grep -qx "You have an account update.|club_application|$A3|-" && echo "$PAY" | grep -qx "You have an account update.|club_application|$A3|$APP_CLUB" \
      && echo "$PAY" | grep -qx "You have an account update.|club_application_submitted|$A3|-" && ! echo "$PAY" | grep -q "Bravo" && echo yes)" "$PAY"

# ---- E7: section saves
CLUB=$(db "select id from clubs where id = '$APP_CLUB'")
OWNER=$P3
before=$(db "select open_time || '|' || close_time || '|' || slot_minutes || '|' || hold_minutes || '|' || coalesce(location_url, '') || '|' || coalesce(town_id::text, '') from clubs where id = '$CLUB'")
[ "${CONTROL:-}" = sharedsave ] && db "insert into stale_page select * from clubs where id = '$CLUB'" >/dev/null   # the page loaded now
H=$(as "$OWNER" "select set_club_hours('$CLUB', '07:00', '23:00', 30, 60, 120, 6, 10, 14)")
L=$(as "$OWNER" "select set_club_location('$CLUB', 'https://maps.google.com/?q=34.2,35.6', '$TOWN', 34.2, 35.6)")
after=$(db "select open_time || '|' || close_time || '|' || slot_minutes || '|' || hold_minutes || '|' || coalesce(location_url, '') || '|' || coalesce(town_id::text, '') from clubs where id = '$CLUB'")
NO=$(as "$OTHER" "select set_club_hours('$CLUB', '06:00', '22:00', 30, 60, 120, 6, 10, 14)")
NO2=$(as "$OTHER" "select set_club_location('$CLUB', 'https://x', null, null, null)")
N288=$(db "select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f','p') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))")
ok "E7 hours then location, each from a page that loaded before the other was saved: both kept; a non-member is refused; 288 client functions" \
   "$( echo "$after" | grep -q '^07:00:00|23:00:00|30|10|https://maps.google.com/?q=34.2,35.6|' && has "$NO" forbidden && has "$NO2" forbidden && [ "$N288" = 288 ] && echo yes)" "$before -> $after; $NO / $NO2; $N288"

# ---- E8
db "update app_settings set value = 'off' where key = 'push_delivery'" >/dev/null
T1=$(db "select push_send_tick()"); db "update app_settings set value = 'on' where key = 'push_delivery'" >/dev/null; T2=$(db "select push_send_tick()")
T3=$(as "$OTHER" "select push_send_tick()")
ok "E8 the schedule tick: off while delivery is off; does nothing without pg_net and Vault; no client can call it" \
   "$( [ "$T1" = off ] && [ "$T2" = not_available ] && has "$T3" "permission denied" && echo yes)" "$T1 / $T2 / $T3"

# ---- E9: the tick's call, with stand-ins for pg_net and Vault (this test database has neither; staging's postcheck
#      proves the real schedule): no secrets -> not_configured; a URL that is not the sender route -> not_configured;
#      both right -> one GET to the route with a short-lived HMAC token (0158), never the secret, 'called'
db "create schema net; create table net.calls (url text, headers jsonb, timeout int);
    create function net.http_get(url text, headers jsonb, timeout_milliseconds int) returns bigint language sql as
      'insert into net.calls values (url, headers, timeout_milliseconds) returning 1::bigint';
    create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text)" >/dev/null
T4=$(db "select push_send_tick()")
SEC=s3cret-test-0123456789abcdef0123456789ab     # 40 characters (the tick refuses a secret under 32)
db "insert into vault.decrypted_secrets values ('push_send_url', 'https://evil.example/steal'), ('push_cron_secret', '$SEC')" >/dev/null
T5=$(db "select push_send_tick()")
db "update vault.decrypted_secrets set decrypted_secret = 'https://staging.matchslot.app/api/internal/push/send' where name = 'push_send_url'" >/dev/null
T6=$(db "select push_send_tick()")
CALLS=$(db "select count(*) || '|' || min(url) || '|' || min(timeout) from net.calls")
HDR=$(db "select headers->>'authorization' from net.calls")
# the website's own check (src/lib/push/tickToken.ts logic, Node's HMAC: an implementation independent of the SQL one)
vfy() { node -e '
  const [h, s] = process.argv.slice(1); const m = /^Bearer v1\.(\d{9,12})\.([0-9a-f]{64})$/.exec(h);
  if (!m) { console.log("malformed"); process.exit(); }
  const mac = require("crypto").createHmac("sha256", s).update("matchslot-push-send." + m[1]).digest("hex");
  console.log(mac === m[2] && Math.abs(Date.now() / 1000 - Number(m[1])) <= 120 ? "valid" : "invalid");' "$1" "$2"; }
V1=$(vfy "$HDR" "$SEC"); V0=$(vfy "$HDR" "another-secret-0123456789abcdef01234567")
ok "E9 the tick: not_configured without secrets, with a foreign URL or a short secret; with both, one GET to the sender route" \
   "$( [ "$T4/$T5/$T6" = "not_configured/not_configured/called" ] && [ "$CALLS" = "1|https://staging.matchslot.app/api/internal/push/send|55000" ] && echo yes)" "$T4/$T5/$T6; $CALLS"
ok "E9b 0158: the queued header is a fresh HMAC token the website accepts, never the secret (staging run #401: pg_net's queue is readable by PUBLIC on Supabase)" \
   "$( echo "$HDR" | grep -qF "$SEC" || { [ "$V1" = valid ] && [ "$V0" = invalid ] && echo yes; })" "$HDR | $V1 / $V0"
# a key longer than SHA-256's 64-byte block is hashed first (RFC 2104): the website must agree
LONG=$(printf 'L%.0s' $(seq 80))
db "update vault.decrypted_secrets set decrypted_secret = '$LONG' where name = 'push_cron_secret'; delete from net.calls" >/dev/null
db "select push_send_tick()" >/dev/null; HDR2=$(db "select headers->>'authorization' from net.calls")
ok "E9c an 80-character secret (longer than the HMAC block) gives a token the website accepts" "$( [ "$(vfy "$HDR2" "$LONG")" = valid ] && echo yes)" "$HDR2"

echo "summary: $pass PASS, $fail FAIL"
[ $fail = 0 ] && echo "S11 PUSH EVENTS: PASS" || echo "S11 PUSH EVENTS: FAIL"
exit $fail
