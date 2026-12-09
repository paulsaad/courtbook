-- NEGATIVE CONTROL (review of #353). Applied ONLY to the disposable local stage "control-payment-state": the
-- authoritative payment state always says "clear", so nothing refuses a second hold or a second attempt. P-20, P-21,
-- P-22 must FAIL on this stage (rule P removed); they pass on 080i8 (Main's 0132).
create or replace function payment_state_for(p_player uuid, p_except_payment uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$ select jsonb_build_object('v', 1, 'state', 'clear') $$;
