-- Staging device fixtures: start of the load or remove transaction, after guard.sql and closure.sql.
-- Lock every public table against writers, find the fixture rows, refuse if any is linked to a real row, and take the
-- snapshot of every real row.
\set ON_ERROR_STOP 1
select pg_temp.fx_lock();
select pg_temp.fx_build();
select pg_temp.fx_refuse_cross('before');
select pg_temp.fx_snap('before');
