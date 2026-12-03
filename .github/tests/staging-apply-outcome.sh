#!/usr/bin/env bash
# Rehearses how staging-db.yml's apply step reports a migration whose psql run FAILED: the outcome is read from
# staging_meta.applied (written in the migration's own transaction), never assumed. LOCAL ONLY; never touches staging.
#   sudo -u postgres env PATH=$PATH bash .github/tests/staging-apply-outcome.sh
#   Cases: a SQL error (rolled back); the connection lost AFTER the commit (applied, the job did not get the answer);
#   the database unreachable afterwards (undetermined). A fake psql in front of the real one simulates the last two.
set -u
cd "$(dirname "$0")/../.."
S=courtbook_wfout; FAILS=0
export DB="postgresql:///$S" REF=localrehearsal GITHUB_SHA=0000000rehearsal
ok() { if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); fi; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"; psql -q -d postgres -c "drop database if exists $S" >/dev/null 2>&1' EXIT
REAL=$(command -v psql)
step() { python3 -c "import sys,yaml; w=yaml.safe_load(open(sys.argv[2] + '/.github/workflows/staging-db.yml')); r=[s['run'] for j in w['jobs'].values() for s in j['steps'] if s.get('name')==sys.argv[1]]; assert len(r)==1; print(r[0])" "$1" "$2"; }
APPLY="Apply exactly the migrations named"
applied() { "$REAL" -At -d $S -c "select coalesce(string_agg(left(name,4), ' ' order by name), '-') from staging_meta.applied where name >= '0093'"; }
"$REAL" -q -d postgres -c "drop database if exists $S" -c "create database $S" >/dev/null
"$REAL" -q -d $S -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
"$REAL" -q -d $S -c "create schema staging_meta; create table staging_meta.applied (name text primary key, applied_at timestamptz not null default now(), sha text)" >/dev/null
for f in $(ls supabase/migrations/*.sql | sort); do
  n=$(basename "$f"); [ "${n:0:4}" \< 0094 ] || continue
  { cat "$f"; echo; echo "insert into staging_meta.applied (name) values ('$n');"; } | "$REAL" -q -d $S -v ON_ERROR_STOP=1 -1 >/dev/null 2>&1 || { echo "setup failed: $n"; exit 2; }
done
"$REAL" -q -d $S -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null || exit 2
# a scratch checkout, so planted failures never touch this one
mkdir -p "$TMP/co" "$TMP/bin"; cp -r .github supabase "$TMP/co/"
run() { (cd "$TMP/co" && env PATH="$TMP/bin:$PATH" MIGRATIONS="$1" bash -e -c "$(step "$APPLY" "$TMP/co")") 2>&1; }
fake() {  # $1 = mode: after_commit (the migration's transaction runs, then psql reports failure) | down (every later call fails)
  cat > "$TMP/bin/psql" <<SH
#!/usr/bin/env bash
if [ -f "$TMP/down" ]; then echo "psql: connection lost (rehearsal)" >&2; exit 2; fi
case " \$* " in *" -1 "*)
  "$REAL" "\$@"; rc=\$?
  [ "$1" = down ] && touch "$TMP/down"
  [ \$rc = 0 ] && { echo "psql: server closed the connection unexpectedly (rehearsal)" >&2; exit 2; }
  exit \$rc ;;
esac
exec "$REAL" "\$@"
SH
  chmod +x "$TMP/bin/psql"; rm -f "$TMP/down"
}
nofake() { rm -f "$TMP/bin/psql" "$TMP/down"; }

# 1. a real SQL error in 0099: rolled back, not recorded, reported as rolled back
nofake; cp supabase/migrations/0099_*.sql "$TMP/0099.bak"; echo "select 1/0;  -- rehearsal: planted failure" >> "$TMP/co/supabase/migrations/$(basename supabase/migrations/0099_*.sql)"
out=$(run 0099); rc=$?
[ $rc != 0 ] && echo "$out" | grep -q "0099_.*failed; it was rolled back (not recorded" && [ "$(applied)" = 0093 ]
ok "a SQL error: reported rolled back, and it is (not recorded, nothing applied)" $?
cp "$TMP/0099.bak" "$TMP/co/supabase/migrations/$(basename supabase/migrations/0099_*.sql)"

# 2. the connection is lost after the commit: the job fails, and says the migration IS APPLIED
fake after_commit
out=$(run 0099); rc=$?
[ $rc != 0 ] && echo "$out" | grep -q "0099_.* IS APPLIED (committed and recorded" && ! echo "$out" | grep -q "rolled back" && [ "$(applied)" = "0093 0099" ]
ok "connection lost after the commit: reported IS APPLIED (never 'rolled back'); it is recorded" $?
nofake
out=$(run 0099); [ $? != 0 ] && echo "$out" | grep -q "already applied"; ok "  … and a re-run is refused as already applied" $?

# 3. the database unreachable after the failure: undetermined, never 'rolled back' or 'applied'
fake down
out=$(run 0100); rc=$?; nofake
[ $rc != 0 ] && echo "$out" | grep -q "0100_.*outcome could not be determined" && ! echo "$out" | grep -q "rolled back"
ok "database unreachable afterwards: reported undetermined, with 'do not re-run'" $?
[ "$(applied)" = "0093 0099 0100" ]; ok "  … (here the commit had happened: the record shows it, the message did not guess)" $?

echo; [ $FAILS = 0 ] && echo "STAGING APPLY OUTCOME REHEARSAL: PASS" || echo "STAGING APPLY OUTCOME REHEARSAL: $FAILS FAILED"
exit $((FAILS > 0))
