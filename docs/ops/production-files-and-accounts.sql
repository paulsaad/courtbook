-- READ ONLY, production: which files exist outside the database, and how many accounts. No name, address or content is shown.
-- Supabase -> LIVE project -> SQL Editor -> paste -> Run.
select 'files in ' || b.id as what, count(o.id)::text || ' (' || coalesce(pg_size_pretty(sum((o.metadata->>'size')::bigint)), '0 bytes') || ')' as found
  from storage.buckets b left join storage.objects o on o.bucket_id = b.id group by b.id
union all select 'files changed in the last 7 days', count(*)::text from storage.objects where updated_at > now() - interval '7 days'
union all select 'accounts', count(*)::text from auth.users
union all select 'accounts that are admin', count(*)::text from profiles where 'admin' = any(roles)
union all select 'accounts that signed in during the last 7 days', count(*)::text from auth.users where last_sign_in_at > now() - interval '7 days'
order by 1;
