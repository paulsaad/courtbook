-- NEGATIVE CONTROL (overnight 7→8 Dec, WS1 P0-A / WS17). Applied ONLY to a disposable local stage
-- "control-same-payment-<stage>" built on Main's 0132 (#357). It reintroduces the duplicate-charge path on purpose:
-- start_payment_attempt no longer refuses a second attempt on the SAME payment while an earlier attempt of it is
-- unresolved (rule S, invariant 1). Rule P (other payments) is left intact, so this control isolates rule S; the
-- payment-state control isolates rule P. P-23 and P0A-* must FAIL here.
-- It edits the live definition rather than copying Main's function, so it always breaks exactly what is deployed; if
-- Main's text changes so that nothing is replaced, the stage refuses to build (a control that breaks nothing would
-- prove nothing).
do $$
declare d text; n text;
begin
  select pg_get_functiondef('public.start_payment_attempt(uuid,uuid)'::regprocedure) into d;
  n := regexp_replace(d,
    'if exists \(select 1 from payment_attempts where payment_id = p\.id and provider_final_at is null\) then\s*raise exception ''other_payment_unresolved'';\s*end if;',
    '-- CONTROL: rule S removed', 'n');
  n := replace(n,
    'if payment_state_for(v_player, p.id)->>''state'' <> ''clear'' then',
    'if payment_state_for(v_player, p.id)->>''state'' <> ''clear'' and (payment_state_for(v_player, p.id)->>''payment_id'') is distinct from p.id::text then');
  if n = d or n !~ 'CONTROL: rule S removed' or n !~ 'is distinct from p\.id::text' then
    raise exception 'same-payment control: Main''s start_payment_attempt no longer has the expected rule S text; update the control';
  end if;
  execute n;
end $$;
