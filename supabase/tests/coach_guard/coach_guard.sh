#!/usr/bin/env bash
# 0162 coach independence guard (Main, 19 Dec; the closed-test privilege review, C8), on a copy of club090 (s9) with
# s10–s12 (0154–0161) and 0162 applied.
#   G1 a new account cannot insert its own coaches row with independent_at (before 0162: it became a listed coach)
#   G2 it can still create its own club-coach profile without independence (the existing club-coaching path)
#   G3 it cannot set independent_at later by updating its own row
#   G4 it can still edit its own bio, price, sports and listing (active), as the website and the app do
#   G5 the real path still works: submit_coach_application, then admin_decide_coach_application approves → independent,
#      listed in coaches_directory, able to work (save_coach_offering)
#   G6 an approved coach cannot remove or move its own approval date; editing the profile keeps it
#   G7 the self-made route of before is closed end to end: no listing, no offering, no client for a refused account
#   C  control: with the 0161 guard restored, G1 is let through again (the test sees the defect)
#   PSQL="sudo -u postgres psql" bash supabase/tests/coach_guard/coach_guard.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=coach_guard_t; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
db "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-2]_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/cg.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/cg.err; exit 2; }
done
pass=0; fail=0; ok() { echo "PASS $1"; pass=$((pass+1)); }; no() { echo "FAIL $1"; fail=$((fail+1)); }
mk() { db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@example.test', now()) returning id"; }
A=$(mk cg-a); B=$(mk cg-b); C=$(mk cg-c); ADM=$(mk cg-admin)
db "update profiles set roles = array_append(roles, 'admin') where id = '$ADM'" >/dev/null
as() { db "begin; set local role authenticated; select set_config('request.jwt.claim.sub', '$1', true); $2; commit" 2>&1; }
for u in $A $B $C; do as $u "select confirm_age(true, 'web')" >/dev/null; done
TOWN=$(db "select id from towns where district_code = 'batroun' and name_en = 'Batroun'")

r=$(as $A "insert into coaches (profile_id, sports, levels, price_usd, independent_at, active) values ('$A', '{padel}', '{beginner}', 10, now(), true)")
echo "$r" | grep -q forbidden && [ "$(db "select count(*) from coaches where profile_id = '$A'")" = 0 ] && ok "G1 insert with independent_at: refused" || no "G1 $r"
r=$(as $A "insert into coaches (profile_id, sports, levels, price_usd, active) values ('$A', '{padel}', '{beginner}', 10, true)")
[ "$(db "select count(*) from coaches where profile_id = '$A' and independent_at is null")" = 1 ] && ok "G2 own club-coach profile without independence: allowed" || no "G2 $r"
r=$(as $A "update coaches set independent_at = now() where profile_id = '$A'")
echo "$r" | grep -q forbidden && [ "$(db "select count(*) from coaches where profile_id = '$A' and independent_at is not null")" = 0 ] && ok "G3 self-update of independent_at: refused" || no "G3 $r"
r=$(as $A "update coaches set bio = 'Padel coach', price_usd = 15, sports = '{padel,tennis}', active = false where profile_id = '$A'")
[ "$(db "select bio || '/' || price_usd || '/' || active from coaches where profile_id = '$A'")" = "Padel coach/15.00/false" ] && ok "G4 own bio, price, sports and listing: editable" || no "G4 $r"
# G5: the real path (apply, admin approves)
r=$(as $B "select submit_coach_application(null, 1, jsonb_build_object('sports', jsonb_build_array('tennis'), 'levels', jsonb_build_array('beginner'), 'town_id', '$TOWN', 'bio', 'Tennis coach', 'price_usd', 20, 'declaration', true))")
APP=$(db "select id from coach_applications where applicant = '$B'")
r2=$(as $ADM "select admin_decide_coach_application('$APP', 'approve', null, 1)")
r3=$(as $B "select save_coach_offering(null, 'individual', 'tennis', 60, 20, 1)")
L=$(as $C "select count(*) from coaches_directory() d join coaches c on c.id = d.coach_id where c.profile_id = '$B'" | tail -1)
[ "$(db "select (independent_at is not null)::text from coaches where profile_id = '$B'")" = true ] && [ "$L" = 1 ] && [ "$(db "select count(*) from coach_offerings o join coaches c on c.id = o.coach_id where c.profile_id = '$B'")" = 1 ] \
  && ok "G5 apply then admin approval: independent, listed, can work" || no "G5 $r | $r2 | $r3 | listed $L"
d0=$(db "select independent_at from coaches where profile_id = '$B'")
r=$(as $B "update coaches set independent_at = null where profile_id = '$B'"); r2=$(as $B "update coaches set independent_at = now() - interval '9 days' where profile_id = '$B'")
r3=$(as $B "update coaches set bio = 'Tennis coach, all levels' where profile_id = '$B'")
echo "$r" | grep -q forbidden && echo "$r2" | grep -q forbidden && [ "$(db "select independent_at from coaches where profile_id = '$B'")" = "$d0" ] \
  && [ "$(db "select bio from coaches where profile_id = '$B'")" = "Tennis coach, all levels" ] && ok "G6 an approved coach cannot clear or move its approval; profile edits keep it" || no "G6 $r | $r2 | $r3"
r=$(as $C "insert into coaches (profile_id, sports, levels, price_usd, independent_at, active) values ('$C', '{padel}', '{beginner}', 10, now(), true)")
r2=$(as $C "select save_coach_offering(null, 'individual', 'padel', 60, 10, 1)"); r3=$(as $C "select save_coach_client(null, 'Someone', null, null)")
L=$(as $A "select count(*) from coaches_directory() d join coaches c on c.id = d.coach_id where c.profile_id = '$C'" | tail -1)
echo "$r" | grep -q forbidden && echo "$r2" | grep -q not_a_coach && echo "$r3" | grep -q not_a_coach && [ "$L" = 0 ] \
  && ok "G7 the self-made coach route is closed: no listing, offering or client" || no "G7 $r | $r2 | $r3 | listed $L"
# control: the guard as it was in 0148/0161 (block columns only) lets G1 through, so the test sees the defect
db "create or replace function coaches_block_guard() returns trigger language plpgsql security definer set search_path = public as \$f\$
begin
  if auth.uid() is null or is_admin() then return new; end if;
  if tg_op = 'INSERT' and (new.blocked_at is not null or new.blocked_by is not null or new.block_reason is not null) then raise exception 'forbidden'; end if;
  if tg_op = 'UPDATE' and (new.blocked_at, new.blocked_by, new.block_reason) is distinct from (old.blocked_at, old.blocked_by, old.block_reason) then raise exception 'forbidden'; end if;
  return new;
end \$f\$" >/dev/null
r=$(as $C "insert into coaches (profile_id, sports, levels, price_usd, independent_at, active) values ('$C', '{padel}', '{beginner}', 10, now(), true)")
[ "$(db "select count(*) from coaches where profile_id = '$C' and independent_at is not null")" = 1 ] && ok "C control: the old guard lets a self-made independent coach in" || no "C control did not reproduce the defect: $r"
echo "coach guard (0162): $pass passed, $fail failed"; [ $fail = 0 ]
