#!/usr/bin/env bash
# Photo pre-approval (0111): the rules, then the races, on a scratch copy of the local test database (run.sh builds it).
#   PSQL="sudo -u postgres psql" PG_MODULE=/tmp/pgdeps/node_modules bash supabase/tests/races/photo_preapproval.sh
# CONTROL=noversion  approve_player_photo publishes whatever is pending, ignoring the reviewed version: C1 must fail.
# CONTROL=removeorder remove_player_photo deletes the approved photo before the pending one (the defect found 3 Dec):
#                     C2 must fail.
# CONTROL=nullcheck   approve/decline/image without the explicit null check and with "<>" (f73c463): N1 must fail.
# CONTROL=nolock      set_player_photo without the key-share lock on the profile: K1 must fail (an upload lands after
#                     the data step).
# CONTROL=noactive    photo_review_image without the account-state check (f73c463): P2 and P4 must fail.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
SRC=courtbook_test; DB=courtbook_preapproval
where=$($PSQL -At -d $SRC -c "select current_database()||'@'||coalesce(host(inet_server_addr()),'local-socket')" 2>/dev/null)
case "$where" in courtbook_test@local-socket|courtbook_test@127.0.0.1|courtbook_test@::1) ;; *) echo "refusing: $where"; exit 2;; esac
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template $SRC" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
# 0117 retired pre-approval; this suite keeps its evidence for the state deployed until 0117 lands (see pre0117.sh)
bash supabase/tests/photo/pre0117.sh $DB || exit 2
if [ "${CONTROL:-}" = noversion ]; then
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 <<'SQL' || exit 2
do $$ declare d text := pg_get_functiondef('approve_player_photo(uuid,int)'::regprocedure); begin
  if position('if not found or p.version is distinct from p_version then' in d) = 0 then raise exception 'control: line not found'; end if;
  d := replace(d, 'if not found or p.version is distinct from p_version then', 'if not found then');
  d := replace(d, 'delete from player_photo_pending where profile_id = p_profile and version = p_version;', 'delete from player_photo_pending where profile_id = p_profile;');
  execute d;
end $$;
SQL
  echo "CONTROL: approve_player_photo without the version check"
elif [ "${CONTROL:-}" = removeorder ]; then
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 -c "create or replace function remove_player_photo() returns boolean language plpgsql security definer set search_path = public as \$\$
    begin delete from player_photos where profile_id = auth.uid(); delete from player_photo_pending where profile_id = auth.uid(); return true; end \$\$;" >/dev/null || exit 2
  echo "CONTROL: removal deletes the approved photo first"
elif [ "${CONTROL:-}" = nullcheck ] || [ "${CONTROL:-}" = nolock ] || [ "${CONTROL:-}" = noactive ]; then
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 -v ctl="$CONTROL" <<'SQL' || exit 2
set zz.ctl = :'ctl';
do $$ declare f text; d text; a text; b text; n int := 0; ctl text := current_setting('zz.ctl'); begin
  for f, a, b in
    select * from (values
      ('approve_player_photo(uuid,int)', 'if p_profile is null or p_version is null then raise exception ''version_required''; end if;', '', 'nullcheck'),
      ('approve_player_photo(uuid,int)', 'p.version is distinct from p_version', 'p.version <> p_version', 'nullcheck'),
      ('decline_player_photo(uuid,int,text)', 'if p_profile is null or p_version is null then raise exception ''version_required''; end if;', '', 'nullcheck'),
      ('decline_player_photo(uuid,int,text)', 'v is distinct from p_version', 'v <> p_version', 'nullcheck'),
      ('photo_review_image(uuid,int)', 'if p_profile is null or p_version is null then raise exception ''version_required''; end if;', '', 'nullcheck'),
      ('set_player_photo(uuid,bytea,int,int)', 'perform 1 from profiles where id = p_actor for key share;', 'perform 1 from profiles where id = p_actor;', 'nolock'),
      ('photo_review_image(uuid,int)', 'if not photo_subject_active(p_profile) then raise exception ''account_closed''; end if;', '', 'noactive')
    ) v(f, a, b, c) where c = ctl
  loop
    d := pg_get_functiondef(f::regprocedure);
    if position(a in d) = 0 then raise exception 'control: % not found in %', a, f; end if;
    execute replace(d, a, b); n := n + 1;
  end loop;
  if n = 0 then raise exception 'control: nothing replaced'; end if;
end $$;
SQL
  echo "CONTROL: $CONTROL"
elif [ -n "${CONTROL:-}" ]; then echo "unknown CONTROL=$CONTROL"; exit 2; fi
sudo -u postgres env PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" DB="postgresql:///$DB?host=/var/run/postgresql" node supabase/tests/races/photo_preapproval.mjs
