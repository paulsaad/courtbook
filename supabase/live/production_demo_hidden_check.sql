-- Production, from group B on (production_demo_hidden.sql). Read only. Rows: item|detail|OK or STOP.
select 'demo clubs are hidden', coalesce((select value from app_settings where key = 'hide_demo_clubs'), 'not set'), case when demo_clubs_hidden() then 'OK' else 'STOP' end
union all select 'a visitor can read no demo club', (select count(*) from clubs where is_demo)::text || ' demo club(s)', case when not exists (select 1 from clubs where is_demo and club_readable_by_me(id, is_demo)) then 'OK' else 'STOP' end;
