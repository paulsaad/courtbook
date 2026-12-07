# Staged migrations (not in the migration folder)

A file here has a reserved number and is reviewed, but it is **not** in `supabase/migrations/`. So:
- no test fixture applies it;
- no workflow can apply it;
- it is not part of any candidate.

It moves into `supabase/migrations/` in its own pull request, at the release stage the release graph names. That is the stage at which it becomes part of the integrated sequence, and every suite runs with it.

| File | Stage | Why it waits |
|---|---|---|
| `0134_legacy_booking_restrict.sql` (+ `0134_down.sql`) | WS3 restrict: after 0133 and the reviewed switch (`legacy_booking` = `refused`) have run and been accepted in the environment | It closes `hold_slot` and `book_at_desk` for good. 66 files under `supabase/tests/` still exercise the booking rules through those public functions. They must move to `reserve_quoted` (or to the cores, inside the test fixture) before 0134 can join the folder. `supabase/tests/legacy/enforce.sh` applies it to a scratch copy and proves it closes the doors. |
