# 0129 availability measurements (2026-12-07, local PostgreSQL 16.15 (Ubuntu 16.15-0ubuntu0.24.04.1))

Synthetic clubs: 6 courts each (5 active on most), grids of 30 or 60 min, 12-15 h days, about 40% occupied. Day = tomorrow.
Cold = first call after a PostgreSQL restart (OS cache not dropped). Warm = median of 5. Payload = JSON as PostgREST sends it, before gzip.
Database time only (EXPLAIN ANALYZE); network round trips are extra: N requests cost N round trips (about 50-150 ms each on mobile).
jit: on (local default). 0129 turns JIT off inside its functions; the 'before' function is measured as it is.

| clubs | Courts list before: rows / KB / requests / cold ms / warm ms | after (summary, page 50): rows / KB / requests / cold ms / warm ms | club page before: KB / requests / warm ms | club page after: KB / requests / warm ms |
|---|---|---|---|---|
| 1 | 79 / 37 / 1 / 17.190 / 19.890 | 1 / 0 / 1 pages / 11.153 / 10.945 | 38 / 80 / 19.773 + 79x3.685 | 20 / 2 / 21.275 |
| 10 | 801 / 378 / 1 / 159.697 / 126.001 | 10 / 4 / 1 pages / 40.262 / 45.180 | 379 / 80 / 133.097 + 79x4.636 | 20 / 2 / 23.427 |
| 50 | 3957 / 1874 / 1 / 836.522 / 724.104 | 50 / 22 / 1 pages / 176.668 / 205.541 | 1875 / 80 / 775.226 + 79x4.176 | 20 / 2 / 23.314 |
| 100 | 7964 / 3772 / 1 / 1429.997 / 1651.686 | 50 / 22 / 2 pages / 254.926 / 185.214 | 3773 / 80 / 1494.601 + 79x3.476 | 20 / 2 / 23.466 |
| 500 | 39658 / 18820 / 1 / 7611.572 / 7203.127 | 50 / 22 / 10 pages / 278.376 / 312.734 | 18821 / 80 / 7913.458 + 79x3.891 | 20 / 2 / 51.069 |

## Query plan: day_free_runs for one synthetic club (500-club database), tomorrow
```
Nested Loop (actual time=49.548..56.671 rows=79 loops=1)
  Join Filter: (((COALESCE(min(r.r) FILTER (WHERE (SubPlan 10)), (count(*))::integer) * $19)) >= c.mn)
  Rows Removed by Join Filter: 66
  Buffers: shared hit=4979
  CTE c
    ->  Index Scan using clubs_pkey on clubs cl (actual time=47.903..47.906 rows=1 loops=1)
          Index Cond: (id = 'd8ddebed-1258-4051-98b6-c4cc56d8ec0b'::uuid)
          Buffers: shared hit=3
  CTE k
    ->  Nested Loop (actual time=0.024..0.027 rows=5 loops=1)
          Buffers: shared hit=3
          ->  CTE Scan on c c_2 (actual time=0.000..0.000 rows=1 loops=1)
          ->  Bitmap Heap Scan on courts k0 (actual time=0.016..0.018 rows=5 loops=1)
                Recheck Cond: (club_id = c_2.id)
                Filter: (active AND (((NULL::text)::sport IS NULL) OR ((sport)::text = ((NULL::text)::sport)::text)))
                Rows Removed by Filter: 1
                Heap Blocks: exact=1
                Buffers: shared hit=3
                ->  Bitmap Index Scan on courts_club_id_name_key (actual time=0.006..0.006 rows=6 loops=1)
                      Index Cond: (club_id = c_2.id)
                      Buffers: shared hit=2
  CTE st2
    ->  Nested Loop (actual time=0.170..0.212 rows=29 loops=1)
          Join Filter: (((((CURRENT_DATE + 1))::timestamp without time zone + make_interval(0, 0, 0, 0, 0, m.m, '0'::double precision)) AT TIME ZONE c_4.tz) <= (now() + make_interval(0, 0, 0, c_3.w, 0, 0, '0'::double precision)))
          ->  Nested Loop (actual time=0.010..0.012 rows=1 loops=1)
                ->  CTE Scan on c c_4 (actual time=0.000..0.001 rows=1 loops=1)
                ->  CTE Scan on c c_3 (actual time=0.000..0.001 rows=1 loops=1)
          ->  Function Scan on generate_series m (actual time=0.152..0.171 rows=29 loops=1)
                Filter: (((((CURRENT_DATE + 1))::timestamp without time zone + make_interval(0, 0, 0, 0, 0, m, '0'::double precision)) AT TIME ZONE c_4.tz) > (now() + '00:05:00'::interval))
  ->  CTE Scan on c (actual time=47.909..47.910 rows=1 loops=1)
        Buffers: shared hit=3
  ->  GroupAggregate (actual time=1.216..8.723 rows=145 loops=1)
        Group Key: k.id, k.sort, st2.m, st2.t
        Buffers: shared hit=4976
        InitPlan 11 (returns $19)
          ->  CTE Scan on c c_7 (actual time=0.002..0.003 rows=1 loops=1)
        ->  Sort (actual time=0.986..1.049 rows=820 loops=1)
              Sort Key: k.id, k.sort, st2.m, st2.t
              Sort Method: quicksort  Memory: 76kB
              Buffers: shared hit=12
              ->  Nested Loop (actual time=0.266..0.641 rows=820 loops=1)
                    Join Filter: ((st2.m + ((r.r + 1) * c_1.s)) <= c_1.cz)
                    Rows Removed by Join Filter: 50
                    Buffers: shared hit=3
                    ->  CTE Scan on st2 (actual time=0.172..0.223 rows=29 loops=1)
                    ->  Materialize (actual time=0.001..0.004 rows=30 loops=29)
                          Buffers: shared hit=3
                          ->  Nested Loop (actual time=0.039..0.058 rows=30 loops=1)
                                Buffers: shared hit=3
                                ->  Nested Loop (actual time=0.027..0.035 rows=5 loops=1)
                                      Buffers: shared hit=3
                                      ->  CTE Scan on k (actual time=0.024..0.028 rows=5 loops=1)
                                            Buffers: shared hit=3
                                      ->  CTE Scan on c c_1 (actual time=0.000..0.001 rows=1 loops=5)
                                ->  Function Scan on generate_series r (actual time=0.003..0.003 rows=6 loops=5)
                                      Filter: ((r * c_1.s) < c_1.mx)
        SubPlan 10
          ->  Append (actual time=0.009..0.009 rows=0 loops=820)
                Buffers: shared hit=4964
                ->  Subquery Scan on "*SELECT* 1" (actual time=0.003..0.003 rows=0 loops=820)
```

## Indexes on the tables read
```
blocks: CREATE INDEX blocks_court_start_idx ON public.blocks USING btree (court_id, start_at)
blocks: CREATE INDEX no_overlapping_blocks ON public.blocks USING gist (court_id, period)
blocks: CREATE UNIQUE INDEX blocks_pkey ON public.blocks USING btree (id)
bookings: CREATE INDEX bookings_coach_start_idx ON public.bookings USING btree (coach_id, start_at) WHERE (status = 'confirmed'::booking_status)
bookings: CREATE INDEX bookings_court_start_idx ON public.bookings USING btree (court_id, start_at) WHERE (status = ANY (ARRAY['confirmed'::booking_status, 'pending'::booking_status]))
bookings: CREATE INDEX bookings_player_idx ON public.bookings USING btree (player_id, start_at)
bookings: CREATE INDEX no_double_booking_coach ON public.bookings USING gist (coach_id, period) WHERE ((status = ANY (ARRAY['confirmed'::booking_status, 'pending'::booking_status])) AND (coach_id IS NOT NULL))
bookings: CREATE INDEX no_double_booking_court ON public.bookings USING gist (court_id, period) WHERE ((status = ANY (ARRAY['confirmed'::booking_status, 'pending'::booking_status])) AND (court_id IS NOT NULL))
bookings: CREATE UNIQUE INDEX bookings_one_per_client_token ON public.bookings USING btree (player_id, client_token) WHERE (client_token IS NOT NULL)
bookings: CREATE UNIQUE INDEX bookings_pkey ON public.bookings USING btree (id)
bookings: CREATE UNIQUE INDEX one_pending_hold_per_player ON public.bookings USING btree (player_id) WHERE ((status = 'pending'::booking_status) AND (player_id IS NOT NULL))
courts: CREATE UNIQUE INDEX courts_club_id_name_key ON public.courts USING btree (club_id, name)
courts: CREATE UNIQUE INDEX courts_id_club_unique ON public.courts USING btree (id, club_id)
courts: CREATE UNIQUE INDEX courts_pkey ON public.courts USING btree (id)
price_rules: CREATE UNIQUE INDEX price_rules_pkey ON public.price_rules USING btree (id)
```
