-- Production only, once, before 0078. Its functions of 0001-0077 were pasted from Windows, so their text has CR-LF line ends
-- (record of 14 Nov 2026). They behave the same, but later migrations and checks compare or edit function text byte by byte
-- (0100, 0136, 0137, 0148, ...; the check before 0093 stopped the rehearsal of 30 Dec). This writes each such function again,
-- itself, with CR-LF as LF. It proves inside the transaction that every function's text is then byte for byte the
-- repository's 0077 and that nothing else about any function changed; otherwise nothing happens at all.
-- It then gives signed-in users the two rights production lacks against the files (two trigger functions created there after
-- 0036). They open nothing: PostgreSQL refuses to call a trigger function directly. The check after 0149 counts them.
do $do$
declare r record; def text; was text; now_ text; n int := 0;
begin
  select string_agg(p.oid::text || ((to_jsonb(p) - 'prosrc' - 'proargdefaults')::text) || pg_get_function_arguments(p.oid), E'\n' order by p.oid) into was from pg_proc p where p.pronamespace = 'public'::regnamespace;
  for r in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p') and position(E'\r' in p.prosrc) > 0
             and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e') order by p.oid loop
    def := replace(pg_get_functiondef(r.oid), E'\r\n', E'\n');
    if position(E'\r' in def) > 0 then raise exception 'a carriage return that is not a line end, in %', r.oid::regprocedure; end if;
    execute def; n := n + 1;
  end loop;
  select string_agg(p.oid::text || ((to_jsonb(p) - 'prosrc' - 'proargdefaults')::text) || pg_get_function_arguments(p.oid), E'\n' order by p.oid) into now_ from pg_proc p where p.pronamespace = 'public'::regnamespace;
  if was is distinct from now_ then raise exception 'something other than the text of a function changed'; end if;
  if (select md5(string_agg(p.oid::regprocedure::text || ' ' || md5(p.prosrc), E'\n' order by p.oid::regprocedure::text collate "C"))
        from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'))
     <> 'a44176dbaf0d70e7e24c7a2e0dd45d8c' then raise exception 'the functions are not byte for byte those of the repository at 0077'; end if;
  raise notice '% functions: CR-LF to LF, nothing else', n;
end $do$;
grant execute on function price_rules_no_overlap(), sync_match_with_booking() to authenticated;
