-- 0173 stage s17 (numbered 26 Dec from draft 0175 v4; D-M7, Paul's rules 26 Dec). Applies after 0173 (numbered 0172).
-- v4 (Paul, 26 Dec afternoon): after losing approval at a club the coach also cannot ADD participants to a lesson
-- there (a new participant, or one removed or left being put back in). Existing participants remain; withdrawal,
-- removal, cancellation, attendance and payments keep working. Second trigger below, on lesson_participants.
-- Paul's final D-M7 rules (26 Dec brief):
--   * a coach must have CURRENT approval from the club before creating a lesson there;
--   * a normal court booking does not bypass that;
--   * lessons scheduled before the approval was revoked stay valid;
--   * a coach who lost the approval cannot RESCHEDULE an existing lesson at that club (a new time, or a longer or
--     shorter duration: any change of `during`);
--   * cancellation, participant withdrawal, attendance and existing payment records keep working;
--   * correcting unrelated information (note, capacity, price) neither cancels nor rewrites the lesson;
--   * moving a lesson to another club needs current approval at the DESTINATION, plus the usual scheduling and booking
--     checks (update_lesson's own: lesson_booking_ok, the coach's no-overlap exclusion, 0173's open club).
-- Found 26 Dec night: decide_lesson_request, create_lesson and update_lesson set a club place without checking the
-- coach's approval there (request_lesson alone did).
-- Rule, at the table (every path: the RPCs above; clients cannot write `lessons` directly, no INSERT/UPDATE grant; the
-- other writers (cancel_lesson, coaching_withdraw, lesson_booking_cancelled, add/remove participant, leave_lesson)
-- change neither the place nor the time, so they never reach the check):
--   when a lesson's club place is set (insert, or place_club_id changes) or its time changes (`during`) while it has a
--   club place, the coach's coach_clubs row for that club must be 'approved'      -> 'coach_not_approved'
-- Error code: 'coach_not_approved' (new; distinct from 0173's 'place_unavailable' = the club is not open), so the app
-- can say which: proposed texts in the D-M7 doc (Aux to adopt, EN + AR). Trigger name sorts after 0173's
-- (lessons_place_open < lessons_place_valid_coach), so a closed club is reported as such first.
-- Concurrency: the approval row is read FOR SHARE; decide_coach_club takes it FOR UPDATE. Removal first: the lesson
-- call waits, then is refused. Lesson first: the removal waits, then succeeds, and the lesson made first is kept
-- (lesson_place_lifecycle.sh L8, both orders, all three lesson calls plus rescheduling; CONTROL=nolock shows the lock
-- is what orders them).
create or replace function lesson_place_coach_approved() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.place_club_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.place_club_id is not distinct from old.place_club_id
     and new.during is not distinct from old.during then
    return new;
  end if;
  if not exists (select 1 from coach_clubs cc where cc.coach_id = new.coach_id and cc.club_id = new.place_club_id
                    and cc.status = 'approved' for share) then
    raise exception 'coach_not_approved';
  end if;
  return new;
end $$;
revoke all on function lesson_place_coach_approved() from public, anon, authenticated;

drop trigger if exists lessons_place_coach_approved on lessons;
drop trigger if exists lessons_place_valid_coach on lessons;
create trigger lessons_place_valid_coach before insert or update of place_club_id, during on lessons
  for each row execute function lesson_place_coach_approved();

-- v4: participants. A row entering 'in' (insert, or status changing to 'in' from 'left'/'removed') on a lesson with a
-- club place needs the coach's current approval there. Only that transition is checked, so the other updates of
-- existing rows (attendance, payment, the 0163 occupancy recompute when a client is linked or the lesson changes) are
-- never refused. create_lesson and decide_lesson_request insert participants right after the lesson, in the same
-- transaction, after the lesson trigger has already checked (and share-locked) the approval: same answer.
-- Lock order: lessons row (add_lesson_participant takes it FOR UPDATE), the player's advisory lock (0163 occupancy
-- trigger, which sorts first), then coach_clubs FOR SHARE. decide_coach_club takes only coach_clubs, so no cycle.
create or replace function lesson_participant_coach_approved() returns trigger
language plpgsql security definer set search_path = public as $$
declare l lessons%rowtype;
begin
  if new.status <> 'in' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'in' then return new; end if;
  select * into l from lessons where id = new.lesson_id;
  if l.place_club_id is null then return new; end if;
  if not exists (select 1 from coach_clubs cc where cc.coach_id = l.coach_id and cc.club_id = l.place_club_id
                    and cc.status = 'approved' for share) then
    raise exception 'coach_not_approved';
  end if;
  return new;
end $$;
revoke all on function lesson_participant_coach_approved() from public, anon, authenticated;

drop trigger if exists lesson_participants_place_coach on lesson_participants;
create trigger lesson_participants_place_coach before insert or update of status on lesson_participants
  for each row execute function lesson_participant_coach_approved();
