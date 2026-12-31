# WS3 (13 Dec): qualification of the price_acceptance journey's day-independence. LOCAL ONLY, sourced by
# supabase/tests/web_e2e/run.sh through E2E_HOOK (never set in CI), with the website and the scratch API up:
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh
#   PSQL="sudo -u postgres psql" JOURNEYS=price_acceptance E2E_HOOK=supabase/tests/web_e2e/price_qualify.sh bash supabase/tests/web_e2e/run.sh
# W  every weekday as the target date (seven consecutive dates), after the full core suite (courtbook_test)
# N  the date the journey computes one second before and one second after midnight Beirut (computed under libfaketime;
#    only that computation is faked: tokens and the website keep the real clock)
# R  three runs in a row on the same database, Saturday (the day of the left-behind $25 court rule)
# O  another order: three other journeys first, then price_acceptance
# C  the price rules and the club's payment mode are exactly as before (the journey restores what it changes)
# K  controls: the website shown a wrong quote ($1 more) must fail at Q1; a Saturday on which no time is free of a court
#    rule must fail (no free morning time), never pass by skipping
pq_n=0; pq_fail=0
pq_ok() { pq_n=$((pq_n+1)); if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; pq_fail=$((pq_fail+1)); fi; }
pq_q() { $PSQL -X -At -d "$API_DB" -c "$1"; }
pq_state() { pq_q "select md5(string_agg(r::text, '|' order by r.id)) || ' ' || (select payment_mode from clubs where slug = 'batroun') || ' ' || count(*) from price_rules r"; }
pq_k=0
pq_run() { E2E_PRICE_DAY="$1" node supabase/tests/web_e2e/price_acceptance.mjs > /tmp/courtbook-api/pq.out 2>&1; local rc=$?
  pq_k=$((pq_k+1)); cp /tmp/courtbook-api/pq.out "/tmp/courtbook-api/pq-$pq_k.out"; grep '^FAIL' /tmp/courtbook-api/pq.out | head -3 | sed 's/^/        | /'
  echo "      $1 ($(date -d "$1" +%a)): $(grep -m1 ' at .* on ' /tmp/courtbook-api/pq.out | sed 's/^ *//') — $(tail -1 /tmp/courtbook-api/pq.out)"; return $rc; }
PQ_STATE0=$(pq_state)
pq_mine() { pq_q "select count(*) from bookings where player_id = 'e2e00000-0000-4000-8000-000000000007' and status in ('pending', 'confirmed')"; }
PQ_MINE0=$(pq_mine)
PQ_TODAY=$(TZ=Asia/Beirut date +%F)
for k in 0 1 2 3 4 5 6; do
  d=$(date -d "$PQ_TODAY + $((6 + k)) days" +%F)
  pq_run "$d"; pq_ok "W$((k+1)) target $(date -d "$d" +%A) $d: every check passes" $?
done
FT=${LIBFAKETIME:-/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1}
PQ_SAT=$(for k in 0 1 2 3 4 5 6; do d=$(date -d "$PQ_TODAY + $((6 + k)) days" +%F); [ "$(date -d "$d" +%u)" = 6 ] && echo "$d"; done)
# the instants one second either side of the midnight that makes the computed date that Saturday (6 days before it)
PQ_MID=$(date -d "$PQ_SAT - 6 days" +%F)
pq_day_at() { LD_PRELOAD=$FT FAKETIME="@$1" FAKETIME_DONT_FAKE_MONOTONIC=1 TZ=UTC node -e 'process.stdout.write(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 6 * 86400e3)))'; }
PQ_M=$(date -d "TZ=\"Asia/Beirut\" $PQ_MID 00:00:00" +%s)
PQ_BEFORE=$(pq_day_at "$(TZ=UTC date -d "@$((PQ_M - 1))" '+%F %T')")
PQ_AFTER=$(pq_day_at "$(TZ=UTC date -d "@$((PQ_M + 1))" '+%F %T')")
pq_ok "N0 one second before midnight Beirut the journey targets $PQ_BEFORE (Friday), one second after $PQ_AFTER (Saturday)" \
  "$([ "$PQ_AFTER" = "$PQ_SAT" ] && [ "$(date -d "$PQ_BEFORE + 1 day" +%F)" = "$PQ_AFTER" ] && echo 0 || echo 1)"
pq_run "$PQ_BEFORE"; pq_ok "N1 before midnight: passes" $?
pq_run "$PQ_AFTER"; pq_ok "N2 after midnight (Saturday, the case that failed in CI): passes" $?
for r in 1 2 3; do pq_run "$PQ_SAT"; pq_ok "R$r Saturday again on the same database: passes" $?; done
for j in player_booking courts_list games; do node "supabase/tests/web_e2e/$j.mjs" > /tmp/courtbook-api/pq-other.out 2>&1 || echo "      (note: $j itself failed; see pq-other.out)"; done
pq_run "$PQ_SAT"; pq_ok "O1 after player_booking, courts_list, games: passes" $?
pq_ok "C1 price rules and payment mode exactly as before the qualification (nothing left behind)" "$([ "$(pq_state)" = "$PQ_STATE0" ] && echo 0 || echo 1)"
# K1: the quote shown to the player is $1 more than the rule (a display/quote defect): Q1 must fail
pq_q "alter function booking_quote(uuid, timestamptz, timestamptz) rename to booking_quote_ctl;
  create function booking_quote(p_court uuid, p_start timestamptz, p_end timestamptz) returns jsonb language sql stable as \$\$
    select r || jsonb_build_object('court_price', (r->>'court_price')::numeric + 1, 'total', (r->>'total')::numeric + 1,
                                   'at_club_amount', case when (r->>'at_club_amount')::numeric > 0 then (r->>'at_club_amount')::numeric + 1 else 0 end)
      from booking_quote_ctl(p_court, p_start, p_end) r \$\$;
  grant execute on function booking_quote(uuid, timestamptz, timestamptz) to anon, authenticated, service_role" >/dev/null
pq_run "$PQ_SAT"; rc=$?
pq_ok "K1 control: a quote \$1 above the rule is shown: the journey FAILS at Q1 (\$20.00 not shown)" "$([ $rc != 0 ] && grep -q '20\.00' /tmp/courtbook-api/pq.out && ! grep -q '^ok   Q1' /tmp/courtbook-api/pq.out && echo 0 || echo 1)"
pq_q "drop function booking_quote(uuid, timestamptz, timestamptz); alter function booking_quote_ctl(uuid, timestamptz, timestamptz) rename to booking_quote" >/dev/null
# K2: a court rule on every court of the club, Saturdays 10:00-14:00: nothing is free of a court rule; must FAIL, not pass
for w in "10:00 12:00" "12:00 14:00"; do set -- $w
  pq_q "insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label)
    select k.club_id, k.id, 32, '$1', '$2', 26, 'pq-control' from courts k join clubs c on c.id = k.club_id where c.slug = 'batroun'
       and not exists (select 1 from price_rules r where r.court_id = k.id and (r.weekday_mask & 32) <> 0 and r.start_time < '$2' and r.end_time > '$1')" >/dev/null
done
pq_run "$PQ_SAT"; rc=$?
pq_ok "K2 control: no Saturday morning time free of a court rule: the journey FAILS (never skips to a pass)" "$([ $rc != 0 ] && grep -q 'no free morning time' /tmp/courtbook-api/pq.out && echo 0 || echo 1)"
pq_q "delete from price_rules where label = 'pq-control'" >/dev/null
pq_run "$PQ_SAT"; pq_ok "K3 after the controls are undone: passes again" $?
pq_ok "C2 price rules and payment mode exactly as before (controls undone)" "$([ "$(pq_state)" = "$PQ_STATE0" ] && echo 0 || echo 1)"
pq_ok "C3 the player has no more upcoming bookings than before ($PQ_MINE0 -> $(pq_mine)): every run cancelled its own" "$([ "$(pq_mine)" = "$PQ_MINE0" ] && echo 0 || echo 1)"
echo "PRICE QUALIFICATION: $((pq_n-pq_fail)) of $pq_n"
[ $pq_fail = 0 ]
