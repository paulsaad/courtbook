# 0126 (M1 restrict) has no undo

Reopening the staff and admin branch of the `bookings` / `payments` read policies, or the staff path of `cancel_booking`,
would reopen security defect M1 for every installed app version. So there is deliberately no `0126_down.sql`.

If something breaks after 0126 (PR #292 §8.1):

| Symptom | Forward fix |
|---|---|
| A staff or admin page lacks a read | Add the missing desk/admin function in a new migration (expand again), switch that page, deploy. Never re-grant a table read |
| The website must be rolled back | Only to a deployment at or after the switch (S) commit recorded in the release record; earlier deployments read the tables as staff and fail after 0126 |
| A trigger or function relied on the caller seeing other players' bookings | Make it SECURITY DEFINER with `search_path = public` (as 0126 part G does), with a test like m1.sh G1 |

Static check (supabase/tests/m1/m1.sh is the behavioural one): a migration after 0126 must not contain a `create policy`
on `bookings` or `payments` that mentions `is_staff_of` or `is_admin`, nor a `cancel_booking` with `is_staff_of`
(`supabase/tests/m1/no_reopen.sh`).
