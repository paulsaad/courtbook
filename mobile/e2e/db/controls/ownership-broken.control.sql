-- NEGATIVE CONTROL (§11, 7 Dec). Applied ONLY to the disposable local stage "control-ownership", never anywhere else:
-- it deliberately breaks two ownership rules so the security journeys can prove they would notice.
--   1. my_booking answers ANY booking by id (the owner check removed).
--   2. a game's messages are readable by anyone signed in (the members-only read policy replaced).
-- e2e/journeys/security.journey.tsx must FAIL on this stage (S-1, S-2); it passes on every real stage.
CREATE OR REPLACE FUNCTION public.my_booking(p_booking uuid)
 RETURNS TABLE(id uuid, player_id uuid, club_id uuid, court_id uuid, status text, start_at timestamp with time zone, end_at timestamp with time zone, hold_expires_at timestamp with time zone, price_usd numeric, fee_usd numeric, club_name text, club_slug text, club_timezone text, club_cancel_cutoff_hours integer, club_location_url text, club_payment_mode text, club_lat numeric, club_lng numeric, court_name text, court_sport text)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
begin
  return query
    select b.id, b.player_id, b.club_id, b.court_id, b.status::text, b.start_at, b.end_at, b.hold_expires_at, b.price_usd, b.fee_usd,
           c.name, c.slug, c.timezone, c.cancel_cutoff_hours, c.location_url, c.payment_mode, c.lat, c.lng, ct.name, ct.sport::text
      from bookings b join clubs c on c.id = b.club_id left join courts ct on ct.id = b.court_id
     where b.id = p_booking;   -- CONTROL: no "and b.player_id = auth.uid()"
end $function$;
drop policy if exists "match_messages: members read" on match_messages;
create policy "match_messages: members read" on match_messages for select using (auth.uid() is not null);   -- CONTROL
