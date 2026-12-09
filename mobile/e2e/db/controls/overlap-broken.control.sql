-- NEGATIVE CONTROL (overnight 7→8 Dec, WS4). Applied ONLY to a disposable local stage "control-overlap-<stage>": the
-- database's double-booking guard on courts is removed (the exclusion constraint), so two active bookings CAN overlap
-- on one court when two reservations race. The stress suite's independent audit (I1) must FAIL here, proving it
-- detects a broken booking-safety rule rather than trusting each scenario's own expectations.
alter table bookings drop constraint if exists no_double_booking_court;
