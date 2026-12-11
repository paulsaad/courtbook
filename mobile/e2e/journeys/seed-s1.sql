-- WS3 S1 qualification (11 Dec): its own three players, so the legacy-door checks never touch another journey's rows.
-- LOCAL test database only.
\set ON_ERROR_STOP 1
insert into auth.users (id, phone) values
  ('f1000000-0000-4000-8000-0000000000f1', '+96171000091'),
  ('f2000000-0000-4000-8000-0000000000f2', '+96171000092'),
  ('f3000000-0000-4000-8000-0000000000f3', '+96171000093');
update profiles set name = 'Synthetic S1 ' || right(id::text, 2),
       rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id in ('f1000000-0000-4000-8000-0000000000f1', 'f2000000-0000-4000-8000-0000000000f2', 'f3000000-0000-4000-8000-0000000000f3');
