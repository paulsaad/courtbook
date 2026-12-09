# Sourced by the local runners after build.sh: what this stage's LOCAL database offers, as CAPS for the journeys, so a
# journey that needs an interface the stage lacks is reported SKIPPED by jest (never a pass that checked nothing).
#   0130          booking_quote / reserve_quoted (Main's price acceptance)
#   0132          my_payment_state (authoritative payment state)
#   0133          hold_slot_core (legacy booking doors, Main #357)
#   summary       club_day_summary;  summary_after: with the keyset cursor;  order: club_day_order (§5 frozen listing)
CAPS=$(sudo -u postgres psql -X -At -d courtbook_api -c "
  select string_agg(c, ',') from (
    select '0130' c where to_regproc('public.reserve_quoted') is not null
    union all select '0132' where to_regproc('public.my_payment_state') is not null
    union all select '0133' where to_regproc('public.hold_slot_core') is not null
    union all select 'summary' where to_regproc('public.club_day_summary') is not null
    union all select 'summary_after' where exists (select 1 from pg_proc where proname = 'club_day_summary' and pg_get_function_identity_arguments(oid) like '%p_after%')
    union all select 'order' where to_regproc('public.club_day_order') is not null) x" 2>/dev/null)
export CAPS
echo "capabilities of this stage: ${CAPS:-none}"
