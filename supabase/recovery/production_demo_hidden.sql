-- Production only (0078 names this as its own step of the live rollout): demo clubs, their courts, games and coaches are hidden
-- from everyone but their own staff and admins, and nobody else can book there. All clubs on production today are demo clubs
-- (Paul's query, 30 Dec: 0 real clubs). Nothing is deleted. Back: update app_settings set value = 'false' where key = 'hide_demo_clubs'.
insert into app_settings (key, value) values ('hide_demo_clubs', 'true') on conflict (key) do update set value = 'true';
