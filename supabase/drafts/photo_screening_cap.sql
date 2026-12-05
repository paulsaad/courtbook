-- DRAFT (#222, automatic photo screening): the global daily screening cap. NOT A MIGRATION; applied nowhere.
-- It becomes part of the screening migration (after 0114) once the design is approved; the number is assigned then.
--
-- Budget alerts only notify. This is the limit that stops spending (proposal §5.4): before ANY call to the screening
-- provider, the server takes one unit for today. Above the cap, uploads are refused and nothing is sent.
--   * atomic: one INSERT ... ON CONFLICT DO UPDATE ... WHERE used < cap; concurrent callers serialise on the day's row,
--     and the WHERE is re-checked on the latest row, so the count never passes the cap (tested with 60 parallel calls);
--   * server only: the website calls it with the service role; anon and authenticated cannot (and the function also
--     refuses any signed-in caller, as record_deletion_worker_run does);
--   * no personal data: one row per UTC day with a count. Rows older than 90 days are removed on the way.
--   * the cap is a parameter checked against a hard ceiling (1..5000), so a wrong configuration cannot remove it.

create table if not exists photo_screening_day (
  day  date primary key,
  used int  not null default 0 check (used >= 0)
);
alter table photo_screening_day enable row level security;   -- no policy: only the function below touches it
revoke all on photo_screening_day from public, anon, authenticated;

create or replace function take_photo_screening_unit(p_cap int default 500) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'utc')::date;
  taken boolean;
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;
  if p_cap is null or p_cap < 1 or p_cap > 5000 then raise exception 'screening_cap_invalid'; end if;
  insert into photo_screening_day as d (day, used) values (today, 1)
  on conflict (day) do update set used = d.used + 1 where d.used < p_cap
  returning true into taken;
  if random() < 0.01 then delete from photo_screening_day where day < today - 90; end if;
  return coalesce(taken, false);
end $$;
revoke all on function take_photo_screening_unit(int) from public, anon, authenticated;
grant execute on function take_photo_screening_unit(int) to service_role;

-- Read only, for the admin and the release checks: today's count, never per person.
create or replace function photo_screening_today() returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select used from photo_screening_day where day = (now() at time zone 'utc')::date), 0);
$$;
revoke all on function photo_screening_today() from public, anon, authenticated;
grant execute on function photo_screening_today() to service_role;
