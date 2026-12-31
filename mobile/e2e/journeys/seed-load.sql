-- Load fixtures (LOCAL test database only): a 450-message conversation on GC2. Only the per-player send limit
-- (match_messages_guard: slow_down) is switched off while inserting; numbering, heads and notices run as normal.
\set ON_ERROR_STOP 1
alter table match_messages disable trigger match_messages_guard;
insert into match_messages (id, match_id, profile_id, body, created_at)
select gen_random_uuid(), '90000000-0000-4000-8000-0000000000c2', 'a0000000-0000-4000-8000-00000000000a', 'bulk ' || lpad(i::text, 3, '0'),
       now() - interval '2 days' + i * interval '1 minute'
  from generate_series(0, 449) i order by i;
alter table match_messages enable trigger match_messages_guard;
