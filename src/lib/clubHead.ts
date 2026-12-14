import type { SupabaseClient } from "@supabase/supabase-js";
import type { ClubHead } from "@/app/club/[slug]/ClubHeader";
import { allLoaded } from "./load";
import { sportLabel } from "@/lib/labels";
import { mediaUrl } from "@/lib/media";

/** Header data for the club pages: town, sports (from active courts), price band. */
export async function loadClubHead(supabase: SupabaseClient, club: { id: string; name: string; slug: string; open_time: string; close_time: string; location_url: string | null; town_id: string | null; is_demo?: boolean | null; lat?: number | string | null; lng?: number | string | null }): Promise<ClubHead> {
  // a failed read throws (W1, audit B2): an empty price band or sport list would misdescribe the club
  const [{ data: town }, { data: sports }, { data: rules }, { data: sportRows }] = allLoaded(await Promise.all([
    club.town_id ? supabase.from("towns").select("name_en, districts(name_en)").eq("id", club.town_id).single() : Promise.resolve({ data: null }),
    supabase.rpc("club_sports", { p_club: club.id }),
    supabase.from("price_rules").select("price_usd").eq("club_id", club.id),
    supabase.from("sports").select("code, name_en"),
  ]), "this club");
  // the club's logo (A+, parity with the app): optional; a failed read leaves the initials
  const logoRead = await supabase.from("club_media").select("path, external_url").eq("club_id", club.id).eq("kind", "logo").order("sort").limit(1)
    .then((r) => r, () => ({ data: null }));
  const logoRow = ((logoRead.data ?? []) as { path: string | null; external_url: string | null }[])[0];
  const names = new Map(((sportRows ?? []) as { code: string; name_en: string }[]).map((s) => [s.code, s.name_en]));
  const prices = ((rules ?? []) as { price_usd: number }[]).map((r) => Number(r.price_usd));
  const t = town as unknown as { name_en: string; districts: { name_en: string } | null } | null;
  return {
    id: club.id, lat: club.lat ?? null, lng: club.lng ?? null,
    name: club.name, slug: club.slug, open_time: club.open_time, close_time: club.close_time, location_url: club.location_url,
    town: t?.name_en ?? null, district: t?.districts?.name_en ?? null,
    sports: ((sports ?? []) as string[]).map((c) => sportLabel(c, names.get(c))),
    priceMin: prices.length ? Math.min(...prices) : null, priceMax: prices.length ? Math.max(...prices) : null,
    is_demo: club.is_demo ?? false,
    logo: logoRow && (logoRow.path || logoRow.external_url) ? mediaUrl(logoRow) : null,
  };
}
