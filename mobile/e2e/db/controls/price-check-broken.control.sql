-- NEGATIVE CONTROL (review of #353). Applied ONLY to the disposable local stage "control-price", never anywhere else:
-- reserve_quoted's comparison of what was recorded with the accepted quote always says "equal". The price journeys
-- (PA-1, PA-2, PA-3, PA-7) and P-17..P-19 must FAIL on this stage; they pass on every real stage.
create or replace function quote_money_equal(a jsonb, b jsonb) returns boolean
language sql immutable set search_path = public as $$ select true $$;
