-- 0170 stage s16 (numbered 26 Dec from draft 0173; D-M7, Paul's rules 26 Dec). A lesson's place must be a club that is
-- open: active (published, not hidden, not retired). Found tonight (local, s14): request_lesson took a hidden club as
-- the place (the coach's approval at that club, coach_clubs, outlives the club's publication), and a coach could accept
-- a request at a club hidden after it was sent, creating a lesson at a club that no player can open. Both are refused
-- now, at the tables, so every path is covered (request_lesson, decide_lesson_request, create_lesson, update_lesson):
--   lesson_requests: a NEW request's place must be an active club                     -> 'place_unavailable'
--   lessons: a new lesson, or a lesson moved to another place, must be at an active club -> 'place_unavailable'
-- Unchanged: lessons and requests with no club (the coach's own place); everything already stored (a club hidden
-- later keeps its past lessons; a pending request there simply cannot be accepted and expires in at most 24 hours).
-- Concurrency (24 Dec, WS6): the check takes a share lock on the club's row. A club being hidden in a transaction that
-- has not committed makes the request or acceptance wait; when the hide commits, the row is read again and the place
-- is refused. A hide that starts after the acceptance waits for it, and the lesson then counts as "hidden later" (kept).
-- Clubs have no other state: a retired fixture club is always inactive (clubs_fixture_retired_needs_generation), and
-- suspension applies to accounts (account_suspensions), not to clubs; both are covered by 'active' and by 0163's checks.
-- The app and website show their generic refusal until both add the words for 'place_unavailable' (Aux; website).
-- 26 Dec (Paul's D-M7 brief, applied here for the same reason): a lesson at a club that is no longer open cannot be
-- RESCHEDULED there either (a change of `during`): new times at a closed club are refused like a new lesson. Anything
-- else on an existing lesson (cancelling, participants, notes, capacity, attendance, payments) is untouched.
create or replace function lesson_place_must_be_open() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.place_club_id is not null
     and (tg_op = 'INSERT' or new.place_club_id is distinct from old.place_club_id
          or (tg_table_name = 'lessons' and new.during is distinct from old.during))
     and not exists (select 1 from clubs c where c.id = new.place_club_id and c.active for share) then
    raise exception 'place_unavailable';
  end if;
  return new;
end $$;
revoke all on function lesson_place_must_be_open() from public, anon, authenticated;

drop trigger if exists lesson_requests_place_open on lesson_requests;
create trigger lesson_requests_place_open before insert on lesson_requests
  for each row execute function lesson_place_must_be_open();
drop trigger if exists lessons_place_open on lessons;
create trigger lessons_place_open before insert or update of place_club_id, during on lessons
  for each row execute function lesson_place_must_be_open();
