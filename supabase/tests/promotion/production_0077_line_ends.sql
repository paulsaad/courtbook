-- LOCAL ONLY. Gives a clean 0077 the exact bytes of production's functions (Paul's read-only query, 30 Dec 2026): CR-LF line
-- ends in all 131, and in these six one space on every blank line (31 lines). Stops unless the six are production's, byte
-- for byte (md5 of the text production returned).
do $x$
declare r record; t text;
begin
  for r in select p.oid, p.prosrc, s.digest from pg_proc p left join (values
    ('assert_valid_court_slot(uuid,uuid,timestamp with time zone,timestamp with time zone)', '7a47b4d50f45abe4ff1a5532779f1e54'),
    ('book_at_desk(uuid,timestamp with time zone,timestamp with time zone,uuid)', '487d6b9d9a29b8a63e74b29a89dd2233'),
    ('cancel_booking(uuid,boolean)', 'c015243a7f5c20a3d6fdb0d16d67cdc7'),
    ('confirm_payment(uuid,text,numeric)', 'e444bbb651f4d4c3de74c8e170aa4091'),
    ('record_club_payout(uuid,numeric,text,text)', '47666045c2a4deccb8284d889acf37c0'),
    ('set_club_image(uuid,uuid,text,text,integer,integer,uuid)', '9be1d38b6a723bb2519844e185de9dee')) s (sig, digest) on p.oid = s.sig::regprocedure
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e') loop
    t := replace(r.prosrc, E'\r\n', E'\n');
    if r.digest is not null then t := regexp_replace(t, '\n(?=\n)', E'\n ', 'g'); end if;
    t := replace(t, E'\n', E'\r\n');
    if r.digest is not null and md5(t) <> r.digest then raise exception '% is not production''s text', r.oid::regprocedure; end if;
    if t <> r.prosrc then execute replace(pg_get_functiondef(r.oid), r.prosrc, t); end if;
  end loop;
end $x$;
