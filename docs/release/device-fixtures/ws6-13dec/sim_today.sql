-- WS6 rehearsal: what Paul did on the phones on 12 Dec, as the app does it (RPCs as the signed-in account).
\set ON_ERROR_STOP 0
\set as_da 'set role authenticated; set request.jwt.claim.sub = ''de00000a-0000-4000-8000-0000000000da'';'
\set as_db 'set role authenticated; set request.jwt.claim.sub = ''de00000b-0000-4000-8000-0000000000db'';'
\set as_dc 'set role authenticated; set request.jwt.claim.sub = ''de00000c-0000-4000-8000-0000000000dc'';'
\set back 'reset role; reset request.jwt.claim.sub;'
select (((now() at time zone 'Asia/Beirut')::date + 1) + time '16:00') at time zone 'Asia/Beirut' as s16,
       (((now() at time zone 'Asia/Beirut')::date + 1) + time '17:00') at time zone 'Asia/Beirut' as e17,
       (((now() at time zone 'Asia/Beirut')::date + 1) + time '20:00') at time zone 'Asia/Beirut' as s20,
       (((now() at time zone 'Asia/Beirut')::date + 1) + time '21:00') at time zone 'Asia/Beirut' as e21 \gset
-- simultaneous reservation: Bravo books, Alpha gets slot taken
:as_db
select public.reserve_quoted('de0003c1-0000-4000-8000-0000000000c1', :'s16', :'e17', 'de00f001-0000-4000-8000-00000000f001',
       public.booking_quote('de0003c1-0000-4000-8000-0000000000c1', :'s16', :'e17')) ->> 'result' as bravo;
:back
:as_da
select public.reserve_quoted('de0003c1-0000-4000-8000-0000000000c1', :'s16', :'e17', 'de00f002-0000-4000-8000-00000000f002',
       public.booking_quote('de0003c1-0000-4000-8000-0000000000c1', :'s16', :'e17')) ->> 'result' as alpha;
-- double tap: the same request twice
select public.reserve_quoted('de0002c1-0000-4000-8000-0000000000c1', :'s20', :'e21', 'de00f003-0000-4000-8000-00000000f003',
       public.booking_quote('de0002c1-0000-4000-8000-0000000000c1', :'s20', :'e21')) ->> 'result' as tap1;
select public.reserve_quoted('de0002c1-0000-4000-8000-0000000000c1', :'s20', :'e21', 'de00f003-0000-4000-8000-00000000f003',
       public.booking_quote('de0002c1-0000-4000-8000-0000000000c1', :'s20', :'e21')) ->> 'result' as tap2;
-- cancellation outside the cutoff (tomorrow 20:00) and inside it (the fixture's booking in 3 hours)
select public.cancel_booking(b.id, false) from bookings b where b.client_token = 'de00f003-0000-4000-8000-00000000f003';
select public.cancel_booking(b.id, false) from bookings b where b.client_token = 'de00b002-0000-4000-8000-00000000b002';
-- the released slot is bookable again
select public.reserve_quoted('de0002c1-0000-4000-8000-0000000000c1', :'s20', :'e21', 'de00f004-0000-4000-8000-00000000f004',
       public.booking_quote('de0002c1-0000-4000-8000-0000000000c1', :'s20', :'e21')) ->> 'result' as rebook;
-- matchmaking: Alpha approves Bravo on the approval game; chat
select public.decide_join(m.id, 'de00000b-0000-4000-8000-0000000000db', true) from matches m where m.note = 'Device approval game';
:back
:as_db
insert into match_messages (match_id, profile_id, body) select m.id, 'de00000b-0000-4000-8000-0000000000db', 'device chat test' from matches m where m.note = 'Device approval game';
:back
