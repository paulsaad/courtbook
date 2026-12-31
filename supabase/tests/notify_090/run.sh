#!/usr/bin/env bash
# WS8 (16 Dec night): the club-application e-mail, end to end on a scratch database with a fake mailer (integration.ts).
# LOCAL ONLY; never sends. Needs esbuild (npm ci) and pg in PG_MODULE.
#   PSQL="sudo -u postgres psql" PG_MODULE=/tmp/pgdeps/node_modules bash supabase/tests/notify_090/run.sh
# CONTROL=no_backoff: a failed delivery is due again at once (no back-off) -> N3 must fail.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=notify090_q; PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules}
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template ${SRC:-courtbook_test}" >/dev/null 2>&1 || { echo "needs courtbook_test"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
. supabase/tests/lib/mutate.sh
[ "${CONTROL:-}" = no_backoff ] && mutate_fn $T 'finish_admin_notification(uuid,uuid,boolean,text)' "next_attempt_at = now() + least(interval '6 hours', interval '5 minutes' * power(3, greatest(n.attempts - 1, 0)))," "next_attempt_at = now(),"
mutation_required
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 | tail -1; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
U=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), 'notify@n.test', now()) returning id")
db "update profiles set age_confirmed_at = now(), age_confirmed_via = 'web' where id = '$U'" >/dev/null
TOWN=$(db "select id from towns limit 1")
rev() { db "select revision from club_applications where id = '$1'"; }
A=$(as "$U" "select club_application_save(null, 1, '{\"kind\":\"new_club\",\"country\":\"LB\",\"club_name\":\"Notify Courts\",\"sports\":[\"padel\"]}'::jsonb) ->> 'id'")
as "$U" "select club_application_save('$A', 2, '{\"revision\":$(rev "$A"),\"town_id\":\"$TOWN\",\"address\":\"Port road\",\"lat\":\"34.25\",\"lng\":\"35.66\",\"phone\":\"+961 6 555 555\"}'::jsonb)" >/dev/null
as "$U" "select club_application_save('$A', 3, '{\"revision\":$(rev "$A"),\"applicant_name\":\"Nadia N\",\"applicant_phone\":\"+961 3 777 888\",\"relationship\":\"owner\",\"verification_method\":\"official_page_code\",\"evidence\":\"SECRET-EVIDENCE-instagram-bio\",\"declaration\":true}'::jsonb)" >/dev/null
R=$(rev "$A"); as "$U" "select club_application_submit('$A', $R)" >/dev/null; as "$U" "select club_application_submit('$A', $R)" >/dev/null   # double click
[ "$(db "select status from club_applications where id = '$A'")" = submitted ] || { echo "fixture: not submitted"; exit 2; }
npx esbuild supabase/tests/notify_090/integration.ts --bundle --platform=node --format=cjs --tsconfig=tsconfig.json --external:pg --external:nodemailer --outfile=/tmp/notify090.cjs --log-level=error || exit 2
sudo -u postgres env NODE_PATH="$PG_MODULE" NOTIFY_DB_URL="postgresql:///$T?host=/var/run/postgresql" NOTIFY_APP="$A" node /tmp/notify090.cjs
