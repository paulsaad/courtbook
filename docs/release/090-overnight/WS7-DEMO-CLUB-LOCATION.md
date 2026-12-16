# WS7: club map point, and a staging-only location for the Batroun demo club (proposal; NOT applied)

## What the code does (verified tonight: `supabase/tests/club090/map_ws7.sh`, 21/21)

**Storage.** `clubs.lat` and `clubs.lng` are `numeric(9,6)`.
- 0029 checks a box around Lebanon: latitude 33–35, longitude 35–37.
- 0088 adds `clubs_map_point_pair`: both are set or neither. It is NOT VALID, so it does not apply to legacy rows; it is enforced on every write.

**Who sets the point.** `update_club_settings` (the website's club settings) may be used by:
- the owner and the manager **of that club** (M1, M2);
- not its receptionist (M3), another club's staff (M4), a player (M5), or the platform admin on an approved club (M6, D-A1).

Only `lat`/`lng` move when the point is changed (M1c).

**Validation:** Paris refused (M7), latitude and longitude swapped refused (M7b), one without the other refused (M7c).

**Who reads the point.** The `clubs` read policy (`club_readable_by_me`, never a retired fixture):
- **published club:** anyone, signed out included (M8);
- **unpublished club:** its staff only (M10, M10b);
- **retired fixture:** nobody, not even its owner (M9, M9b).

The app (`fetchClubPoints`) and the website's courts map (`CourtsDay.tsx`) both read `clubs.id, lat, lng where active`. That is one small query over the published clubs; at pilot scale its cost is negligible.

## Findings

- **W7-1 (cause of the empty map on the phones, data).** The demo club `batroun` has no point on staging: the seed never set one. Aux's #501/#502 now draws the map anyway; the club needs a point to appear as a marker.
- **W7-2 (low).** A manager can clear the point of a **published** club (M7d). 0089 requires a point to publish but not to stay published. The app copes ("isn't on the map yet"). Decision for Paul: keep as is, or refuse clearing while published (a migration).
- **W7-3 (informational).** The Lebanon box is coarse: it accepts points in the sea, in Syria and in northern Israel. A finer polygon would be a product decision, not needed for the pilot.

## Proposal for staging (AUTH W7; Paul runs it, or authorizes Main through an approved path)

**Where.** Supabase → staging project `pwznauyioqykdwodwpvx` → SQL editor.

**The point.** Batroun town centre, 34.255300 N, 35.658600 E. These are the same values the core test suite uses. The club is already labelled a demo club everywhere (`is_demo`).

```sql
-- set: only the demo club, only if it has no point yet
update clubs set lat = 34.255300, lng = 35.658600
 where slug = 'batroun' and is_demo and lat is null and lng is null
returning slug, lat, lng;
```

**Expect** exactly one row: `batroun | 34.255300 | 35.658600`. Zero rows means something differs, so stop and report.

### Verification
1. **Database:**
   ```sql
   select slug, lat, lng, active, is_demo from clubs where slug = 'batroun';
   ```
   One row, the values above.
2. **Phone (after the #502 update):** Courts → Map shows a marker at Batroun; tapping it opens the demo club; Directions opens Batroun.
3. **Website:** the courts page map shows the marker.

### Rollback
Only if it is exactly the value set above:
```sql
update clubs set lat = null, lng = null
 where slug = 'batroun' and is_demo and lat = 34.255300 and lng = 35.658600
returning slug;
```

### Effects
- **Release:** none. It is a data change: no migration, `staging_meta.applied` is unchanged, and the stage attestation and the build gate are unaffected.
- **Bookings, money or permissions:** none.
- **Visibility:** the map point becomes public for the published demo club.
