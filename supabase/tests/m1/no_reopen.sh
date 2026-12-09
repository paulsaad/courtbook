#!/usr/bin/env bash
# M1 must never be reopened by a later migration (supabase/rollback/0126_forward_fix.md). Static, no database.
# CONTROL=plant  adds a reopening migration to a scratch copy: must FAIL.
set -u
cd "$(dirname "$0")/../../.."
dir=supabase/migrations
if [ "${CONTROL:-}" = plant ]; then
  tmp=$(mktemp -d); cp $dir/*.sql "$tmp"/
  printf 'create policy "bookings: read" on bookings for select using (player_id = auth.uid() or is_staff_of(club_id));\n' > "$tmp/9998_reopen.sql"
  printf 'create or replace function courts_keep_booked_active() returns trigger language plpgsql as $$ begin return new; end $$;\n' > "$tmp/9999_guard.sql"
  dir=$tmp; echo "CONTROL: a reopening migration planted"
fi
bad=0
for f in $(ls $dir/*.sql | sort); do
  n=$(basename "$f" | cut -c1-4); [ "$n" \> "0126" ] || continue
  if tr '\n' ' ' < "$f" | grep -Eiq 'create policy[^;]* on (public\.)?(bookings|payments)[^;]*(is_staff_of|is_admin)'; then echo "FAIL $f reopens a bookings/payments read policy"; bad=1; fi
  if tr '\n' ' ' < "$f" | grep -Eiq 'function (public\.)?cancel_booking\([^$]*\$\$[^$]*is_staff_of'; then echo "FAIL $f gives cancel_booking a staff path"; bad=1; fi
  # 0126 part G: a later "create or replace" of a guard without SECURITY DEFINER silently makes it see only the caller's
  # own bookings again (e.g. a court a player booked could be deactivated)
  for g in courts_keep_booked_active reject_block_over_booking reject_booking_over_block; do
    body=$(tr '\n' ' ' < "$f" | grep -Eio "create (or replace )?function (public\.)?$g\(\)[^$]*\\$\\$" || true)
    if [ -n "$body" ] && ! echo "$body" | grep -qi 'security definer'; then echo "FAIL $f redefines $g without SECURITY DEFINER"; bad=1; fi
  done
done
[ $bad = 0 ] && echo "no migration after 0126 reopens M1" || exit 1
