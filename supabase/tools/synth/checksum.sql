-- What the generator wrote: counts per table, and one checksum over the rows' stable content (ids, names, times,
-- states; not now()-stamped columns). Same preset + seed + base date ⇒ same checksum.
with s as (select id from clubs where slug like 'synth-club-%'),
rows as (
  select 'clubs' t, string_agg(concat_ws('/', id, name, slot_minutes, open_time, close_time, payment_mode), ',' order by id) x, count(*) n from clubs where id in (select id from s)
  union all select 'courts', string_agg(concat_ws('/', id, name, sport), ',' order by id), count(*) from courts where club_id in (select id from s)
  union all select 'price_rules', string_agg(concat_ws('/', club_id, start_time, price_usd), ',' order by club_id, start_time), count(*) from price_rules where club_id in (select id from s)
  union all select 'players', string_agg(concat_ws('/', id, name), ',' order by id), count(*) from profiles where name like 'Synth Player %'
  union all select 'staff', string_agg(concat_ws('/', club_id, profile_id, role), ',' order by club_id, profile_id), count(*) from club_staff where club_id in (select id from s)
  union all select 'coaches', string_agg(concat_ws('/', profile_id, price_usd), ',' order by profile_id), count(*) from coaches where bio like 'Synthetic coach%'
  union all select 'bookings', string_agg(concat_ws('/', court_id, start_at, end_at, status, source, coalesce(player_id::text, guest_name)), ',' order by court_id, start_at, status), count(*) from bookings where club_id in (select id from s)
  union all select 'blocks', string_agg(concat_ws('/', court_id, start_at), ',' order by court_id, start_at), count(*) from blocks where club_id in (select id from s)
  union all select 'payments', string_agg(concat_ws('/', status, total_usd, kind), ',' order by status, total_usd, kind), count(*) from payments where club_id in (select id from s)
  union all select 'fee_charges', string_agg(concat_ws('/', provider_ref, amount, disposition), ',' order by provider_ref), count(*) from fee_charges where club_id in (select id from s)
  union all select 'games', string_agg(concat_ws('/', id, organizer_id, start_at, join_mode), ',' order by id), count(*) from matches where club_id in (select id from s)
  union all select 'game_players', string_agg(concat_ws('/', match_id, profile_id, status), ',' order by match_id, profile_id), count(*) from match_players where match_id in (select id from matches where club_id in (select id from s))
  union all select 'messages', string_agg(concat_ws('/', match_id, profile_id, body, seq), ',' order by match_id, seq), count(*) from match_messages where match_id in (select id from matches where club_id in (select id from s))
  union all select 'notifications', string_agg(concat_ws('/', profile_id, kind), ',' order by profile_id, kind, body), count(*) from notifications where match_id in (select id from matches where club_id in (select id from s))
)
select t, n, md5(coalesce(x, '')) from rows
union all select 'checksum', null, md5(string_agg(t || ':' || coalesce(x, ''), '|' order by t)) from rows;
