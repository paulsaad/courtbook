-- Reverse of 0170 (stage s16, Main 26 Dec): the closed-account lockout and the two coaching clean-up triggers exactly as a
-- database at 0169 holds them (catalogue of a local build). WARNING: this brings the defect back (an account in an
-- upcoming lesson cannot be deleted). Run only on Paul's decision, as a reviewed forward step (staging-db applies no undo
-- by itself). Tested: 0169 -> 0170 -> this -> schema fingerprint equals 0169's (rollback_s16.sh).
CREATE OR REPLACE FUNCTION public.refuse_writes_by_closed_account()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if deletion_requested(auth.uid()) then raise exception 'account_closed'; end if;
  return null;
end $function$

;
CREATE OR REPLACE FUNCTION public.coaching_on_closing()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.status in ('requested', 'closing') and (tg_op = 'INSERT' or old.status not in ('requested', 'closing')) then
    perform coaching_withdraw(new.subject_id, true, true, 'account closing');
  end if;
  return new;
end $function$

;
CREATE OR REPLACE FUNCTION public.lesson_requests_on_account_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tg_table_name = 'account_deletions' then
    if new.status in ('requested', 'closing') then perform lesson_requests_close(new.subject_id); end if;
  elsif tg_table_name = 'account_suspensions' then
    perform lesson_requests_close(new.profile_id);
  elsif tg_table_name = 'coaches' then
    if new.blocked_at is not null and old.blocked_at is null then perform lesson_requests_close(new.profile_id); end if;
  end if;
  return new;
end $function$

;
