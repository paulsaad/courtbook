-- A provider-independent payment provider for the simulator (campaign WS1), installed in a SCRATCH database only
-- (sim.sh refuses any other). It models what any card or wallet gateway can do, as far as MatchSlot's design depends on
-- it — not Whish, whose behaviour is unverified:
--   * it knows only the attempts it received (a start that never arrived is "unknown" to it);
--   * it may charge an attempt once, twice, with another amount or currency, or never;
--   * it may report a failure or an expiry, and may still take money afterwards (a late capture);
--   * it may reuse one of its own references for two attempts (a defect on its side);
--   * it pays money back only when asked, and a refund may fail, be repeated, or arrive late.
-- The server side mirrors src/lib/payments/attempts.ts: a callback is never believed; the server asks the provider for
-- the attempt's status and records THAT through record_attempt_result. Recording a refund mirrors the admin's
-- complete_fee_refund after the provider confirmed it.
create schema paysim;
create table paysim.received (attempt uuid primary key, state text not null default 'open' check (state in ('open', 'failed', 'expired')),
                              at timestamptz not null default now());
create table paysim.charges (ref text primary key, attempt text, amount numeric not null, currency text not null,
                             at timestamptz not null default now());
create table paysim.refunds (ref text primary key, charge_ref text not null references paysim.charges(ref), amount numeric not null,
                             at timestamptz not null default now());
create sequence paysim.seq;
-- a provider outage: while a row is here, every status question fails (the server records nothing, as attempts.ts)
create table paysim.down (since timestamptz primary key default now());
grant usage on schema paysim to service_role, authenticated;
grant all on all tables in schema paysim to service_role, authenticated;
grant usage on all sequences in schema paysim to service_role, authenticated;

-- the provider takes money for an attempt (a reference of its own unless one is forced)
create function paysim.pay(a uuid, amount numeric default null, currency text default 'USD', ref text default null) returns text
language sql as $$
  insert into paysim.charges (ref, attempt, amount, currency)
  values (coalesce(ref, 'G-' || nextval('paysim.seq')), a::text,
          coalesce(amount, (select amount_usd from public.payment_attempts where id = a)), currency)
  returning ref $$;

-- what the provider answers about one attempt: the first charge it took is its evidence
create function paysim.status(a uuid, out state text, out ref text, out amount numeric, out currency text)
language plpgsql as $$
begin
  if exists (select 1 from paysim.down) then raise exception 'provider_unavailable'; end if;
  select 'succeeded', c.ref, c.amount, c.currency into state, ref, amount, currency
  from paysim.charges c where c.attempt = a::text order by c.at, c.ref limit 1;
  if found then return; end if;
  select r.state into state from paysim.received r where r.attempt = a;
  if not found then state := 'unknown'; return; end if;
  if state = 'open' then state := 'pending'; end if;
end $$;

-- the server, after any callback, return page or sweep: ask the provider, record its answer ('unknown' = pending)
create function paysim.verify(a uuid) returns text language plpgsql as $$
declare s record;
begin
  select * into s from paysim.status(a);
  if s.state = 'succeeded' then return public.record_attempt_result(a, 'succeeded', s.ref, s.amount, s.currency); end if;
  return public.record_attempt_result(a, case s.state when 'unknown' then 'pending' else s.state end);
end $$;

-- the reconciliation run: every charge in the provider's own list, handed to reconcile_provider_charge one by one
-- (a refusal is reported for that charge and the run goes on, as src/lib/payments/reconcile.ts does)
create function paysim.reconcile() returns text language plpgsql as $$
declare c record; r text; acc text[] := '{}';
begin
  for c in select * from paysim.charges order by at, ref loop
    begin
      r := public.reconcile_provider_charge('whish', coalesce(c.attempt, ''), c.ref, c.amount, c.currency);
    exception when others then r := 'ERR ' || sqlerrm;
    end;
    acc := acc || (c.ref || '=' || r);
  end loop;
  return array_to_string(acc, ',');
end $$;

-- the sweep: every unresolved attempt asked about again. From 0132 an attempt is unresolved while provider_final_at is
-- null (also after CourtBook's own timeout); before it, only starting / open ones were asked about (attempts_to_check)
create function paysim.sweep() returns text language plpgsql as $$
declare a record; r text; acc text[] := '{}';
begin
  for a in select x.id from public.payment_attempts x where x.provider = 'whish'
             and case when to_jsonb(x) ? 'provider_final_at' then to_jsonb(x)->>'provider_final_at' is null
                      else x.status in ('starting', 'open') end
           order by x.created_at loop
    begin r := paysim.verify(a.id); exception when others then r := 'ERR ' || sqlerrm; end;
    acc := acc || r;
  end loop;
  return array_to_string(acc, ',');
end $$;

grant execute on all functions in schema paysim to service_role, authenticated;
