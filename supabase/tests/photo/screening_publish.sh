#!/usr/bin/env bash
# #222, migration 0117: claim, rules, removal epoch, publication, retirement of pre-approval, reported-photo notice and
# the daily cap, on a scratch copy of courtbook_test (run.sh builds it with 0117). LOCAL ONLY.
# DRAFT=<file>: applied over 0117 (mutation controls).
#   PSQL="sudo -u postgres psql" bash supabase/tests/photo/screening_publish.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_screening_publish; DRAFT=${DRAFT:-}
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null 2>&1 \
  || { echo "could not make the scratch copy (run run.sh first)"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_screening_publish" >/dev/null 2>&1' EXIT
$PSQL -q -d $T -X -At -c "select 1 from pg_proc where proname = 'publish_player_photo'" | grep -q 1 || { echo "0117 is not in courtbook_test (run run.sh on this branch)"; exit 2; }
[ -z "$DRAFT" ] || $PSQL -q -d $T -X -v ON_ERROR_STOP=1 -f "$DRAFT" >/dev/null 2>&1 || { echo "the control does not apply"; exit 2; }

P=22222222-2222-2222-2222-222222222222; OTHER=11111111-1111-1111-1111-111111111111; ADMIN=33333333-3333-3333-3333-333333333333
IMG="decode('52494646' || '00000000' || '57454250' || repeat('ab', 60), 'hex')"
q()   { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
as()  { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role authenticated; set request.jwt.claim.sub = '$1'" -c "$2" 2>&1; }
svc() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role service_role; set request.jwt.claim.sub = ''" -c "$1" 2>&1; }
raw_claim() { svc "select claim_photo_screening('$P')"; }
claim()   { q "delete from player_photo_uploads where profile_id = '$P'" >/dev/null; raw_claim; }   # the hourly limit has its own check (L1)
publish() { svc "select publish_player_photo('$P', $1, $IMG, 256, 256)"; }
photo()   { q "select coalesce((select version::text from player_photos where profile_id = '$P'), 'none')"; }
status=0; n=0
ok()  { n=$((n + 1)); echo "ok   $1"; }
bad() { n=$((n + 1)); echo "FAIL $1${2:+: $2}"; status=1; }
expect() { [ "$2" = "$3" ] && ok "$1" || bad "$1" "wanted [$3], got [$2]"; }
has() { echo "$2" | grep -q -- "$3" && ok "$1" || bad "$1" "wanted '$3' in [$2]"; }

for s in "delete from player_photos" "delete from player_photo_pending" "delete from player_photo_uploads" "delete from notifications" \
         "update profiles set photo_rules_accepted_at = null" "insert into photo_moderators (profile_id) values ('$ADMIN') on conflict do nothing"; do
  r=$(q "$s") || { echo "setup failed: $s: $r"; exit 2; }
done

echo "== the rules, once, before anything is sent"
has "R1 no rules accepted: the claim refuses before counting an attempt" "$(claim)" "rules_not_accepted"
expect "R1b no attempt was counted" "$(q "select count(*) from player_photo_uploads where profile_id = '$P'")" "0"
expect "R2 the player accepts the rules" "$(as $P "select photo_rules_accepted()") $(as $P "select accept_photo_rules() is not null") $(as $P "select photo_rules_accepted()")" "f t t"
t1=$(q "select photo_rules_accepted_at from profiles where id = '$P'"); as $P "select accept_photo_rules()" >/dev/null
expect "R2b accepting again keeps the first time" "$(q "select photo_rules_accepted_at from profiles where id = '$P'")" "$t1"
has "R2c signed out cannot accept" "$($PSQL -d $T -X -q -At -c "set role anon" -c "select accept_photo_rules()" 2>&1)" "permission denied"

echo "== claim, publish, replace"
T0=$(claim); expect "C1 the claim returns the ticket (the epoch, 0 at first)" "$T0" "0"
v1=$(publish $T0); echo "$v1" | grep -qE '^[0-9]+$' && ok "C2 a screened photo is published at once (version $v1)" || bad "C2 publish" "$v1"
expect "C2b it is the player's photo, visible as approved" "$(photo)" "$v1"
expect "C2c my_photo says approved (no pending state any more)" "$(as $P "select state from my_photo()")" "approved"
v2=$(publish "$(claim)"); [ "$v2" -gt "$v1" ] 2>/dev/null && ok "C3 a replacement gets a higher version and replaces it ($v1 → $v2)" || bad "C3" "$v1 → $v2"
expect "C3b still exactly one photo" "$(q "select count(*) from player_photos where profile_id = '$P'")" "1"

echo "== removal while screening: a late upload never restores it"
T1=$(claim); as $P "select remove_player_photo()" >/dev/null
has "E1 removed by the player after the claim: the late publication is refused" "$(publish $T1)" "superseded"
expect "E1b and the player has no photo" "$(photo)" "none"
T2=$(claim); as $P "select remove_player_photo()" >/dev/null
has "E2 a removal with nothing to remove still refuses the upload in flight" "$(publish $T2)" "superseded"
publish "$(claim)" >/dev/null
R=$(q "insert into reports (reporter_id, target_kind, profile_id, target_key, reason) values ('$OTHER', 'player', '$P', '$P', 'inappropriate') returning id")
T3=$(claim); as $ADMIN "select moderator_hide_player_photo('$R', 'test')" >/dev/null
has "E3 hidden by an admin after the claim: refused" "$(publish $T3)" "superseded"
expect "E3b no photo; the report kept its evidence copy" "$(photo) $(q "select count(*) from photo_evidence where report_id = '$R'")" "none 1"
T4=$(claim); q "insert into account_deletions (subject_id, requested_via, status, closing_at) values ('$P', 'app', 'closing', now())" >/dev/null
r=$(publish $T4); echo "$r" | grep -qE "account_closed|superseded" && ok "E4 the account starts closing after the claim: refused ($r)" || bad "E4" "$r"
expect "E4b no photo" "$(photo)" "none"
q "delete from account_deletions where subject_id = '$P'" >/dev/null

echo "== the same refusals at publication as at the claim"
T5=$(claim); q "update profiles set photo_rules_accepted_at = null where id = '$P'" >/dev/null
has "F1 rules withdrawn between claim and publication: refused" "$(publish $T5)" "rules_not_accepted"
expect "F1b nothing stored" "$(photo)" "none"
q "update profiles set photo_rules_accepted_at = now() where id = '$P'" >/dev/null
T6=$(claim); q "insert into app_settings (key, value) values ('photo_uploads_paused', 'on') on conflict (key) do update set value = 'on'" >/dev/null
has "F2 paused between claim and publication: refused" "$(publish $T6)" "uploads_paused"
has "F2b paused: the claim refuses too" "$(claim)" "uploads_paused"
q "update app_settings set value = 'off' where key = 'photo_uploads_paused'" >/dev/null
q "insert into account_suspensions (profile_id, reason) values ('$P', 'test')" >/dev/null 2>&1 || q "insert into account_suspensions (profile_id) values ('$P')" >/dev/null
has "F3 suspended: refused" "$(claim)" "suspended"
q "delete from account_suspensions where profile_id = '$P'" >/dev/null

echo "== who may call what"
has "W1 a player cannot publish" "$(as $P "select publish_player_photo('$P', 0, $IMG, 1, 1)")" "permission denied"
has "W1b a player cannot claim" "$(as $P "select claim_photo_screening('$P')")" "permission denied"
has "W1c a player cannot take a cap unit" "$(as $P "select take_photo_screening_unit(500)")" "permission denied"
has "W2 the server with a user in the token is refused" "$($PSQL -d $T -X -q -At -c "set role service_role; set request.jwt.claim.sub = '$P'" -c "select publish_player_photo('$P', 0, $IMG, 1, 1)" 2>&1)" "forbidden"
has "W3 a player cannot write the photos table" "$(as $P "insert into player_photos (profile_id, image, width, height) values ('$P', $IMG, 1, 1)")" "permission denied"
for f in "set_player_photo('$P', $IMG, 1, 1)" "approve_player_photo('$P', 1)" "decline_player_photo('$P', 1, 'x')"; do
  has "W4 retired for the server: ${f%%(*}" "$(svc "select $f")" "permission denied"
  has "W4b retired for an admin: ${f%%(*}" "$(as $ADMIN "select $f")" "permission denied"
done
has "W4c set_player_photo, even as the owner, answers uploads_paused (an old website route shows its paused message)" "$(q "select set_player_photo('$P', $IMG, 1, 1)")" "uploads_paused"
has "W4d approve_player_photo, even as the owner, raises retired" "$(q "select approve_player_photo('$P', 1)")" "retired"
has "W5 the lock and epoch helpers are not callable by any client role" "$(svc "select photo_epoch_bump('$P')") $(as $P "select photo_lock('$P')")" "permission denied.*permission denied"

echo "== concurrency"
q "delete from player_photos where profile_id = '$P'" >/dev/null
TK=$(claim); dir=$(mktemp -d)
for i in $(seq 1 20); do svc "select publish_player_photo('$P', $TK, decode('52494646' || '00000000' || '57454250' || repeat('0$((i % 10))', 60), 'hex'), 256, 256)" > "$dir/$i" & done; wait
max=$(cat "$dir"/* | grep -E '^[0-9]+$' | sort -n | tail -1); okc=$(cat "$dir"/* | grep -cE '^[0-9]+$'); rm -rf "$dir"
expect "K1 20 parallel publications: all succeed, one photo, the highest version wins" "$okc $(q "select count(*) || ' ' || max(version) from player_photos where profile_id = '$P'")" "20 1 $max"
# a removal racing a publication, in both orders: either way the player ends with NO photo
TK=$(claim)
( $PSQL -d $T -X -q -At -c "set role authenticated; set request.jwt.claim.sub = '$P'" -c "begin" -c "select remove_player_photo()" -c "select pg_sleep(1)" -c "commit" >/dev/null 2>&1 ) &
sleep 0.3; r=$(publish $TK); wait
expect "K2 removal first (holding the lock), publication waits: refused, no photo" "$(echo "$r" | grep -o superseded) $(photo)" "superseded none"
TK=$(claim)
( $PSQL -d $T -X -q -At -c "set role service_role; set request.jwt.claim.sub = ''" -c "begin" -c "select publish_player_photo('$P', $TK, $IMG, 256, 256)" -c "select pg_sleep(1)" -c "commit" >/dev/null 2>&1 ) &
sleep 0.3; as $P "select remove_player_photo()" >/dev/null; wait
expect "K3 publication first, removal waits: the removal takes the new photo, no photo" "$(photo)" "none"

echo "== a reported photo: admins told, nothing hidden"
publish "$(claim)" >/dev/null
q "insert into reports (reporter_id, target_kind, profile_id, target_key, reason) values ('$OTHER', 'player', '$P', '$P', 'inappropriate')" >/dev/null
admins=$(q "select count(*) from profiles where 'admin' = any (roles) and id <> '$P'")
expect "N1 every admin gets one notice" "$(q "select count(*) from notifications where kind = 'photo_reported'")" "$admins"
expect "N1b it names nobody and carries no image" "$(q "select count(*) from notifications where kind = 'photo_reported' and body <> 'A player''s profile photo was reported. Open Reports to review it.'")" "0"
r=$(q "insert into reports (reporter_id, target_kind, profile_id, target_key, reason) values ('55555555-5555-4555-8555-555555555555', 'player', '$P', '$P', 'abuse') returning id")
echo "$r" | grep -qE '^[0-9a-f-]{36}$' || { echo "setup failed: second report: $r"; exit 2; }
expect "N2 a second report while unread: no second notice" "$(q "select count(*) from notifications where kind = 'photo_reported'")" "$admins"
[ "$(photo)" != none ] && ok "N3 the photo is NOT hidden by reports" || bad "N3 hidden"
q "insert into reports (reporter_id, target_kind, profile_id, target_key, reason) values ('$OTHER', 'player', '$OTHER', '$OTHER', 'abuse')" >/dev/null
expect "N4 a report on a player without a photo: no photo notice" "$(q "select count(*) from notifications where kind = 'photo_reported'")" "$admins"

echo "== the per-account limit still stands in front of everything"
q "delete from player_photo_uploads where profile_id = '$P'" >/dev/null
for i in $(seq 1 10); do raw_claim >/dev/null; done
has "L1 the 11th attempt in an hour is refused" "$(raw_claim)" "too_many_uploads"

[ $status -eq 0 ] && echo "PASSED $n of $n" || echo "FAILED (see above)"
exit $status
