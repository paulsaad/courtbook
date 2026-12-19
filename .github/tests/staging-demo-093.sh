#!/usr/bin/env bash
# Rehearsal of the staging demo-093 step (.github/scripts/demo-093.sh), LOCALLY: a scratch copy of club090 (s9) with
# s10–s12 applied (0154–0161), made to look like staging (staging_meta marker at 0161, Supabase's auth columns and
# session tables, a real person with an e-mail account), and the local stand-in for Supabase Auth's admin API.
#   PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD=<local> bash .github/tests/staging-demo-093.sh
set -u
cd "$(dirname "$0")/../.." || exit 2
S=demo093_staging; FAILS=0; n=0; PORT=54997; TMP=$(mktemp -d)
cleanup() { [ -n "${MOCK:-}" ] && kill "$MOCK" 2>/dev/null; rm -rf "$TMP" "/tmp/fake-auth-$PORT.mode"; psql -q -d postgres -c "drop database if exists $S" >/dev/null 2>&1; }
trap cleanup EXIT
ok() { n=$((n+1)); if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); sed 's/^/        | /' "$TMP/last.out" | tail -6; fi; }
q() { psql -X -At -d $S -c "$1" 2>&1; }
DBL="postgresql://$PGUSER:$PGPASSWORD@127.0.0.1:${PGPORT:-5432}/$S?sslmode=disable"
b64() { printf '%s' "$1" | base64 -w0 | tr '+/' '-_' | tr -d '='; }
KEY_OK="$(b64 '{"alg":"HS256"}').$(b64 '{"ref":"pwznauyioqykdwodwpvx","role":"service_role"}').c2ln"
run() { env DB="${XDB:-$DBL}" STAGING_SUPABASE_URL=https://pwznauyioqykdwodwpvx.supabase.co STAGING_SERVICE_ROLE_KEY="$KEY_OK" STAGING_REVIEWER_PASSWORD="${PW-rehearsal-password-1}" \
          FX_REHEARSAL=1 FX_API_BASE="http://127.0.0.1:$PORT" OP="$1" AUTHORIZE="${2:-}" bash .github/scripts/demo-093.sh > "$TMP/last.out" 2>&1; }
has() { grep -q "$1" "$TMP/last.out"; }
outside() { q "select md5(concat_ws('|',
  (select string_agg(to_jsonb(b)::text, '|' order by b.id) from bookings b join clubs c on c.id = b.club_id where c.fixture_generation is null),
  (select string_agg(to_jsonb(c)::text, '|' order by c.id) from clubs c where c.fixture_generation is null),
  (select string_agg(to_jsonb(s)::text, '|' order by s.club_id, s.profile_id) from club_staff s join clubs c on c.id = s.club_id where c.fixture_generation is null),
  (select string_agg(u.id::text || coalesce(u.email, ''), '|' order by u.id) from auth.users u where u.id::text not like 'd0930000%')))"; }
SU="Set up the demo club on staging"; SU=${SU,}; RF="refresh the demo club on staging"; RM="remove the demo club on staging"

psql -q -d postgres -c "drop database if exists $S" -c "create database $S template club090" >/dev/null || exit 2
q "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[01]_*.sql; do
  psql -X -q -d $S -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>"$TMP/m.err" || { echo "$f did not apply"; head -3 "$TMP/m.err"; exit 2; }
done
q "create schema staging_meta; create table staging_meta.applied (name text primary key, sha text, applied_at timestamptz default now()); insert into staging_meta.applied values ('0160_coaching_chat_lifecycle.sql', 'rehearsal')" >/dev/null
q "alter table auth.users add column if not exists email_confirmed_at timestamptz, add column if not exists created_at timestamptz default now(), add column if not exists encrypted_password text, add column if not exists phone text, add column if not exists banned_until timestamptz" >/dev/null
q "create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz default now());
   create table auth.refresh_tokens (id bigserial primary key, token text, user_id varchar(255), session_id uuid references auth.sessions(id) on delete cascade, revoked boolean default false)" >/dev/null
q "insert into auth.users (id, email, email_confirmed_at) values ('11111111-2222-4333-8444-555555555555', 'real.person@example.test', now())" >/dev/null
node .github/tests/fake-auth-admin.mjs $PORT "$DBL" "$KEY_OK" & MOCK=$!; printf '' > "/tmp/fake-auth-$PORT.mode"
for _ in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.5; done   # CI: wait until the stand-in listens
OUT0=$(outside)

run setup "set up demo"; ok "R1 setup with another phrase: refused" $(has "needs authorize exactly" && echo 0 || echo 1)
XDB="postgresql://postgres.lgujfbwunokobjxlvpuf:x@aws-0-eu-central-1.pooler.supabase.com:5432/postgres" run setup "$SU"; ok "R2 a live address: refused" $(has "LIVE project" && echo 0 || echo 1)
run setup "$SU"; ok "R3 staging below s12 (0161 not recorded): refused before any sign-in" $(has "not at stage s12" && [ "$(q "select count(*) from auth.users where id::text like 'd093%'")" = 0 ] && echo 0 || echo 1)
q "insert into staging_meta.applied values ('0161_s12_internal_helper_grants.sql', 'rehearsal')" >/dev/null
cp supabase/fixtures/demo-093/refresh.sql "$TMP/r.bak"; echo "-- edited" >> supabase/fixtures/demo-093/refresh.sql
run setup "$SU"; rc=$?; cp "$TMP/r.bak" supabase/fixtures/demo-093/refresh.sql
ok "R4 an edited refresh.sql: refused" $([ $rc -ne 0 ] && has "not the reviewed file" && echo 0 || echo 1)
q "update auth.users set email = 'matchslot.contact+demo-maya@gmail.com' where id = '11111111-2222-4333-8444-555555555555'" >/dev/null
run setup "$SU"; ok "R5 a real account already uses a demo address: refused before any sign-in" $(has "another account already uses" && [ "$(q "select count(*) from auth.users where id::text like 'd093%'")" = 0 ] && echo 0 || echo 1)
q "update auth.users set email = 'real.person@example.test' where id = '11111111-2222-4333-8444-555555555555'" >/dev/null
PW=short run setup "$SU"; ok "R6 a short reviewer password: refused" $(has "at least 12 characters" && echo 0 || echo 1)
# a failure part way through the sign-ins (the API is several separate calls), then setup again finishes them
printf 'fail:POST:2' > "/tmp/fake-auth-$PORT.mode"; run setup "$SU"; rc=$?; printf '' > "/tmp/fake-auth-$PORT.mode"
ok "S1 an API outage after two sign-ins: stops, says so, no demo data" $([ $rc -ne 0 ] && has "create failed" && [ "$(q "select count(*) from clubs where fixture_generation = 'dfx-093-demo.1-g1'")" = 0 ] && echo 0 || echo 1)
run setup "$SU"; ok "S2 setup again: sign-ins finished, club set up, refreshed, verified" $(has "demo-093 setup: done and verified" && has "verify PASS: 14 of 14" && echo 0 || echo 1)
run setup "$SU"; ok "S3 a second setup: refused (the club exists)" $(has "exists already" && echo 0 || echo 1)
run verify; ok "S4 verify: 14/14, read only" $(has "verify PASS: 14 of 14" && echo 0 || echo 1)
run refresh "$RF"; ok "S5 refresh: already current" $(has "already current" && has "refresh: done and verified" && echo 0 || echo 1)
q "insert into auth.sessions (user_id) values ('d0930000-0000-4000-8000-000000000001'), ('d0930000-0000-4000-8000-000000000004')" >/dev/null
run check; ok "S6 check: club live, 5 sign-ins, 2 sessions" $(has "demo club: live, sign-ins: 5, open sessions: 2" && echo 0 || echo 1)
run remove "$RM"; ok "S7 remove: club hidden, sessions ended" $(has "club hidden, sessions ended" && [ "$(q "select count(*) from auth.sessions")" = 0 ] && echo 0 || echo 1)
run verify; ok "S8 verify after removal: fails" $(has "verify FAILED" && echo 0 || echo 1)
ok "S9 real data unchanged throughout (bookings, clubs, staff, sign-ins outside the demo)" $([ "$(outside)" = "$OUT0" ] && echo 0 || echo 1)
echo "staging demo-093 rehearsal: $((n - FAILS)) of $n passed"; [ $FAILS = 0 ]
