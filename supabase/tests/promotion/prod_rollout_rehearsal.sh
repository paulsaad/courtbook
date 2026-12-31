#!/usr/bin/env bash
# The production rollout to the newest migration, rehearsed with its REAL tools (live-identify, live-ledger, live-apply,
# live-steps, production-attest) on a local database that looks like production: no staging marker, real accounts, a real
# club, 2,000 bookings. Shows that it completes, that nothing of the old data changes except what the migrations announce,
# that it stops where it must, and that people are still kept apart afterwards.
#   sudo -u postgres env BASE=77 bash supabase/tests/promotion/prod_rollout_rehearsal.sh     (or BASE=93)
#   SUPABASE_LOCAL=1 BASE=77 bash ...     on the empty stack that "supabase start" runs on this machine
set -u
cd "$(dirname "$0")/../../.." || exit 2
BASE=${BASE:-77}; case "$BASE" in 77|93) ;; *) exit 2 ;; esac
DBN=prod_rollout_$BASE; if [ "${SUPABASE_LOCAL:-}" = 1 ]; then DB="postgresql://postgres:postgres@127.0.0.1:54322/postgres"; else DB="postgresql:///$DBN?host=/var/run/postgresql"; fi
S=.github/scripts; W=$(mktemp -d); trap 'rm -rf "$W"' EXIT; bad=0
Q() { psql "$DB" -X -q -At -v ON_ERROR_STOP=1 "$@"; }
ok() { if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; bad=1; fi; }
[ "$(psql ${SUPABASE_LOCAL:+"$DB"} ${SUPABASE_LOCAL:-"-dpostgres"} -X -At -c 'select current_user' 2>/dev/null | tail -1)" = postgres ] || [ "${SUPABASE_LOCAL:-}" = 1 ] || { echo "run it as the role postgres"; exit 2; }
if [ "${SUPABASE_LOCAL:-}" = 1 ]; then [ "$(Q -c "select count(*) from pg_tables where schemaname = 'public'")" = 0 ] || { echo "the stack is not empty"; exit 2; }
else psql -X -q -d postgres -c "drop database if exists $DBN with (force)" -c "create database $DBN" >/dev/null 2>&1 || exit 2
  Q -f supabase/tests/supabase_shim.sql >/dev/null 2>&1; Q -c "alter table auth.users add column if not exists last_sign_in_at timestamptz, add column if not exists banned_until timestamptz" >/dev/null 2>&1
  # the API role, the live channel's publication, and without the stand-in's own example policy and bucket
  Q -f supabase/tests/promotion/production_shape.sql >/dev/null 2>&1; fi
last=$(ls supabase/migrations | sed -n 's/^\([0-9]\{4\}\)_.*/\1/p' | sort | tail -1)
for f in supabase/migrations/*.sql; do n=$(basename "$f"); [ "$((10#${n:0:4}))" -le "$BASE" ] || continue
  # production's 0001-0077 were pasted from Windows: every function there has CR-LF line ends (14 Nov record)
  if [ "$BASE" = 77 ]; then sed 's/$/\r/' "$f" > "$W/f.sql"; else cat "$f" > "$W/f.sql"; fi
  Q -1 -f "$W/f.sql" >/dev/null 2>"$W/e" || { echo "base $n: $(head -2 "$W/e")"; exit 1; }
  if [ "${n:0:4}" = 0077 ]; then Q -f supabase/seed.sql >/dev/null 2>&1; psql "$DB" -X -q -v ON_ERROR_STOP=1 -f supabase/tests/promotion/prod_rollout_data.sql >/dev/null 2>"$W/e" || { echo "data: $(head -3 "$W/e")"; exit 1; }; fi
done
[ "$BASE" = 77 ] && { Q -f supabase/tests/promotion/production_0077_live.sql && Q -f supabase/tests/promotion/production_0077_line_ends.sql && [ "$(Q -c "select count(*) from pg_proc where pronamespace = 'public'::regnamespace and prosrc like E'%\r%'")" = 131 ]; ok "the base is production byte for byte: Windows line ends in 131 functions, a space on 31 blank lines of six of them, two rights missing" $?; }
echo "production-like database at $BASE: $(Q -c "select (select count(*) from bookings) || ' bookings (' || (select count(*) from bookings where start_at > now() and status = 'confirmed') || ' to come), ' || (select count(*) from profiles) || ' people, ' || (select count(*) from matches) || ' games, ' || (select count(*) from match_messages) || ' chat messages'")"

# a digest per column of every table, over its rows in key order
digest() { Q -c "select 'select ' || quote_literal(c.relname || '.' || a.attname) || ' || '' '' || count(*) || '' '' || md5(coalesce(string_agg(coalesce(' || quote_ident(a.attname) || '::text, ''~''), ''|'' order by ' || k.cols || '), '''')) from public.' || quote_ident(c.relname) || ';'
  from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  join (select i.indrelid, string_agg(quote_ident(ka.attname) || '::text', ', ' order by ka.attnum) cols from pg_index i join pg_attribute ka on ka.attrelid = i.indrelid and ka.attnum = any(i.indkey) where i.indisprimary group by 1) k on k.indrelid = c.oid
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by c.relname, a.attnum" | Q -f - | LC_ALL=C sort; }
digest > "$W/before"; bash $S/live-identify.sh "$DB" "$(printf %04d "$BASE")"; ok "the read-only identification says exactly $BASE" $?
Q -f supabase/live/live_snapshot.sql -F'|' > "$W/snap0"

echo "--- stops where it must"
first=$([ "$BASE" = 77 ] && echo A-0078-0093 || echo B-0099-0104)
out=$(bash $S/live-apply.sh "$DB" $first 2>&1); [ $? != 0 ] && grep -q "no list of applied files" <<<"$out"; ok "no apply before production has its own list" $?
Q -c "create schema staging_meta; create table staging_meta.applied (name text)"; out=$(bash $S/live-ledger.sh "$DB" 2>&1); [ $? != 0 ] && grep -q "staging marker" <<<"$out"; ok "a database with the staging marker is refused" $?; Q -c "drop schema staging_meta cascade" 2>/dev/null
Q -c "create function public.drifted() returns int language sql as 'select 1'"; out=$(bash $S/live-ledger.sh "$DB" 2>&1); [ $? != 0 ] && grep -q "> function public drifted()" <<<"$out" && [ "$(Q -c "select to_regnamespace('release_meta') is null")" = t ]; ok "a structure that differs from the files is refused, the difference is named, nothing is written" $?; Q -c "drop function public.drifted()"
bash $S/live-ledger.sh "$DB" | tail -1; [ "$(Q -c "select count(*) from release_meta.applied")" = "$(ls supabase/migrations | awk -v b=$BASE '{ if (substr($0,1,4)+0 <= b) n++ } END { print n }')" ]; ok "production's own list starts at $BASE" $?
out=$(bash $S/live-ledger.sh "$DB" 2>&1); [ $? != 0 ]; ok "the list can be started only once" $?
out=$(bash $S/live-apply.sh "$DB" E-0115-0125 2>&1); [ $? != 0 ] && grep -q "earlier group is not complete" <<<"$out"; ok "a later group is refused before the earlier ones" $?

echo "--- the rollout"
t0=$(date +%s); mkdir -p "$W/co" "$W/bad"; cp -r .github supabase "$W/co/"
if [ "${SUPABASE_LOCAL:-}" != 1 ]; then
  # A plain PostgreSQL has no pg_cron and pg_net, and shares its roles between databases. Those five rows, and only those,
  # may be red HERE; the real tool has no such list, and SUPABASE_LOCAL=1 (GitHub, both bases) runs it unchanged.
  cat > "$W/co/.github/scripts/live-check.sh" <<'L'
#!/usr/bin/env bash
out=$(bash "$(dirname "$0")/live-check-real.sh" "$@" 2>&1); rc=$?; echo "$out"; [ $rc = 0 ] && exit 0
red=$(grep -E '^(STOP|FAIL) ' <<<"$out" | sed -E 's/^[A-Z]+ +//; s/  — .*//'); [ -n "$red" ] || exit 1
! grep -vxE "the platform offers pg_net and pg_cron \(the sender's schedule\)|the sender's schedule exists \(every minute, the tick only\)|nobody but the database owner reads pg_net's queue \(the bearer header\)|no pre-request function is set for the API yet|the gate is set for this database only" <<<"$red" >/dev/null
L
  cp .github/scripts/live-check.sh "$W/co/.github/scripts/live-check-real.sh"
fi
apply() { (cd "$1" && bash .github/scripts/live-apply.sh "$DB" "$2"); }
for g in $(bash $S/live-steps.sh --list); do
  [ "$BASE" = 93 ] && [ "$g" = A-0078-0093 ] && { out=$(bash $S/live-apply.sh "$DB" $g 2>&1); [ $? = 0 ] && grep -q "already complete" <<<"$out"; ok "$g: already in place, only checked" $?; continue; }
  if [ "$g" = D-0105-0114 ]; then   # a failure in the middle of a group: rolled back whole, continued after the fix
    cp -r "$W/co/." "$W/bad/"; echo "select 1/0;" >> "$W/bad/supabase/migrations/$(ls supabase/migrations | grep ^0108)"
    out=$(apply "$W/bad" $g 2>&1); [ $? != 0 ] && grep -q "0108 failed and was rolled back as a whole" <<<"$out" && [ "$(Q -c "select max(name collate \"C\") from release_meta.applied where name < '0111'")" = "$(ls supabase/migrations | grep ^0107)" ]
    ok "a planted failure in 0108 stops the group; 0105-0107 stay, 0108 left nothing" $?
  fi
  if [ "$g" = G-0136-0149 ]; then   # the connection dies while a migration runs
    f=$(ls supabase/migrations | grep ^0140); { echo "select pg_sleep(30);"; cat "supabase/migrations/$f"; } > "$W/bad/supabase/migrations/$f"
    (apply "$W/bad" $g > "$W/kill" 2>&1) & p=$!
    for i in $(seq 1 120); do k=$(Q -c "select count(pg_terminate_backend(pid)) from pg_stat_activity where query like 'select pg_sleep(30)%' and pid <> pg_backend_pid()"); [ "$k" != 0 ] && break; sleep 0.5; done; wait $p; rc=$?
    [ $rc != 0 ] && grep -q "0140 failed and was rolled back as a whole" "$W/kill" && [ "$(Q -c "select count(*) from release_meta.applied where name like '0140%'")" = 0 ]; ok "a connection lost during 0140: the database says rolled back, the list agrees" $?
  fi
  if [ "$g" = E-0115-0125 ]; then   # COMMIT done, its confirmation lost: psql reports failure once after a real commit
    mkdir -p "$W/bin"; printf '#!/usr/bin/env bash\n%s "$@"; rc=$?\ncase " $* " in *" -q -1 -f "*) [ -e %s ] || { touch %s; exit 2; } ;; esac\nexit $rc\n' "$(command -v psql)" "$W/once" "$W/once" > "$W/bin/psql"; chmod 755 "$W/bin/psql"
    out=$(PATH="$W/bin:$PATH" apply "$W/co" $g 2>&1); rc=$?; [ $rc = 0 ] && grep -q "0115 IS APPLIED although the confirmation was lost" <<<"$out"; ok "a lost confirmation after COMMIT: the database says committed, the postcheck decides, nothing is applied twice" $?
    [ $rc = 0 ] || echo "$out" | grep -v "^ok " | tail -25
    [ $rc = 0 ] && { ok "$g: applied with every check" 0; continue; }
  fi
  a=$(date +%s%N); out=$(apply "$W/co" $g 2>&1); rc=$?; ms=$(( ($(date +%s%N) - a) / 1000000 ))
  [ $rc = 0 ] || { echo "$out" | grep -vE "^ok " | tail -12; }
  grep "expected on Supabase" <<<"$out" | sed "s/^/      /"; ok "$g: applied with every check, $ms ms" $rc; [ $rc = 0 ] || exit 1
done
echo "all groups: $(( $(date +%s) - t0 )) s here, failures and restarts included"
out=$(apply "$W/co" J-0175-0178 2>&1); [ $? = 0 ] && grep -q "already complete" <<<"$out"; ok "running the last group again changes nothing and checks it" $?
out=$(bash $S/live-identify.sh "$DB" "$last" 2>&1); rc=$?; echo "$out"
# a plain PostgreSQL has no pg_cron: exactly the two scheduled jobs may be missing HERE; on Supabase's stack nothing may
if [ $rc != 0 ] && [ "${SUPABASE_LOCAL:-}" != 1 ]; then [ "$(grep -c '^[<>]' <<<"$out")" = 2 ] && [ "$(grep -c '^< scheduled job matchslot-' <<<"$out")" = 2 ]; rc=$?; fi
ok "the structure is exactly the repository's $last, definition by definition" $rc
if [ -f $S/production-attest.sh ]; then bash $S/production-attest.sh "$DB" "$W/att.json"; ok "the production attestation can be read" $?; fi

[ "$(Q -c "select demo_clubs_hidden() and exists (select 1 from clubs where is_demo)")" = t ]; ok "the demo club is still there and hidden" $?
if [ "${SUPABASE_LOCAL:-}" != 1 ]; then out=$(python3 supabase/tests/promotion/demo_hidden.py "$DBN"); echo "$out" | grep -E "fixture|places"; grep -q "^fixture: ok" <<<"$out" && grep -qE "^hide_demo_clubs=false new player: [1-9][0-9]" <<<"$out" && [ "$(sed -n '/=true/,$p' <<<"$out" | grep -E '^ +(table|function)' | grep -vc 'table public_occupancy')" = 0 ]; ok "a visitor and a new player find the demo club nowhere (only nameless time slots), and find it when the switch is off" $?; fi

echo "--- the data"
digest > "$W/after"
LC_ALL=C join -a1 -o 0,1.2,1.3,2.2,2.3 -e none "$W/before" "$W/after" | awk '$2 != $4 || $3 != $5 { print $1, $2 "→" $4 }' > "$W/changed"
grep -vE "$(paste -sd'|' <<'L'
^sports\.
^app_settings\.
^notifications\.body 
^towns\.
^districts\.
^governorates\.
L
)" "$W/changed" > "$W/unexpected"
echo "columns changed by the migrations: $(cut -d' ' -f1 "$W/changed" | paste -sd' ')"
head -20 "$W/unexpected" | sed 's/^/      unexpected: /'; [ ! -s "$W/unexpected" ]; ok "every other column of every old table is unchanged, row for row" $?
Q -f supabase/live/live_snapshot.sql -F'|' > "$W/snap1"; diff "$W/snap0" "$W/snap1" > "$W/sd"; [ "$(grep -c '^[<>] bookings\|^[<>] profiles\|^[<>] payments\|^[<>] auth' "$W/sd")" = 0 ]; ok "the rollout's own before/after snapshot: bookings, payments, people identical" $?
[ "$(Q -c "select count(*) from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id and a.period && b.period where a.status in ('confirmed', 'pending') and b.status in ('confirmed', 'pending')")" = 0 ]; ok "no two live bookings overlap" $?

echo "--- safety on the migrated data"
as() { psql "$DB" -X -q -At -c "begin" -c "set local role $1" -c "select set_config('request.jwt.claims', '$2', true), set_config('request.jwt.claim.sub', '$3', true)" -c "$4" -c "rollback" 2>&1 | sed '1d'; }
P=5e000000-0000-4000-8000-000000000020; O=5e000000-0000-4000-8000-000000000021
u() { as authenticated "{\"sub\":\"$1\",\"role\":\"authenticated\"}" "$1" "$2"; }
r=$(Q -c "select string_agg(tablename, ' ') from pg_tables where schemaname = 'public' and not rowsecurity"); [ -z "$r" ]; ok "row security is on for every table${r:+ (not: $r)}" $?
r=$(u $P "select count(*) from bookings where player_id is distinct from '$P'"); [ "$r" = 0 ] || grep -q "permission denied" <<<"$r"; ok "a player reads nobody else's bookings ($r)" $?
r=$(u $P "select count(*) from notifications where profile_id <> '$P'"); [ "$r" = 0 ]; ok "a player reads nobody else's notices ($r)" $?
r=$(u $P "select phone from profiles where id = '$O'"); [ -z "$r" ] || grep -q "permission denied" <<<"$r"; ok "a player cannot read another's phone number" $?
r=$(as anon '{"role":"anon"}' '' "select count(*) from profiles"); [ "$r" = 0 ] || grep -q "permission denied" <<<"$r"; ok "a visitor reads no profile ($(cut -c1-60 <<<"$r"))" $?
r=$(u $P "update profiles set roles = '{admin}' where id = '$P' returning roles"); [ "$(Q -c "select roles from profiles where id = '$P'")" = "{}" ] && ! grep -q admin <<<"$r"; ok "a player cannot make themself an admin ($(head -1 <<<"$r" | cut -c1-60))" $?
r=$(u $P "insert into bookings (club_id, court_id, player_id, source, start_at, end_at, created_by) select club_id, id, '$P', 'app', now() + interval '50 days', now() + interval '50 days 1 hour', '$P' from courts limit 1"); grep -q "ERROR" <<<"$r"; ok "a player cannot write a booking around the functions" $?
r=$(u $P "select name from release_meta.applied limit 1"); grep -q "permission denied" <<<"$r"; ok "production's list is closed to client roles" $?
r=$(Q -c "insert into bookings (club_id, court_id, player_id, status, source, start_at, end_at, created_by, price_usd) select club_id, court_id, player_id, 'confirmed', 'app', date_trunc('hour', start_at), date_trunc('hour', start_at) + interval '60 minutes', created_by, 1 from bookings where status = 'confirmed' and player_id is not null and start_at > now() order by start_at limit 1" 2>&1); grep -qiE "exclusion constraint|slot_taken|overlap|conflict" <<<"$r"; ok "a double booking is refused by the database itself ($(grep -m1 ERROR <<<"$r" | cut -c1-90))" $?
[ "$(Q -c "select string_agg(key || '=' || value, ' ' order by key) from app_settings where key in ('legacy_booking', 'photo_uploads_paused', 'push_delivery')")" = "legacy_booking=refused photo_uploads_paused=on push_delivery=off" ]; ok "old booking route closed, photo uploads paused, push off" $?
[ "$(Q -c "select count(*) from clubs where payment_mode <> 'at_desk' and not is_demo")" = 0 ] && [ "$(Q -c "select coalesce(nullif(current_setting('app.payment_provider', true), ''), 'none')")" = none ]; ok "every real club is paid at the desk and no payment provider is set" $?
r=$(Q -c "select string_agg(code::text, ' ' order by code::text) from sports where not active"); echo "      sports switched off: $r"
[ $bad = 0 ] && echo "PRODUCTION ROLLOUT REHEARSAL from $BASE: PASS" || echo "PRODUCTION ROLLOUT REHEARSAL from $BASE: FAIL"; exit $bad
