-- The four new sports OFF again, PRODUCTION. Nothing is deleted: existing lessons, requests and lane bookings stay. New ones are
-- refused at once. A lane that exists can still be booked until its club deactivates it. One sport only: Admin -> Sports, or keep
-- just its name in the list. Expected: four rows, active = false.
do $$ begin if to_regclass('staging_meta.applied') is not null then raise exception 'this is staging: nothing done'; end if; end $$;
update sports set active = false where code::text in ('personal_training', 'yoga', 'skiing', 'swimming') returning code, active;
