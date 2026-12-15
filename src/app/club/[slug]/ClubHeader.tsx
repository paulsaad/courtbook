import Link from "next/link";
import { directionsUrl } from "@/lib/places";
import FavouriteHeart, { FavouriteMessage } from "@/components/FavouriteHeart";

export type ClubHead = {
  id: string; lat: number | string | null; lng: number | string | null;
  name: string; slug: string; open_time: string; close_time: string; location_url: string | null;
  town: string | null; district: string | null; sports: string[]; priceMin: number | null; priceMax: number | null;
  is_demo?: boolean | null;
};

/** "Town · District", without saying the same name twice ("Batroun · Batroun": C1). */
export function placeLine(town: string | null, district: string | null) {
  const parts = [town, district].filter((x): x is string => !!x);
  const uniq = parts.filter((x, i) => parts.findIndex((y) => y.trim().toLowerCase() === x.trim().toLowerCase()) === i);
  return uniq.join(" · ") || "Lebanon";
}

const TABS = [["", "Book"], ["/matches", "Games"], ["/coaches", "Coaches"], ["/info", "Info"]] as const;

export default function ClubHeader({ club, tab, signedIn = false }: { club: ClubHead; tab: "" | "/matches" | "/coaches" | "/info"; signedIn?: boolean }) {
  const directions = directionsUrl(club.lat, club.lng, club.location_url);
  const price = club.priceMin == null ? null : club.priceMin === club.priceMax ? `$${club.priceMin.toFixed(0)}/h` : `$${club.priceMin.toFixed(0)}–${club.priceMax!.toFixed(0)}/h`;
  // Website visual design v1: the club's dark-emerald band with the red brand rule, tabs underlined in red when active.
  return (
    <header className="relative left-1/2 right-1/2 -ml-[50vw] -mr-[50vw] w-screen border-b-[3px] border-signature bg-night text-white">
      <div className="mx-auto max-w-[1200px] px-5 pt-4 lg:px-10 lg:pt-8">
        <Link href="/courts" className="text-sm font-medium text-[#b9d6c7]">‹ Courts</Link>
        <div className="mt-2 flex items-start justify-between gap-3">
          <h1 className="text-[26px] font-bold leading-tight tracking-[-0.02em] lg:text-[36px]">{club.name}</h1>
          <span className="shrink-0 rounded-full bg-white"><FavouriteHeart clubId={club.id} clubName={club.name} slug={club.slug} signedIn={signedIn} /></span>
        </div>
        <FavouriteMessage signedIn={signedIn} className="mt-1 text-[#b9d6c7]" />
        {/* Said in words, at the size it is read at. The cover's own badge disappears into three
            pixels once a listing scales it down, so it cannot be what carries this. */}
        {club.is_demo && (
          <p className="mt-2 inline-block rounded-full bg-sand-soft px-3 py-1 text-xs font-semibold text-sand-deep">
            Fictional demo club: this venue does not exist
          </p>
        )}
        <p className="mt-1 text-[14px] text-[#b9d6c7] lg:text-[15px]">
          {placeLine(club.town, club.district)} · {club.open_time.slice(0, 5)}–{club.close_time.slice(0, 5)}{price && <> · from {price}</>}
          {directions && <> · <a className="font-semibold text-white underline underline-offset-2" href={directions} target="_blank" rel="noreferrer">Directions</a></>}
        </p>
        {/* H8: at large text (Android 200 %) the tabs wrap onto a second row instead of pushing the page sideways */}
        <nav aria-label="Club" className="mt-4 flex flex-wrap gap-x-6 text-[15px]">
          {TABS.map(([t, label]) => (
            <Link key={t} href={`/club/${club.slug}${t}`} aria-current={tab === t ? "page" : undefined}
              className={`py-2.5 ${tab === t ? "font-semibold text-white shadow-[inset_0_-3px_0_#ff0000]" : "font-medium text-[#b9d6c7] hover:text-white"}`}>{label}</Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
