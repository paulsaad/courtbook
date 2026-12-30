#!/usr/bin/env bash
# Builds supabase/live/production_inventory/<stage>.txt from the migration files on a scratch LOCAL database; --check
# compares instead of writing. Run as the role postgres (sudo -u postgres).
set -u; cd "$(dirname "$0")/../../.."; D=prod_inventory; O=supabase/live/production_inventory; bad=0; N=$(mktemp)
put() {
  if [ "$2" = --check ]; then cmp -s "$N" "$O/$1.txt" && echo "ok   $1" || { echo "FAIL $1: run make_production_inventory.sh"; diff "$O/$1.txt" "$N" | head -5 | cut -c1-300; bad=1; }
  else cat "$N" > "$O/$1.txt" 2>/dev/null || cat "$N" > "/tmp/inventory_$1.txt"; echo "$1: $(wc -l < "$N") objects"; fi
}
set -- "${1:-write}"
last=$(ls supabase/migrations | sed -n 's/^\([0-9]\{4\}\)_.*/\1/p' | sort | tail -1)
psql -X -q -d postgres -c "drop database if exists $D with (force)" -c "create database $D" >/dev/null 2>&1 || exit 2
psql -X -q -d $D -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null 2>&1 || exit 2
psql -X -q -d $D -v ON_ERROR_STOP=1 -f supabase/tests/promotion/production_shape.sql >/dev/null || exit 2
for f in supabase/migrations/*.sql; do
  psql -X -q -d $D -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>&1 || { echo "$f failed"; exit 1; }
  n=$(basename "$f"); n=${n:0:4}
  case "$n" in 0077|0093|0104|"$last") ;; *) continue ;; esac
  psql -X -q -At -d $D -v ON_ERROR_STOP=1 -f supabase/live/production_inventory.sql > "$N" || exit 1
  # a plain PostgreSQL has no pg_cron: the two scheduled jobs, as the migrations' own cron.schedule lines say them
  if [ "$n" \> 0162 ]; then
    grep -qF "cron.schedule('matchslot-push-send', '* * * * *', 'select public.push_send_tick()')" supabase/migrations/0157_*.sql && grep -qF "cron.schedule('matchslot-lesson-requests-expire', '*/10 * * * *', 'select public.expire_lesson_requests()')" supabase/migrations/0163_*.sql || { echo "the schedules changed"; exit 1; }
    printf '%s\n' 'scheduled job matchslot-push-send * * * * * active=true select public.push_send_tick()' 'scheduled job matchslot-lesson-requests-expire */10 * * * * active=true select public.expire_lesson_requests()' >> "$N"; LC_ALL=C sort -o "$N" "$N"
  fi
  put "$n" "$1"
  if [ "$n" = 0077 ]; then
    python3 supabase/tests/promotion/make_exact_0077.py -d $D $([ "$1" = --check ] && echo --check) || bad=1
    # production as it is recorded since 14 November: two trigger functions without a right nobody needs
    psql -X -q -d $D -v ON_ERROR_STOP=1 -f supabase/tests/promotion/production_0077_live.sql || exit 1
    psql -X -q -At -d $D -v ON_ERROR_STOP=1 -f supabase/live/production_inventory.sql > "$N" || exit 1; put 0077-live "$1"
    psql -X -q -d $D -v ON_ERROR_STOP=1 -c "grant execute on function price_rules_no_overlap(), sync_match_with_booking() to authenticated" || exit 1
  fi
done
psql -X -q -d postgres -c "drop database $D" >/dev/null 2>&1; exit $bad
