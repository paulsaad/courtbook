# 0129 availability measurements (2026-12-08, local PostgreSQL 16.15 (Ubuntu 16.15-0ubuntu0.24.04.1))

Synthetic clubs: 6 courts each (5 active on most), grids of 30 or 60 min, 12-15 h days, about 40% occupied. Day = tomorrow.
Cold = first call after a PostgreSQL restart (OS cache not dropped). Warm = median of 5. Payload = JSON as PostgREST sends it, before gzip.
Database time only (EXPLAIN ANALYZE); network round trips are extra: N requests cost N round trips (about 50-150 ms each on mobile).
jit: on (local default). 0129 turns JIT off inside its functions; the 'before' function is measured as it is.

| clubs | Courts list before: rows / KB / requests / cold ms / warm ms | after (summary, page 50): rows / KB / requests / cold ms / warm ms | club page before: KB / requests / warm ms | club page after: KB / requests / warm ms |
|---|---|---|---|---|
| 1 | 88 / 41 / 1 / 24.000 / 22.951 | 1 / 0 / 1 pages / 19.948 / 13.429 | 42 / 89 / 27.810 + 88x2.992 | 22 / 2 / 21.087 |
| 10 | 803 / 379 / 1 / 160.729 / 149.859 | 10 / 5 / 1 pages / 49.745 / 49.973 | 380 / 89 / 157.817 + 88x2.879 | 22 / 2 / 21.292 |
| 50 | 3897 / 1845 / 1 / 778.806 / 762.519 | 50 / 28 / 1 pages / 187.235 / 193.421 | 1846 / 89 / 801.573 + 88x3.031 | 22 / 2 / 24.287 |
| 100 | 7935 / 3758 / 1 / 1547.915 / 1486.414 | 50 / 28 / 2 pages / 206.385 / 203.406 | 3759 / 89 / 1494.813 + 88x2.890 | 22 / 2 / 24.772 |
| 500 | 39533 / 18760 / 1 / 7851.369 / 8109.413 | 50 / 28 / 10 pages / 351.709 / 375.226 | 18761 / 89 / 8276.457 + 88x3.416 | 22 / 2 / 46.111 |

## Query plan: day_free_runs for one synthetic club (500-club database), tomorrow
```
Nested Loop (actual time=57.519..65.646 rows=88 loops=1)
  Join Filter: (((COALESCE(min(r.r) FILTER (WHERE (SubPlan 10)), (count(*))::integer) * $19)) >= c.mn)
  Rows Removed by Join Filter: 57
  Buffers: shared hit=5349
  CTE c
    ->  Index Scan using clubs_pkey on clubs cl (actual time=56.511..56.513 rows=1 loops=1)
          Index Cond: (id = '8237242b-5e80-49f3-82a3-1879b89b5ff4'::uuid)
          Buffers: shared hit=3
  CTE k
    ->  Nested Loop (actual time=0.022..0.025 rows=5 loops=1)
          Buffers: shared hit=3
          ->  CTE Scan on c c_2 (actual time=0.000..0.001 rows=1 loops=1)
          ->  Bitmap Heap Scan on courts k0 (actual time=0.016..0.017 rows=5 loops=1)
                Recheck Cond: (club_id = c_2.id)
                Filter: (active AND (((NULL::text)::sport IS NULL) OR ((sport)::text = ((NULL::text)::sport)::text)))
                Rows Removed by Filter: 1
                Heap Blocks: exact=1
                Buffers: shared hit=3
                ->  Bitmap Index Scan on courts_club_id_name_key (actual time=0.006..0.006 rows=6 loops=1)
                      Index Cond: (club_id = c_2.id)
                      Buffers: shared hit=2
  CTE st2
    ->  Nested Loop (actual time=0.198..0.227 rows=29 loops=1)
          Join Filter: (((((CURRENT_DATE + 1))::timestamp without time zone + make_interval(0, 0, 0, 0, 0, m.m, '0'::double precision)) AT TIME ZONE c_4.tz) <= (now() + make_interval(0, 0, 0, c_3.w, 0, 0, '0'::double precision)))
          ->  Nested Loop (actual time=0.016..0.017 rows=1 loops=1)
                ->  CTE Scan on c c_4 (actual time=0.001..0.001 rows=1 loops=1)
                ->  CTE Scan on c c_3 (actual time=0.000..0.001 rows=1 loops=1)
          ->  Function Scan on generate_series m (actual time=0.170..0.179 rows=29 loops=1)
                Filter: (((((CURRENT_DATE + 1))::timestamp without time zone + make_interval(0, 0, 0, 0, 0, m, '0'::double precision)) AT TIME ZONE c_4.tz) > (now() + '00:05:00'::interval))
  ->  CTE Scan on c (actual time=56.517..56.517 rows=1 loops=1)
        Buffers: shared hit=3
  ->  GroupAggregate (actual time=0.993..9.090 rows=145 loops=1)
        Group Key: k.id, k.sort, st2.m, st2.t
        Buffers: shared hit=5346
        InitPlan 11 (returns $19)
          ->  CTE Scan on c c_7 (actual time=0.002..0.003 rows=1 loops=1)
        ->  Sort (actual time=0.794..0.855 rows=820 loops=1)
              Sort Key: k.id, k.sort, st2.m, st2.t
              Sort Method: quicksort  Memory: 76kB
              Buffers: shared hit=12
              ->  Nested Loop (actual time=0.248..0.461 rows=820 loops=1)
                    Join Filter: ((st2.m + ((r.r + 1) * c_1.s)) <= c_1.cz)
                    Rows Removed by Join Filter: 50
                    Buffers: shared hit=3
                    ->  CTE Scan on st2 (actual time=0.200..0.235 rows=29 loops=1)
                    ->  Materialize (actual time=0.001..0.004 rows=30 loops=29)
                          Buffers: shared hit=3
                          ->  Nested Loop (actual time=0.040..0.060 rows=30 loops=1)
                                Buffers: shared hit=3
                                ->  Nested Loop (actual time=0.026..0.034 rows=5 loops=1)
                                      Buffers: shared hit=3
                                      ->  CTE Scan on k (actual time=0.023..0.026 rows=5 loops=1)
                                            Buffers: shared hit=3
                                      ->  CTE Scan on c c_1 (actual time=0.000..0.001 rows=1 loops=5)
                                ->  Function Scan on generate_series r (actual time=0.003..0.004 rows=6 loops=5)
                                      Filter: ((r * c_1.s) < c_1.mx)
        SubPlan 10
          ->  Append (actual time=0.009..0.009 rows=0 loops=820)
                Buffers: shared hit=5334
                ->  Subquery Scan on "*SELECT* 1" (actual time=0.004..0.004 rows=0 loops=820)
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
