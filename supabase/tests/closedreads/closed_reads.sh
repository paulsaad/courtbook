#!/usr/bin/env bash
# DRAFT closed reads (Paul, 28 Dec; public-launch blocker): a deleted account reads nothing through any signed-in path.
# On a copy of SRC (default cr_base: the ct-094 closed-test fixtures at 0174, as staging) + supabase/migrations/0175_closed_account_reads.sql.
# Build SRC first: PSQL="sudo -u postgres psql" bash supabase/tests/closedreads/build_base.sh
# The Data API's pre-request gate is called as PostgREST calls it (the caller's role and claims set, request.path set);
# the tables are read under RLS as the caller; Realtime's check of an INSERT/UPDATE event is the subscriber's select of
# the changed row (same role and claims).
#   G1  a blocked caller (each state: requested, closing, closed, held, data_removed, done) is refused by the gate on
#       every path tried: 12 tables, 12 RPCs (reads), graphql, an unknown path
#   G2  the allowlist passes: my_account_deletion, close_my_account, forget_push_device in every blocked state;
#       cancel_account_deletion ("Keep my account") only while 'requested'
#   G3  an open account, an anonymous visitor and the server key pass every path
#   R1  a blocked caller reads 0 rows from EVERY public table (each state); an open account and anon read exactly what
#       they read before the draft (every table, counted)
#   R2  every public table (and storage.objects when present) carries the restrictive policy; a table created without
#       it is reported by the same check (control)
#   R3  Realtime: the subscriber's read of a changed notification row (INSERT, then UPDATE) is empty for a blocked
#       subscriber with an open subscription, and the row for its open owner (control)
#   R3b Realtime DELETE events (not RLS-checked by Realtime) are no longer published: insert and update only
#   R4  'Keep my account' (cancel) unblocks: the person reads again, every table as before
#   D2  the data step deletes the person's own notifications and levels; cancel-only (held) keeps them; other people's
#       notifications and levels are untouched
#   F1  no new client-callable function: the functions anon and authenticated may execute in public are unchanged
#   C1  CONTROL=nodraft: G1 and R1 fail (the defect: a blocked caller reads)
#   PSQL="sudo -u postgres psql" bash supabase/tests/closedreads/closed_reads.sh     (CONTROL=nodraft)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=closed_reads; SRC=${SRC:-cr_base}; CONTROL=${CONTROL:-}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }

X=c0940000-0000-4000-8000-000000000011     # ct-player3: organiser, member, 3 notifications, 4 levels
O=c0940000-0000-4000-8000-000000000012     # ct-player4: an open account (control)
pre() {  # pre <who|anon|service> <path>: the session as PostgREST sets it
  case $1 in
    anon) echo "set role anon; select set_config('request.jwt.claims', '{\"role\":\"anon\"}', false), set_config('request.path', '$2', false);" ;;
    service) echo "set role service_role; select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', false), set_config('request.path', '$2', false);" ;;
    *) echo "set role authenticated; select set_config('request.jwt.claim.sub', '$1', false), set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated')::text, false), set_config('request.path', '$2', false);" ;;
  esac
}
gate() {  # gate <who> <path>: "pass" or the error
  local out; out=$($PSQL -X -At -q -d $T -c "$(pre "$1" "$2")" -c "select private.request_gate()" 2>&1 | grep -E 'ERROR' | head -1)
  [ -z "$out" ] && echo pass || echo "$out" | sed 's/^.*ERROR: *//'
}
counts() {  # counts <who|anon>: "table|rows" for every public table the role may select
  local role=authenticated; [ "$1" = anon ] && role=anon
  for t in $(db "select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p') and has_table_privilege('$role', c.oid, 'select') order by 1"); do
    echo "$t|$($PSQL -X -At -q -d $T -c "$(pre "$1" /)" -c "select count(*) from public.\"$t\"" 2>&1 | tail -1)"
  done
}
fns() { db "select count(*) filter (where has_function_privilege('anon', p.oid, 'execute')) || '/' || count(*) filter (where has_function_privilege('authenticated', p.oid, 'execute')) from pg_proc p where p.pronamespace = 'public'::regnamespace"; }

# before the draft: what an open account and a visitor read, and the public function surface
counts "$O" > /tmp/cr_open_before.txt; counts anon > /tmp/cr_anon_before.txt; counts "$X" > /tmp/cr_x_before.txt
F0=$(fns)
# the hosted publication Realtime reads (local databases have none): notifications in it, every operation published
db "do \$\$ begin if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then create publication supabase_realtime for table public.notifications; end if; end \$\$" >/dev/null
if [ "$CONTROL" != nodraft ]; then
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f supabase/migrations/0175_closed_account_reads.sql >/dev/null 2>/tmp/cr.err || { echo "draft did not apply"; grep -m3 ERROR /tmp/cr.err; exit 2; }
else
  # the defect as it is: a gate that lets everyone through (so the same calls run)
  db "create schema if not exists private; create or replace function private.request_gate() returns void language sql as 'select'; grant usage on schema private to anon, authenticated, service_role; grant execute on function private.request_gate() to anon, authenticated, service_role" >/dev/null
fi

PATHS="/profiles /notifications /matches /match_players /bookings /player_levels /coaches /occupancy /clubs /courts /payments /conversation_messages /rpc/match_detail /rpc/match_messages_list /rpc/open_matches /rpc/coach_search /rpc/club_discovery /rpc/my_bookings /rpc/credit_balance /rpc/conversation_messages /rpc/lesson_chat_messages /rpc/club_slots /rpc/push_preferences /rpc/my_payment_state /rpc/graphql /rpc/request_account_deletion /something/new"
ALLOW="/rpc/my_account_deletion /rpc/close_my_account /rpc/forget_push_device"
setstate() {  # setstate <status>: X's single deletion record in that state (written as the server does)
  db "set session_replication_role = replica; delete from account_deletions where subject_id = '$X';
      insert into account_deletions (subject_id, status, requested_via) values ('$X', '$1', 'web')" >/dev/null
}
for st in requested closing closed held data_removed done; do
  setstate $st
  bad=""; for p in $PATHS; do r=$(gate "$X" "$p"); [ "$r" = account_closed ] || bad="$bad $p=$r"; done
  ok "G1 '$st': every protected path is refused (account_closed)" "$( [ -z "$bad" ] && echo yes)" "$bad"
  bad=""; for p in $ALLOW; do r=$(gate "$X" "$p"); [ "$r" = pass ] || bad="$bad $p=$r"; done
  c=$(gate "$X" /rpc/cancel_account_deletion)
  want=$([ $st = requested ] && echo pass || echo account_closed)
  ok "G2 '$st': the allowlist passes; Keep my account $( [ $st = requested ] && echo passes || echo is refused)" "$( [ -z "$bad" ] && [ "$c" = "$want" ] && echo yes)" "$bad cancel=$c"
  counts "$X" > /tmp/cr_x_$st.txt
  nz=$(awk -F'|' '$2 != "0"' /tmp/cr_x_$st.txt | head -5 | tr '\n' ' ')
  ok "R1 '$st': the blocked account reads 0 rows from every public table ($(grep -c '' /tmp/cr_x_$st.txt) tables)" "$( [ -z "$nz" ] && echo yes)" "$nz"
done

bad=""; for who in "$O" anon service; do for p in $PATHS $ALLOW /rpc/cancel_account_deletion; do r=$(gate "$who" "$p"); [ "$r" = pass ] || bad="$bad $who:$p=$r"; done; done
ok "G3 an open account, a visitor and the server key pass every path" "$( [ -z "$bad" ] && echo yes)" "$bad"
counts "$O" > /tmp/cr_open_after.txt; counts anon > /tmp/cr_anon_after.txt
ok "R1 an open account and a visitor read exactly what they read before (every table)" \
   "$(cmp -s /tmp/cr_open_before.txt /tmp/cr_open_after.txt && cmp -s /tmp/cr_anon_before.txt /tmp/cr_anon_after.txt && echo yes)" \
   "$(diff /tmp/cr_open_before.txt /tmp/cr_open_after.txt | head -3) $(diff /tmp/cr_anon_before.txt /tmp/cr_anon_after.txt | head -3)"

CHECK="select coalesce(string_agg(c.relname, ' '), '') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p')
         and not exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polname = 'closed accounts read nothing' and not p.polpermissive)"
missing=$(db "$CHECK")
db "create table public.cr_new_table (id int primary key); alter table public.cr_new_table enable row level security" >/dev/null
caught=$(db "$CHECK"); db "drop table public.cr_new_table" >/dev/null
ok "R2 every public table carries the restrictive policy; a new table without it is reported (control)" "$( [ -z "$missing" ] && [ "$caught" = cr_new_table ] && echo yes)" "missing='$missing' control='$caught'"

# R3 Realtime: X holds an open subscription on its notifications; the server inserts, then updates, a notice for X
setstate closing
N=$(db "insert into notifications (profile_id, kind, body) values ('$X', 'booking_confirmed', 'rt probe') returning id")
seen_ins=$($PSQL -X -At -q -d $T -c "$(pre "$X" /)" -c "select count(*) from notifications where id = '$N'" 2>&1 | tail -1)
db "update notifications set read_at = now() where id = '$N'" >/dev/null
seen_upd=$($PSQL -X -At -q -d $T -c "$(pre "$X" /)" -c "select count(*) from notifications where id = '$N'" 2>&1 | tail -1)
NO=$(db "insert into notifications (profile_id, kind, body) values ('$O', 'booking_confirmed', 'rt probe') returning id")
seen_open=$($PSQL -X -At -q -d $T -c "$(pre "$O" /)" -c "select count(*) from notifications where id = '$NO'" 2>&1 | tail -1)
ok "R3 Realtime: a blocked subscriber's check of an INSERT and an UPDATE event finds no row; the open owner's finds it" \
   "$( [ "$seen_ins" = 0 ] && [ "$seen_upd" = 0 ] && [ "$seen_open" = 1 ] && echo yes)" "insert=$seen_ins update=$seen_upd open=$seen_open"

if [ "$CONTROL" != nodraft ] && $PSQL -X -At -d $T -c "select 1 from pg_roles where rolname = 'authenticator'" | grep -q 1; then
  scoped=$(db "select (select count(*) from pg_db_role_setting s, unnest(s.setconfig) c where s.setrole = 'authenticator'::regrole and s.setdatabase = 0 and c like 'pgrst.db_pre_request=%') || '/' || (select count(*) from pg_db_role_setting s, unnest(s.setconfig) c where s.setrole = 'authenticator'::regrole and s.setdatabase = (select oid from pg_database where datname = current_database()) and c = 'pgrst.db_pre_request=private.request_gate')")
  ok "G4 the gate is registered for this database only (role-wide/this database = 0/1)" "$( [ "$scoped" = 0/1 ] && echo yes)" "$scoped"
fi
pub=$(db "select pubinsert || '/' || pubupdate || '/' || pubdelete || '/' || pubtruncate from pg_publication where pubname = 'supabase_realtime'")
ok "R3b Realtime: the publication sends INSERT and UPDATE only (no DELETE events, which Realtime does not check against RLS)" "$( [ "$pub" = true/true/false/false ] && echo yes)" "insert/update/delete/truncate=$pub"

# R4 Keep my account: back to reading
db "update account_deletions set status = 'cancelled', cancelled_at = now() where subject_id = '$X'" >/dev/null
db "delete from notifications where id in ('$N', '$NO')" >/dev/null
counts "$X" > /tmp/cr_x_after_cancel.txt
# (account_deletions differs by design: the person's own cancelled request is now there to read)
ok "R4 after 'Keep my account' the person reads exactly as before (every table; plus their own cancelled request)" \
   "$(cmp -s <(grep -v '^account_deletions|' /tmp/cr_x_before.txt) <(grep -v '^account_deletions|' /tmp/cr_x_after_cancel.txt) && grep -qx 'account_deletions|1' /tmp/cr_x_after_cancel.txt && echo yes)" \
   "$(diff /tmp/cr_x_before.txt /tmp/cr_x_after_cancel.txt | head -3)"

# D2 the data step
own=$(db "select (select count(*) from notifications where profile_id = '$X') || '/' || (select count(*) from player_levels where profile_id = '$X')")
others=$(db "select (select count(*) from notifications where profile_id <> '$X') || '/' || (select count(*) from player_levels where profile_id <> '$X')")
db "set session_replication_role = replica; delete from account_deletions where subject_id = '$X'; insert into account_deletions (subject_id, status, requested_via, held_reason) values ('$X', 'held', 'web', 'legal_hold')" >/dev/null
db "set role service_role; select delete_account_data('$X', true)" >/dev/null 2>&1
held=$(db "select (select count(*) from notifications where profile_id = '$X') || '/' || (select count(*) from player_levels where profile_id = '$X')")
db "update account_deletions set status = 'closing', held_reason = null where subject_id = '$X'" >/dev/null
r=$(db "set role service_role; select delete_account_data('$X', false)" 2>&1 | tail -1)
after=$(db "select (select count(*) from notifications where profile_id = '$X') || '/' || (select count(*) from player_levels where profile_id = '$X')")
others2=$(db "select (select count(*) from notifications where profile_id <> '$X') || '/' || (select count(*) from player_levels where profile_id <> '$X')")
if [ "$CONTROL" != nodraft ]; then
  ok "D2 the data step deletes the person's own notifications and levels ($own → $after); held keeps them ($held); others untouched ($others)" \
     "$( [ "$own" != 0/0 ] && [ "$held" = "$own" ] && [ "$after" = 0/0 ] && echo yes)" "own=$own held=$held after=$after step=$r"
  ok "D2 other people's notifications and levels are untouched by the data step (except notices naming the person, as 0086)" \
     "$( [ "${others2#*/}" = "${others#*/}" ] && echo yes)" "levels before ${others#*/} after ${others2#*/}"
fi

F1=$(fns)
ok "F1 no new client-callable function in public (anon/authenticated: $F0 → $F1)" "$( [ "$F0" = "$F1" ] && echo yes)" "$F0 → $F1"
echo "closed reads (draft${CONTROL:+, CONTROL=$CONTROL}): $pass passed, $fail failed"
[ $fail = 0 ]
