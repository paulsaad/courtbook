# Courts list on the website: requests and bytes (local, 2026-12-08)

Chrome against `next start` and the local database API (PostgREST). Synthetic clubs (supabase/tests/availability/synthetic.sql), the day after today, no filter.
**Server** = the database answers the website's server reads for the page (measured with the same calls). **Browser** = what Chrome downloads: the page itself (HTML with the data it carries), and every request to the database API after it.

| Clubs | Path | Server: answer bytes | Page HTML bytes | Browser: API requests / bytes to list every club | Tap a time: requests / bytes |
|---|---|---|---|---|---|
| 10 | new (0129) | 5.6 KB | 47 KB | 0 / 0.0 KB | 2 / 9.6 KB |
| 10 | old | 374 KB | 47 KB | 0 / 0.0 KB | 2 / 9.6 KB |
| 50 | new (0129) | 28 KB | 139 KB | 0 / 0.0 KB | 2 / 9.6 KB |
| 50 | old | 1859 KB | 139 KB | 0 / 0.0 KB | 2 / 9.6 KB |
| 100 | new (0129) | 28 KB | 141 KB | 1 / 28 KB | 2 / 9.6 KB |
| 100 | old | 3723 KB | 141 KB | 1 / 28 KB | 2 / 9.6 KB |
| 500 | new (0129) | 28 KB | 157 KB | 9 / 256 KB | 2 / 9.6 KB |
| 500 | old | 18922 KB | 157 KB | 9 / 256 KB | 2 / 9.6 KB |
