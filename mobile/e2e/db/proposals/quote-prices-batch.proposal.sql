-- PROPOSAL for Main (not a migration of this repository): one call for the prices of many (court, start, end) triples.
-- Why: the native club page prices every free tile with quote_price, one request per (court, start): 174 requests for
-- one club day of 6 courts (perf campaign, 7 Dec; e2e/perf). The website does the same per pick.
-- Same price, by construction: every item is priced by quote_price itself (same rules, same visibility check, same
-- errors). An item that fails returns its error text instead of failing the batch. At most 400 items per call.
-- Used by the native harness as stage "0126perf" (pins.json) to prove the app's batch path against a real database.
create or replace function quote_prices(p_items jsonb)
returns table (court_id uuid, start_at timestamptz, end_at timestamptz, price numeric, error text)
language plpgsql stable security definer set search_path = public as $$
declare it jsonb;
begin
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'bad_items'; end if;
  if jsonb_array_length(p_items) > 400 then raise exception 'too_many_items'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    court_id := (it->>'court')::uuid; start_at := (it->>'start')::timestamptz; end_at := (it->>'end')::timestamptz;
    begin
      price := quote_price(court_id, start_at, end_at); error := null;
    exception when others then
      price := null; error := sqlerrm;
    end;
    return next;
  end loop;
end $$;
revoke all on function quote_prices(jsonb) from public;
grant execute on function quote_prices(jsonb) to anon, authenticated;
