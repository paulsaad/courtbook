-- 0170 (DRAFT, 22 Dec, Main; in no stage, applied nowhere): a court booking linked to a lesson that is MOVED or SHORTENED
-- so that it no longer covers the lesson is unlinked, and the coach is told, as when it is cancelled.
--
-- Found in the coaching review (22 Dec): lesson_booking_cancelled (0159) runs only on a status change. A desk move
-- (another court, another time) or a shortening changes start_at, end_at or court_id; the lesson then kept a link to a
-- booking that no longer holds its time, and nobody was told. lesson_booking_ok (create/update) already requires
-- b.period @> lesson.during, so the rule is the same at both ends: a linked booking covers its lesson, or the link goes.
--
-- Same function name and the same trigger name (redefined; no new client function): the trigger now also fires on
-- start_at, end_at and court_id. A move that still covers the lesson (same time, another court of the coach's own
-- booking) keeps the link silently. Lock order is unchanged: the booking row is already locked by the UPDATE that fires
-- the trigger, then the lesson rows (the same order as update_lesson and the 0159 cancellation path).
create or replace function lesson_booking_cancelled() returns trigger
language plpgsql security definer set search_path = public as $$
declare l record;
begin
  if (new.status is distinct from old.status and new.status not in ('confirmed', 'pending'))
     or ((new.start_at, new.end_at, new.court_id) is distinct from (old.start_at, old.end_at, old.court_id)) then
    for l in select id, coach_id, during from lessons
              where booking_id = new.id and status = 'scheduled'
                and (new.status not in ('confirmed', 'pending') or new.court_id is null or not (new.period @> during))
              for update loop
      update lessons set booking_id = null, rev = rev + 1, updated_at = now() where id = l.id;
      insert into notifications (profile_id, kind, body, lesson_id)
      select c.profile_id, 'lesson_booking_unlinked',
             case when new.status not in ('confirmed', 'pending')
                  then 'The court booking for your lesson was cancelled; the lesson is kept: '
                  else 'The court booking for your lesson was moved and no longer covers it; the lesson is kept: ' end || lesson_when(l.during), l.id
        from coaches c where c.id = l.coach_id;
    end loop;
  end if;
  return new;
end $$;
revoke all on function lesson_booking_cancelled() from public, anon, authenticated, service_role;
drop trigger if exists bookings_lesson_unlink on bookings;
create trigger bookings_lesson_unlink after update of status, start_at, end_at, court_id on bookings
  for each row execute function lesson_booking_cancelled();
