# 0129 availability measurements (2026-12-07, local PostgreSQL 16.15 (Ubuntu 16.15-0ubuntu0.24.04.1))

Synthetic clubs: 6 courts each (5 active on most), grids of 30 or 60 min, 12-15 h days, about 40% occupied. Day = tomorrow.
Cold = first call after a PostgreSQL restart (OS cache not dropped). Warm = median of 5. Payload = JSON as PostgREST sends it, before gzip.
Database time only (EXPLAIN ANALYZE); network round trips are extra: N requests cost N round trips (about 50-150 ms each on mobile).
jit: on (local default). 0129 turns JIT off inside its functions; the 'before' function is measured as it is.

| clubs | Courts list before: rows / KB / requests / cold ms / warm ms | after (summary, page 50): rows / KB / requests / cold ms / warm ms | club page before: KB / requests / warm ms | club page after: KB / requests / warm ms |
|---|---|---|---|---|
| 1 | 81 / 38 / 1 / 26.065 / 31.324 | 1 / 0 / 1 pages / 12.854 / 13.614 | 39 / 82 / 26.159 + 81x3.230 | 20 / 2 / 18.277 |
| 10 | 760 / 359 / 1 / 121.812 / 164.496 | 10 / 5 / 1 pages / 44.710 / 56.898 | 360 / 82 / 192.305 + 81x5.145 | 20 / 2 / 25.556 |
| 50 | 3873 / 1834 / 1 / 1214.288 / 810.449 | 50 / 28 / 1 pages / 191.068 / 229.547 | 1835 / 82 / 668.454 + 81x3.452 | 20 / 2 / 28.925 |
| 100 | 7881 / 3733 / 1 / 1638.632 / 1596.666 | 50 / 28 / 2 pages / 194.449 / 208.403 | 3734 / 82 / 1678.872 + 81x3.916 | 20 / 2 / 26.829 |
| 500 | 39628 / 18805 / 1 / 8579.581 / 7823.302 | 50 / 28 / 10 pages / 428.360 / 336.047 | 18806 / 82 / 7712.952 + 81x3.682 | 20 / 2 / 43.292 |

## Query plan: day_free_runs for one synthetic club (500-club database), tomorrow
```
Nested Loop (actual time=52.189..59.087 rows=81 loops=1)
  Join Filter: (((COALESCE(min(r.r) FILTER (WHERE (SubPlan 10)), (count(*))::integer) * $19)) >= c.mn)
  Rows Removed by Join Filter: 64
  Buffers: shared hit=5190
  CTE c
    ->  Index Scan using clubs_pkey on clubs cl (actual time=51.221..51.224 rows=1 loops=1)
          Index Cond: (id = '7ced4777-c725-4411-b0fb-1efd84cd8282'::uuid)
          Buffers: shared hit=3
  CTE k
    ->  Nested Loop (actual time=0.029..0.033 rows=5 loops=1)
          Buffers: shared hit=3
          ->  CTE Scan on c c_2 (actual time=0.000..0.001 rows=1 loops=1)
          ->  Bitmap Heap Scan on courts k0 (actual time=0.019..0.021 rows=5 loops=1)
                Recheck Cond: (club_id = c_2.id)
                Filter: (active AND (((NULL::text)::sport IS NULL) OR ((sport)::text = ((NULL::text)::sport)::text)))
                Rows Removed by Filter: 1
                Heap Blocks: exact=1
                Buffers: shared hit=3
                ->  Bitmap Index Scan on courts_club_id_name_key (actual time=0.008..0.008 rows=6 loops=1)
                      Index Cond: (club_id = c_2.id)
                      Buffers: shared hit=2
  CTE st2
    ->  Nested Loop (actual time=0.192..0.231 rows=29 loops=1)
          Join Filter: (((((CURRENT_DATE + 1))::timestamp without time zone + make_interval(0, 0, 0, 0, 0, m.m, '0'::double precision)) AT TIME ZONE c_4.tz) <= (now() + make_interval(0, 0, 0, c_3.w, 0, 0, '0'::double precision)))
          ->  Nested Loop (actual time=0.013..0.015 rows=1 loops=1)
                ->  CTE Scan on c c_4 (actual time=0.001..0.001 rows=1 loops=1)
                ->  CTE Scan on c c_3 (actual time=0.000..0.001 rows=1 loops=1)
          ->  Function Scan on generate_series m (actual time=0.170..0.179 rows=29 loops=1)
                Filter: (((((CURRENT_DATE + 1))::timestamp without time zone + make_interval(0, 0, 0, 0, 0, m, '0'::double precision)) AT TIME ZONE c_4.tz) > (now() + '00:05:00'::interval))
  ->  CTE Scan on c (actual time=51.229..51.229 rows=1 loops=1)
        Buffers: shared hit=3
  ->  GroupAggregate (actual time=0.950..7.822 rows=145 loops=1)
        Group Key: k.id, k.sort, st2.m, st2.t
        Buffers: shared hit=5187
        InitPlan 11 (returns $19)
          ->  CTE Scan on c c_7 (actual time=0.003..0.004 rows=1 loops=1)
        ->  Sort (actual time=0.775..0.839 rows=820 loops=1)
              Sort Key: k.id, k.sort, st2.m, st2.t
              Sort Method: quicksort  Memory: 76kB
              Buffers: shared hit=12
              ->  Nested Loop (actual time=0.249..0.473 rows=820 loops=1)
                    Join Filter: ((st2.m + ((r.r + 1) * c_1.s)) <= c_1.cz)
                    Rows Removed by Join Filter: 50
                    Buffers: shared hit=3
                    ->  CTE Scan on st2 (actual time=0.195..0.238 rows=29 loops=1)
                    ->  Materialize (actual time=0.002..0.004 rows=30 loops=29)
                          Buffers: shared hit=3
                          ->  Nested Loop (actual time=0.047..0.067 rows=30 loops=1)
                                Buffers: shared hit=3
                                ->  Nested Loop (actual time=0.033..0.042 rows=5 loops=1)
                                      Buffers: shared hit=3
                                      ->  CTE Scan on k (actual time=0.030..0.033 rows=5 loops=1)
                                            Buffers: shared hit=3
                                      ->  CTE Scan on c c_1 (actual time=0.000..0.001 rows=1 loops=5)
                                ->  Function Scan on generate_series r (actual time=0.003..0.003 rows=6 loops=5)
                                      Filter: ((r * c_1.s) < c_1.mx)
        SubPlan 10
          ->  Append (actual time=0.008..0.008 rows=0 loops=820)
                Buffers: shared hit=5175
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
