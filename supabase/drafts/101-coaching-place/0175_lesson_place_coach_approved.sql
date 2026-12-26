-- DRAFT 0175 (Main, 26 Dec 2026; overnight M7; not numbered, not staged; OWNER DECISION D-M7 below). Applies after 0173.
-- A lesson at a club must be one the coach may give lessons at. Found tonight (local, lesson_place_lifecycle.sh):
--   L1 a player's request sent while the coach was approved at the club, the approval removed before the coach answers:
--      the accept still creates the lesson at that club (request_lesson checks coach_clubs; decide_lesson_request does not)
--   L2 create_lesson takes ANY existing club as the place, also one where the coach was never approved
--   L3 update_lesson moves a lesson to such a club
-- The lesson then shows to its players under that club's name although the club never approved (or has removed) the coach.
-- Rule (proposal): a lesson's club place needs, at the moment it is set (insert, or a change of place_club_id),
--   (a) the coach's approval at that club (coach_clubs.status = 'approved'), OR
--   (b) the lesson's own booking at that club (a coach who books a court as a player there, the case lesson_booking_ok
--       already admits: the coach's own confirmed booking covering the lesson)        -> otherwise 'place_unavailable'
-- D-M7 (Paul): is (b) wanted? Without it, an independent coach can hold a lesson only at clubs that approved them or at
-- "their own place" (place_text). With it, any club where they booked the court. The draft keeps (b).
-- Unchanged: lessons and requests with no club; everything already stored (an approval removed later keeps past and
-- scheduled lessons; cancel, leave, attendance and payment work as before; lesson_place_lifecycle L4/L5).
-- Concurrency: the approval row is read FOR SHARE (a removal in flight makes the accept wait, then it is refused; a
-- removal that starts after the accept waits for it, and the lesson counts as "removed later", kept), as 0173 does for
-- the club row.
create or replace function lesson_place_coach_allowed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.place_club_id is not null
     and (tg_op = 'INSERT' or new.place_club_id is distinct from old.place_club_id)
     and not exists (select 1 from coach_clubs cc where cc.coach_id = new.coach_id and cc.club_id = new.place_club_id
                        and cc.status = 'approved' for share)
     and not exists (select 1 from bookings b where b.id = new.booking_id and b.club_id = new.place_club_id) then
    raise exception 'place_unavailable';
  end if;
  return new;
end $$;
revoke all on function lesson_place_coach_allowed() from public, anon, authenticated;

drop trigger if exists lessons_place_coach_allowed on lessons;
create trigger lessons_place_coach_allowed before insert or update of place_club_id on lessons
  for each row execute function lesson_place_coach_allowed();
