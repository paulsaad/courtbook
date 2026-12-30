-- What a hosted Supabase project has and the test stand-in (supabase_shim.sql) lacks, or the other way round.
create publication supabase_realtime;
do $$ begin if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator noinherit login; end if; grant anon, authenticated, service_role to authenticator; end $$;
-- the stand-in's own example of an old policy and bucket is not production's
drop policy "legacy: signed-in users may write" on storage.objects;
delete from storage.buckets where id = 'avatars';
alter table storage.buckets enable row level security;   -- as Supabase has it (real stack, 30 Dec)
