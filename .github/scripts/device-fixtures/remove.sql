-- Staging device fixtures: remove every fixture row, and nothing else. Run inside one transaction after guard.sql.
-- The fixture namespace: accounts de0000Xa…, clubs de0000c1/de0000c2 and their courts. Rows that reference them are
-- removed first, children before parents. A real row can only be touched through a fixture account, club or court.
\set ON_ERROR_STOP 1
create temp table fx_users on commit drop as select id from auth.users where id::text like 'de00000_-0000-4000-8000-0000000000d_';
create temp table fx_clubs on commit drop as select id from clubs where id::text like 'de0000c_-0000-4000-8000-0000000000c_';
create temp table fx_courts on commit drop as select id from courts where club_id in (select id from fx_clubs);
create temp table fx_bookings on commit drop as
  select id from bookings where court_id in (select id from fx_courts) or player_id in (select id from fx_users);
create temp table fx_matches on commit drop as
  select id from matches where organizer_id in (select id from fx_users) or booking_id in (select id from fx_bookings)
    or club_id in (select id from fx_clubs);
-- isolation: a fixture booking or game must not involve a real account; if one does, nothing is removed
do $$ begin
  if exists (select 1 from match_players mp where mp.match_id in (select id from fx_matches) and mp.profile_id not in (select id from fx_users)) then
    raise exception 'refusing: a real account has joined a fixture game; remove nothing, investigate';
  end if;
end $$;
delete from match_messages where match_id in (select id from fx_matches) or profile_id in (select id from fx_users);
delete from conversation_reads where match_id in (select id from fx_matches) or profile_id in (select id from fx_users);
delete from conversation_heads where match_id in (select id from fx_matches);
delete from match_hidden where match_id in (select id from fx_matches) or profile_id in (select id from fx_users);
delete from match_players where match_id in (select id from fx_matches) or profile_id in (select id from fx_users);
delete from notice_outbox where profile_id in (select id from fx_users) or booking_id in (select id from fx_bookings)
  or match_id in (select id from fx_matches) or actor_id in (select id from fx_users);
delete from notifications where profile_id in (select id from fx_users) or booking_id in (select id from fx_bookings)
  or match_id in (select id from fx_matches) or actor_id in (select id from fx_users);
delete from matches where id in (select id from fx_matches);
delete from fee_charges where payment_id in (select id from payments where booking_id in (select id from fx_bookings));
delete from payment_attempts where payment_id in (select id from payments where booking_id in (select id from fx_bookings));
delete from payments where booking_id in (select id from fx_bookings);
delete from booking_confirmations where booking_id in (select id from fx_bookings);
delete from staff_book_requests where club_id in (select id from fx_clubs) or booking_id in (select id from fx_bookings);
delete from bookings where id in (select id from fx_bookings);
delete from blocks where court_id in (select id from fx_courts);
delete from price_rules where club_id in (select id from fx_clubs);
delete from club_staff where club_id in (select id from fx_clubs) or profile_id in (select id from fx_users);
delete from courts where id in (select id from fx_courts);
delete from clubs where id in (select id from fx_clubs);
-- profiles_delete_guard (0079) refuses deleting an admin: "remove the role first". Do exactly that, for fixture
-- accounts only (the namespace above), without touching the guard. Staff rows were removed above.
update profiles set roles = array_remove(roles, 'admin') where id in (select id from fx_users) and 'admin' = any(roles);
delete from auth.users where id in (select id from fx_users);   -- profiles and per-account rows cascade
-- push_events (0124) are append-only dirty marks with no foreign key, written by triggers on the rows above, including
-- by this removal. The sender is off, so nothing consumes them; push_maintenance prunes after a day. Remove only the
-- marks that name a fixture account or a fixture game, last, so the marks this removal wrote go too.
delete from push_events where profile_id in (select id from fx_users) or match_id in (select id from fx_matches);
