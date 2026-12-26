-- DRAFT 0175 (Main, 26 Dec 2026; not numbered, not staged). Applies after 0173.
-- A lesson at a club must be one where the coach is APPROVED. Found 26 Dec night (lesson_place_lifecycle.sh):
--   L1 a player's request sent while the coach was approved at the club, the approval removed before the coach answers:
--      the accept still created the lesson there (request_lesson checks coach_clubs; decide_lesson_request does not)
--   L2 create_lesson took ANY existing club as the place, also one where the coach was never approved
--   L3 update_lesson moved a lesson to such a club
-- D-M7, decided by Paul 26 Dec: "coaches must have active club approval to create lessons at that club. Ordinary court
-- bookings must not bypass this requirement. Preserve existing lessons, cancellation and participant withdrawal, and
-- test concurrent approval removal."
-- Rule: when a lesson's club place is set (insert, or a change of place_club_id), the coach's coach_clubs row for that
-- club must be 'approved'; otherwise 'place_unavailable'. No exception, the coach's own court booking included.
-- Unchanged: lessons and requests with no club place (place_text); everything already stored. A lesson created while the
-- coach was approved stays when the approval is removed later: it can still be cancelled, its participants can leave,
-- attendance and payments work as before, and its other fields (time, capacity, price) can still be edited, because the
-- place is not being set again (lesson_place_lifecycle L4, L5, L9, L10).
-- Concurrency: the approval row is read FOR SHARE. decide_coach_club takes it FOR UPDATE, so
--   * a removal in flight makes a lesson insert wait, and the insert is then refused (L8a, proven waiting);
--   * an insert in flight makes the removal wait; the removal then succeeds and the lesson counts as created before the
--     removal, kept like any existing lesson (L8b, proven waiting).
create or replace function lesson_place_coach_approved() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.place_club_id is not null
     and (tg_op = 'INSERT' or new.place_club_id is distinct from old.place_club_id)
     and not exists (select 1 from coach_clubs cc where cc.coach_id = new.coach_id and cc.club_id = new.place_club_id
                        and cc.status = 'approved' for share) then
    raise exception 'place_unavailable';
  end if;
  return new;
end $$;
revoke all on function lesson_place_coach_approved() from public, anon, authenticated;

drop trigger if exists lessons_place_coach_approved on lessons;
create trigger lessons_place_coach_approved before insert or update of place_club_id on lessons
  for each row execute function lesson_place_coach_approved();
