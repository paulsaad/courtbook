-- 0157 — stage s11 (after 0156): the push release's server side (Main, 18 Dec; Paul's overnight brief WS2–WS5).
--   A. Club settings save section by section on the server (WS4): set_club_location and set_club_hours write ONLY their
--      own columns. Each locks the club row, reads the other section's CURRENT values and calls update_club_settings
--      (0029, with every check 0136/0148 added: rank 2 or set-up assistance, validation), so a stale page can never
--      overwrite the other section, concurrently or not.
--   B. Decision emails are immutable (WS5): the email queued for a decision carries a snapshot of that decision (the
--      decision, its revision, the club's name and link, the reason, the wording inputs), written when it is taken;
--      claim_decision_emails sends the snapshot, never what a later revision of the application says.
--   C. MatchSlot administrators get an in-app notice for every submission and resubmission of a club application
--      (kind club_application_submitted, with application_id), one per submission revision: it is created from the same
--      deduplicated row as the email to MatchSlot. Never for the applicant themself.
--   D. Push (WS2/WS3): club application notices (decisions to the applicant, submissions to administrators) and photo
--      review notices are pushable, in a new category 'account' with ONE generic lock-screen text ("You have an account
--      update."); their payload carries the application's and club's ids (UUIDs only, no names). The Bell is unchanged.
--   E. The sender runs on a schedule (WS2): push_send_tick() calls the website's sender route once a minute through
--      pg_net, scheduled by pg_cron, where the platform offers both (Supabase does; a plain local PostgreSQL does not, and
--      then nothing is scheduled). Inert until BOTH: push_delivery 'on' AND the two Vault secrets push_send_url and
--      push_cron_secret exist. Nothing is activated by this file.
-- No BEGIN or COMMIT of its own (applied with psql -1).

-- ------------------------------------------------------------------ A. section saves
create or replace function public.set_club_location(p_club uuid, p_location text, p_town uuid, p_lat numeric, p_lng numeric)
returns void language plpgsql security definer set search_path = public as $$
declare c clubs%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_setup_can(p_club, 'hours') then raise exception 'forbidden'; end if;   -- before the lock: a stranger never locks a club
  select * into c from clubs where id = p_club for update;   -- the hours are read under the same lock they are written with
  if not found then raise exception 'not_found'; end if;
  perform update_club_settings(p_club, c.open_time, c.close_time, c.slot_minutes, c.min_booking_minutes, c.max_booking_minutes,
                               c.cancel_cutoff_hours, c.hold_minutes, c.booking_window_days, p_location, p_town, p_lat, p_lng);
end $$;
revoke all on function public.set_club_location(uuid, text, uuid, numeric, numeric) from public, anon;
grant execute on function public.set_club_location(uuid, text, uuid, numeric, numeric) to authenticated;

create or replace function public.set_club_hours(p_club uuid, p_open time, p_close time, p_slot int, p_min int, p_max int,
                                                 p_cutoff int, p_hold int, p_window int)
returns void language plpgsql security definer set search_path = public as $$
declare c clubs%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_setup_can(p_club, 'hours') then raise exception 'forbidden'; end if;   -- before the lock: a stranger never locks a club
  select * into c from clubs where id = p_club for update;   -- the location is read under the same lock
  if not found then raise exception 'not_found'; end if;
  perform update_club_settings(p_club, p_open, p_close, p_slot, p_min, p_max, p_cutoff, p_hold, p_window,
                               c.location_url, c.town_id, c.lat, c.lng);
end $$;
revoke all on function public.set_club_hours(uuid, time, time, int, int, int, int, int, int) from public, anon;
grant execute on function public.set_club_hours(uuid, time, time, int, int, int, int, int, int) to authenticated;

-- ------------------------------------------------------------------ B. immutable decision emails
alter table admin_notifications add column if not exists snapshot jsonb;

create or replace function club_app_notify_decision(p_app uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a club_applications%rowtype; club text; manager boolean; body text; snap jsonb;
begin
  select * into a from club_applications where id = p_app;
  if not found or a.status not in ('approved', 'rejected', 'changes_requested') then return; end if;
  club := coalesce(a.club_name, (select name from clubs where id = coalesce(a.club_id, a.target_club)), 'your club');
  manager := a.relationship = 'authorized_manager';
  body := left(case a.status
    when 'approved' then case when manager
      then 'Your application for ' || club || ' is approved. The verified owner owns the club and you are its manager: you can set it up now.'
      else 'Your application for ' || club || ' is approved. You are the club''s owner: set it up and publish it when it''s ready.' end
    when 'changes_requested' then 'MatchSlot asked for a change to your application for ' || club || ': ' || coalesce(a.decision_reason, '')
    else 'Your application for ' || club || ' was not approved: ' || coalesce(a.decision_reason, '') end, 500);
  -- 0157 (WS5): what the email will say is fixed NOW, with the decision; a later revision changes nothing in it
  snap := jsonb_build_object('decision', a.status, 'revision', a.revision, 'club_name', club,
            'club_slug', case when a.status = 'approved' then (select c.slug from clubs c where c.id = a.club_id) end,
            'kind', a.kind, 'relationship', a.relationship, 'reason', a.decision_reason, 'applicant_name', a.applicant_name);
  if not exists (select 1 from admin_notifications where dedupe_key = 'club_application_decision:' || a.id || ':' || a.revision || ':' || a.status) then
    insert into notifications (profile_id, kind, body, application_id, club_id)
    values (a.applicant, 'club_application', body, a.id, case when a.status = 'approved' then a.club_id end);
  end if;
  insert into admin_notifications (kind, application_id, dedupe_key, snapshot)
  values ('club_application_decision', a.id, 'club_application_decision:' || a.id || ':' || a.revision || ':' || a.status, snap)
  on conflict (dedupe_key) do nothing;
end $$;
revoke all on function club_app_notify_decision(uuid) from public, anon, authenticated;

create or replace function claim_decision_emails(p_limit int) returns table (id uuid, lease uuid, application_id uuid,
  decision text, revision int, club_name text, club_slug text, kind_of_application text, relationship text, reason text,
  applicant_name text, email text)
language plpgsql volatile security definer set search_path = public, auth as $$
declare tok uuid := gen_random_uuid();
begin
  return query
  with due as (
    select n.id from admin_notifications n
     where n.kind = 'club_application_decision' and n.status = 'pending' and n.next_attempt_at <= now()
       and (n.lease_until is null or n.lease_until < now())
     order by n.next_attempt_at limit greatest(1, least(p_limit, 50)) for update skip locked),
  upd as (update admin_notifications n set lease_until = now() + interval '5 minutes', lease_token = tok, attempts = n.attempts + 1
            from due where n.id = due.id returning n.*)
  -- 0157: the decision's own snapshot; a row queued before 0157 (no snapshot) falls back to the application as it is,
  -- but only while it is still at that decision's revision and status (otherwise it is not sent: see below)
  select u.id, tok, u.application_id,
         coalesce(u.snapshot->>'decision', split_part(u.dedupe_key, ':', 4)),
         coalesce((u.snapshot->>'revision')::int, a.revision),
         coalesce(u.snapshot->>'club_name', a.club_name, (select c.name from clubs c where c.id = coalesce(a.club_id, a.target_club))),
         case when u.snapshot is not null then u.snapshot->>'club_slug' else (select c.slug from clubs c where c.id = a.club_id) end,
         coalesce(u.snapshot->>'kind', a.kind), coalesce(u.snapshot->>'relationship', a.relationship),
         case when u.snapshot is not null then u.snapshot->>'reason' else a.decision_reason end,
         coalesce(u.snapshot->>'applicant_name', a.applicant_name), x.email::text
    from upd u join club_applications a on a.id = u.application_id join auth.users x on x.id = a.applicant
   where a.erased_at is null
     and (u.snapshot is not null
          or (a.revision::text = split_part(u.dedupe_key, ':', 3) and a.status = split_part(u.dedupe_key, ':', 4)));
end $$;
revoke all on function claim_decision_emails(integer) from public, anon, authenticated;
grant execute on function claim_decision_emails(integer) to service_role;
-- a pre-0157 row whose application has moved on is closed, not left to be claimed again and again
update admin_notifications n set status = 'dead', last_error = 'superseded_before_0157'
  from club_applications a
 where n.kind = 'club_application_decision' and n.status = 'pending' and n.snapshot is null and a.id = n.application_id
   and not (a.revision::text = split_part(n.dedupe_key, ':', 3) and a.status = split_part(n.dedupe_key, ':', 4));

-- ------------------------------------------------------------------ C. administrators' notice for each submission
create or replace function club_app_notify_admins() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind <> 'club_application_submitted' or new.application_id is null then return new; end if;
  -- one notice per administrator per submission revision (the email row is unique per revision); never the applicant;
  -- not an administrator whose account is closing or suspended
  insert into notifications (profile_id, kind, body, application_id)
  select p.id, 'club_application_submitted', 'New club application to review', new.application_id
    from profiles p
   where 'admin' = any(p.roles)
     and p.id <> (select a.applicant from club_applications a where a.id = new.application_id)
     and not exists (select 1 from account_deletions d where d.subject_id = p.id and d.status not in ('done', 'cancelled'))
     and not exists (select 1 from account_suspensions s where s.profile_id = p.id);
  return new;
end $$;
revoke all on function club_app_notify_admins() from public, anon, authenticated, service_role;   -- a trigger needs no EXECUTE grant
drop trigger if exists admin_notifications_notify_admins on admin_notifications;
create trigger admin_notifications_notify_admins after insert on admin_notifications
  for each row execute function club_app_notify_admins();

-- ------------------------------------------------------------------ D. push: the 'account' category
create or replace function push_category(p_kind text) returns text
language sql immutable set search_path = public as $$
  select case
    when p_kind in ('booking_confirmed', 'booking_changed', 'booking_cancelled', 'booking_cancelled_platform') then 'bookings'
    when p_kind in ('join_request', 'join_accepted', 'join_declined', 'player_removed', 'player_left', 'player_joined',
                    'match_cancelled', 'match_full_waiting', 'booking_moved', 'booking_unlinked', 'court_resolved', 'court_lost') then 'games'
    -- 0157: account events; no preference of their own (they follow only the phone's permission, like the Bell)
    when p_kind in ('club_application', 'club_application_submitted', 'photo_approved', 'photo_declined') then 'account'
  end;
$$;
revoke all on function push_category(text) from public, anon, authenticated;

-- the five texts; nothing else ever reaches a lock screen
create or replace function push_text(p_kind text, p_grouped boolean default false) returns text
language sql immutable set search_path = public as $$
  select case
    when p_kind = 'chat' and p_grouped then 'You have new messages.'
    when p_kind = 'chat' then 'You have a new message.'
    when push_category(p_kind) = 'games' then 'You have a game update.'
    when push_category(p_kind) = 'bookings' then 'You have a booking update.'
    when push_category(p_kind) = 'account' then 'You have an account update.'
  end;
$$;
revoke all on function push_text(text, boolean) from public, anon, authenticated;

-- the alert's payload names the application and (approved) the club, by id only: the app opens them signed in
do $$
declare def text; old text := '''b'', n.booking_id, ''m'', n.match_id, ''p'', j.profile_id';
        new text := '''b'', n.booking_id, ''m'', n.match_id, ''a'', n.application_id, ''c'', n.club_id, ''p'', j.profile_id';
        k int;
begin
  select pg_get_functiondef('public.claim_push_work(integer)'::regprocedure) into def;
  k := (length(def) - length(replace(def, old, ''))) / length(old);
  if k <> 1 then raise exception '0157: claim_push_work payload: % occurrences', k; end if;
  execute replace(def, old, new);
end $$;

-- ------------------------------------------------------------------ E. the schedule
-- The website's sender route is called once a minute with its bearer secret; both live in Supabase Vault (secrets
-- push_send_url and push_cron_secret), never in the repository. Without pg_net, Vault, either secret, or with
-- push_delivery 'off', the tick does nothing and says why (a code, never a secret).
create or replace function push_send_tick() returns text
language plpgsql security definer set search_path = public as $$
declare url text; secret text;
begin
  if not push_delivery_on() then return 'off'; end if;
  if to_regnamespace('net') is null or to_regclass('vault.decrypted_secrets') is null then return 'not_available'; end if;
  execute 'select (select decrypted_secret from vault.decrypted_secrets where name = ''push_send_url''),
                  (select decrypted_secret from vault.decrypted_secrets where name = ''push_cron_secret'')' into url, secret;
  if url is null or secret is null or url !~ '^https://[^/?#]+/api/internal/push/send$' then return 'not_configured'; end if;
  execute 'select net.http_get(url := $1, headers := jsonb_build_object(''authorization'', ''Bearer '' || $2), timeout_milliseconds := 55000)'
    using url, secret;
  return 'called';
end $$;
revoke all on function push_send_tick() from public, anon, authenticated, service_role;

do $$
begin
  -- a platform refusal here must not undo A–D: it is reported, and the postcheck says whether the schedule exists
  begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') and exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_net;
    create extension if not exists pg_cron;
    -- the queued requests hold the bearer secret for a moment: no client role reads pg_net's schema
    revoke all on all tables in schema net from public, anon, authenticated, service_role;
    revoke usage on schema net from public, anon, authenticated;
    if exists (select 1 from cron.job where jobname = 'matchslot-push-send') then
      perform cron.unschedule('matchslot-push-send');
    end if;
    perform cron.schedule('matchslot-push-send', '* * * * *', 'select public.push_send_tick()');
  else
    raise notice '0157: pg_cron or pg_net is not available here: the push schedule is not created (local or test database)';
  end if;
  exception when others then
    raise notice '0157: the push schedule could not be created (%): the postcheck reports it; nothing else is affected', sqlstate;
  end;
end $$;
