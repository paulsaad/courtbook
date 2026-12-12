// Review of #440 (12 Dec): an INDEPENDENT proof that a clean-up removed or modified nothing that is not the test's
// (not derived from the foreign keys). Every row of every table in public, auth and storage is copied before the
// clean-up and compared after; every row that disappeared, changed or appeared must name no real account and no real
// club (no top-level field equal to the id of an account or club that is not the test's). LOCAL rehearsals only.
export const snapshot = (sql, name) => sql(`drop table if exists ${name}; create table ${name} (t text, j jsonb);
  do $$ declare r record; begin
    for r in select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where n.nspname in ('public', 'auth', 'storage') and c.relkind = 'r' and c.relname not like 'zz\\_snap%' loop
      execute format('insert into ${name} select %L, to_jsonb(x) from %I.%I x', r.nspname || '.' || r.relname, r.nspname, r.relname);
    end loop; end $$;`);
/** rows that differ between two snapshots and name a real account or club: '' when none */
export const collateralDiff = (sql, before, after, testAccounts, testClubs) => sql(`with
  real_ids as (select j->>'id' id from ${before} where t = 'auth.users' and (j->>'id') <> all(${arr(testAccounts)})
               union select j->>'id' from ${before} where t = 'public.clubs' and (j->>'id') <> all(${arr(testClubs)})),
  diff as ((select 'removed or changed' k, t, j from ${before} except select 'removed or changed', t, j from ${after})
           union all (select 'added or changed', t, j from ${after} except select 'added or changed', t, j from ${before}))
  select coalesce(string_agg(k || ' ' || t || ' ×' || n, '; ' order by t), '') from (
    select k, t, count(*) n from diff d where exists (select 1 from jsonb_each_text(d.j) e where e.value in (select id from real_ids)) group by k, t) x`);
export const changedRows = (sql, before, after) => sql(`select (select count(*) from (select t, j from ${before} except select t, j from ${after}) a)
  || ' ' || (select count(*) from (select t, j from ${after} except select t, j from ${before}) b)`);
const arr = (a) => `array[${a.map((x) => `'${x}'`).join(",")}]::text[]`;
