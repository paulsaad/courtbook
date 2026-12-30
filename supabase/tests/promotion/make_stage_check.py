#!/usr/bin/env python3
"""Writes docs/ops/production-stage-check.sql, the one query Paul can run in production's SQL Editor, from the same text
live-identify.sh uses. --check compares instead of writing."""
import hashlib, pathlib, sys
R = pathlib.Path(__file__).resolve().parents[3]
s = (R / "supabase/live/production_inventory.sql").read_text()
a, b = s.index("with ns as ("), s.index(' order by replace(s.x')
head, tail = s[a:b].split("select regexp_replace(x, ", 1)
md5 = lambda n: hashlib.md5((R / f"supabase/live/production_inventory/{n}.txt").read_bytes()).hexdigest()
raw = (R / "supabase/recovery/production_exact_0077.sql").read_text().rsplit("<> '", 1)[1].split("'")[0]
known = "\n".join(f"         when '{md5(n)}' then '{t}'" for n, t in (("0077", "exactly 0077"), ("0077-live", "exactly 0077, with the two recorded rights differences"), ("0093", "exactly 0093")))
out = f"""-- MatchSlot: what exactly is PRODUCTION? (version 2, 30 Dec: compares the definitions, not only the names)
-- Supabase -> the LIVE project (its address contains lgujfbwunokobjxlvpuf) -> SQL Editor -> new query -> paste ALL -> Run
-- -> Export -> Download CSV. READ ONLY: it changes nothing. It shows rules and names; no player's name, e-mail or message.
set local search_path = public, extensions;
{head.rstrip()},
inventory as (select regexp_replace(x, {tail})
select case md5(string_agg(x, E'\\n' order by x collate "C") || E'\\n')
{known}
         else 'different: send the CSV' end as production_is,
       count(*) as objects,
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and position(E'\\r' in prosrc) > 0) as functions_with_windows_line_ends,
       (select case md5(string_agg(p.oid::regprocedure::text || ' ' || md5(replace(p.prosrc, E'\\r\\n', E'\\n')), E'\\n' order by p.oid::regprocedure::text collate "C")) when '{raw}' then 'yes' else 'NO' end
          from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')) as code_is_0077_byte_for_byte,
       coalesce(to_regclass('staging_meta.applied')::text, 'none') as staging_marker_must_be_none,
       current_setting('server_version') as server,
       string_agg(x, E'\\n' order by x collate "C") as everything
from inventory;
"""
p = R / "docs/ops/production-stage-check.sql"
if "--check" in sys.argv:
    sys.exit(0 if p.read_text() == out else "docs/ops/production-stage-check.sql is not up to date: run make_stage_check.py")
p.write_text(out); print(len(out), "bytes")
