# Staging: map point for the Batroun demo club (final proposal, 16 Dec; NOT applied)

**What and why.** Staging's demo club `batroun` has no map point (W7-1). The 0.9.0 app (#502/#506) and the website's
courts map draw only clubs with a point, so the demo club is missing from the map on the test phones.

**Scope.** Staging only, data only: one row of `clubs`, two columns.
- No migration; `staging_meta.applied` is untouched. The stage attestation, the stage record and every release gate
  are therefore unaffected.
- No booking, money or permission data changes.
- Independent of the 0.9.0 release sequence: it may be done before or after it.

**The point.** 34.255300 N, 35.658600 E.
- This is the centre of Batroun town. GeoNames gives 34.25528 N, 35.65806 E, about 50 m away; a demo point does not
  need more precision.
- It is the same value the core test suite uses.
- The club is labelled a demo club everywhere (`is_demo`).

**Rehearsed** on a local copy (`supabase/tests/club090/ws7_coordinates_rehearsal.sh`, 9/9 + 1 n/a):
- the change sets exactly one row;
- run twice, the second run changes nothing;
- a signed-out visitor can read the point;
- no other club changes;
- the rollback refuses any other value, and restores "no point" exactly;
- a single coordinate is refused by the database.

## Steps (AUTH-W7)

Paul runs these in the staging SQL editor: Supabase → project `pwznauyioqykdwodwpvx` → SQL editor. (If he prefers,
Main can run them in the browser pane on his signed-in Supabase session, with his explicit go-ahead.)

**1. Read first.**
```sql
select slug, lat, lng, active, is_demo from clubs where slug = 'batroun';
```
- Expect one row `batroun | | | t | t` (no point).
- If a point is already there, **stop**: nothing to do.

**2. Set the point.**
```sql
update clubs set lat = 34.255300, lng = 35.658600
 where slug = 'batroun' and is_demo and lat is null and lng is null
returning slug, lat, lng;
```
- Expect exactly one row: `batroun | 34.255300 | 35.658600`.
- Zero rows means something differs from step 1: **stop** and report.

**3. Verify.**
- Re-run step 1: `batroun | 34.255300 | 35.658600 | t | t`.
- Website: `https://staging.matchslot.app/courts` → Map shows a marker at Batroun.
- Phone (after the 0.9.0 update): Courts → Map shows the marker; tapping it opens the demo club.

## Rollback

Undoes only this exact value:
```sql
update clubs set lat = null, lng = null
 where slug = 'batroun' and is_demo and lat = 34.255300 and lng = 35.658600
returning slug;
```
- Expect one row `batroun`.
- Zero rows means the point was changed since; **stop**.

## Decision
Either Paul runs steps 1–3 himself, or:
> I authorize Main to set the Batroun demo club's map point on staging to 34.255300, 35.658600 with the SQL in
> DEMO-CLUB-LOCATION.md, and to roll it back with the SQL there if it is wrong.
