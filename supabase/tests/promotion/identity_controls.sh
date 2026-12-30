#!/usr/bin/env bash
# live-identify.sh must notice a changed DEFINITION under an unchanged name. Each line below is one such change on a copy of
# a clean 0077; every one must be refused and named. LOCAL ONLY:  sudo -u postgres bash supabase/tests/promotion/identity_controls.sh
# OLD=<an earlier production_inventory.sql> also says which changes that version missed.
set -u; cd "$(dirname "$0")/../../.."; B=identity_base; C=identity_copy; bad=0; n=0; blind=0
P() { psql -X -q -v ON_ERROR_STOP=1 "$@"; }; url() { echo "postgresql:///$1?host=/var/run/postgresql"; }
P -d postgres -c "drop database if exists $B with (force)" -c "create database $B" >/dev/null 2>&1 || exit 2
for f in supabase/tests/supabase_shim.sql supabase/tests/promotion/production_shape.sql supabase/migrations/00[0-6]*.sql supabase/migrations/007[0-7]*.sql; do P -d $B -1 -f "$f" >/dev/null 2>&1 || { echo "$f"; exit 2; }; done
bash .github/scripts/live-identify.sh "$(url $B)" 0077 && echo "ok   the unchanged copy is exactly 0077" || exit 1
[ -n "${OLD:-}" ] && P -At -d $B -f "$OLD" > /tmp/identity_old.txt
# the query Paul runs says the same, sent as one message in a read-only session
q=$(cat docs/ops/production-stage-check.sql); P -d $B -c "revoke execute on function price_rules_no_overlap(), sync_match_with_booking() from authenticated" >/dev/null
PGOPTIONS='-c default_transaction_read_only=on' psql -X -q -At -d $B -c "$q" 2>&1 | grep -q '^exactly 0077, with the two recorded rights differences|1022|0|yes|none|' && echo "ok   production-stage-check.sql recognises production's 0077" || { echo "FAIL production-stage-check.sql"; bad=1; }
P -d $B -c "grant execute on function price_rules_no_overlap(), sync_match_with_booking() to authenticated" >/dev/null
while IFS='~' read -r name sql <&3; do
  [ -n "$name" ] || continue; n=$((n + 1))
  P -d postgres -c "drop database if exists $C with (force)" -c "create database $C template $B" >/dev/null 2>&1
  P -d $C -c "$sql" >/dev/null 2>/tmp/identity_e || { echo "FAIL $name: the change itself: $(head -1 /tmp/identity_e)"; bad=1; continue; }
  out=$(bash .github/scripts/live-identify.sh "$(url $C)" 0077 2>&1) && { echo "FAIL $name: NOT noticed"; bad=1; continue; }
  old=""; if [ -n "${OLD:-}" ]; then P -At -d $C -f "$OLD" | cmp -s - /tmp/identity_old.txt && { old=" (the earlier version did NOT notice)"; blind=$((blind + 1)); }; fi
  echo "ok   $name$old: $(grep -m1 '^>' <<<"$out" || grep -m1 '^<' <<<"$out")" | cut -c1-230
done 3<<'L'
policy: the condition opened to everyone~alter policy "bookings: read" on bookings using (true)
policy: a write check opened~alter policy "profiles: update own" on profiles with check (true)
policy on storage opened~create policy "extra" on storage.objects for select using (true)
RLS: forced setting changed~alter table bookings force row level security
constraint: the double-booking guard weakened~alter table bookings drop constraint no_double_booking_court; alter table bookings add constraint no_double_booking_court exclude using gist (court_id with =, period with &&) where (status = 'confirmed' and false)
constraint: a check weakened~alter table clubs drop constraint clubs_simulated_only_demo; alter table clubs add constraint clubs_simulated_only_demo check (true)
constraint: a foreign key keeps rows~alter table payments drop constraint payments_booking_id_fkey; alter table payments add constraint payments_booking_id_fkey foreign key (booking_id) references bookings(id) not valid
index: a unique rule narrowed~drop index one_pending_hold_per_player; create unique index one_pending_hold_per_player on bookings (id)
trigger: fires on another event~drop trigger blocks_booking_check on blocks; create trigger blocks_booking_check before delete on blocks for each row execute function reject_block_over_booking()
trigger: switched off~alter table bookings disable trigger bookings_slot_validation
trigger on sign-up removed~do $$ declare t text; begin select tgname into t from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal limit 1; execute format('drop trigger %I on auth.users', t); end $$
function: body~create or replace function is_admin() returns boolean language sql stable security definer set search_path = public as 'select true'
function: same body, no longer definer~alter function is_admin() security invoker
function: same body, open search path~alter function is_admin() reset search_path
function: same body, other volatility~alter function is_admin() volatile
function: a default argument~do $$ declare d text := pg_get_functiondef('cancel_booking(uuid,boolean)'::regprocedure); begin execute replace(d, 'DEFAULT false', 'DEFAULT true'); end $$
view: the rule inside~do $$ begin execute 'create or replace view player_like as select 1 x'; execute (select 'create or replace view public_occupancy with (security_invoker = false) as ' || replace(pg_get_viewdef('public_occupancy'::regclass), ';', '') || ' limit 5'); drop view player_like; end $$
view: runs as its owner~alter view occupancy set (security_barrier = true)
column default~alter table clubs alter payment_mode set default 'simulated_x'
generated or identity column default removed~alter table profiles alter email_notifications drop default
right: visitors may empty a table~grant truncate on bookings to anon
right: one column~grant select (phone) on profiles to anon
right: service role loses one~revoke insert on payments from service_role
right: function for visitors~grant execute on function admin_suspend(uuid, text) to anon
right: another role~do $$ begin if not exists (select 1 from pg_roles where rolname = 'identity_other') then create role identity_other; end if; end $$; grant select on profiles to identity_other
right may be passed on~grant select on clubs to authenticated with grant option
future objects open by default~alter default privileges for role postgres in schema public grant execute on functions to anon
schema: visitors may create~grant create on schema public to anon
bucket: another file type~update storage.buckets set allowed_mime_types = array['image/webp', 'text/html'] where id = 'club-media'
live channel: another table sent~alter publication supabase_realtime add table public.profiles
enum: a value added~alter type booking_status add value 'x'
schema: an unknown one~create schema hidden
L
P -d postgres -c "drop database if exists $C with (force)" -c "drop database if exists $B with (force)" >/dev/null 2>&1; psql -X -q -d postgres -c "drop role if exists identity_other" >/dev/null 2>&1
[ $bad = 0 ] && echo "IDENTITY CONTROLS: PASS, $n changes, all noticed${OLD:+; $blind of them unnoticed by the earlier version}" || { echo "IDENTITY CONTROLS: FAIL"; exit 1; }
